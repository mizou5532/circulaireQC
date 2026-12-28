import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { decodeLinearBarcodeFromImageData } from "../barcode-1d-decoder";
import { normalizeBarcodeLookupResult } from "../barcode-lookup";
import {
  buildBarcodeFlyerQueries,
  classifyScannedOfferMatch,
  evaluateBarcodePromoVerdict,
  matchScannedProductToShoppingList,
  type ScannedProductProfile,
} from "../barcode-matcher";
import {
  BarcodeConsensusTracker,
  canonicalBarcodeEquivalenceKey,
  computeGtinCheckDigit,
  expandUpcEToUpcA,
  formatBarcodeForDisplay,
  isValidGtinCheckDigit,
  normalizeBarcodeForLookup,
} from "../barcode-utils";
import { classifyAisle, formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import type { FlyerItem, ShoppingListItem } from "../types";

// ---------------------------------------------------------------------------
// Synthetic barcode RGBA image renderer (pixel-exact GS1 EAN-13 / UPC-A / EAN-8)
// ---------------------------------------------------------------------------
const L_BITS = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const G_BITS = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
];
const R_BITS = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
];
const EAN13_PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

function encodeEan13Bits(code13: string): string {
  const first = Number(code13[0]);
  const parity = EAN13_PARITY[first];
  let bits = "101";
  for (let i = 0; i < 6; i++) {
    const d = Number(code13[1 + i]);
    bits += parity[i] === "L" ? L_BITS[d] : G_BITS[d];
  }
  bits += "01010";
  for (let i = 0; i < 6; i++) {
    bits += R_BITS[Number(code13[7 + i])];
  }
  bits += "101";
  return bits;
}

function encodeEan8Bits(code8: string): string {
  let bits = "101";
  for (let i = 0; i < 4; i++) bits += L_BITS[Number(code8[i])];
  bits += "01010";
  for (let i = 0; i < 4; i++) bits += R_BITS[Number(code8[4 + i])];
  bits += "101";
  return bits;
}

function renderBarcodeRgba(
  bits: string,
  opts?: {
    moduleW?: number;
    barH?: number;
    quiet?: number;
    bg?: [number, number, number];
    fg?: [number, number, number];
    rotate90?: boolean;
    upsideDown?: boolean;
    horizontalBlurRadius?: number;
  }
): { data: Uint8ClampedArray; width: number; height: number } {
  const moduleW = opts?.moduleW ?? 4;
  const barH = opts?.barH ?? 120;
  const quiet = opts?.quiet ?? 44;
  const bg = opts?.bg ?? [248, 248, 245];
  const fg = opts?.fg ?? [18, 18, 20];
  const seq = opts?.upsideDown ? bits.split("").reverse().join("") : bits;

  const baseW = seq.length * moduleW + quiet * 2;
  const baseH = barH + quiet * 2;
  const raw = new Uint8ClampedArray(baseW * baseH * 4);

  for (let y = 0; y < baseH; y++) {
    for (let x = 0; x < baseW; x++) {
      const insideY = y >= quiet && y < quiet + barH;
      const bitIdx = Math.floor((x - quiet) / moduleW);
      const isBar = insideY && bitIdx >= 0 && bitIdx < seq.length && seq[bitIdx] === "1";
      const [r, g, b] = isBar ? fg : bg;
      const idx = (y * baseW + x) * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  // Optional horizontal box blur simulating an out-of-focus mobile camera
  let imgData = raw;
  const radius = opts?.horizontalBlurRadius ?? 0;
  if (radius > 0) {
    const blurred = new Uint8ClampedArray(raw.length);
    for (let y = 0; y < baseH; y++) {
      for (let x = 0; x < baseW; x++) {
        let rS = 0;
        let gS = 0;
        let bS = 0;
        let cnt = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const sx = Math.max(0, Math.min(baseW - 1, x + dx));
          const si = (y * baseW + sx) * 4;
          rS += raw[si];
          gS += raw[si + 1];
          bS += raw[si + 2];
          cnt++;
        }
        const di = (y * baseW + x) * 4;
        blurred[di] = Math.round(rS / cnt);
        blurred[di + 1] = Math.round(gS / cnt);
        blurred[di + 2] = Math.round(bS / cnt);
        blurred[di + 3] = 255;
      }
    }
    imgData = blurred;
  }

  if (!opts?.rotate90) {
    return { data: imgData, width: baseW, height: baseH };
  }

  // Rotate 90° clockwise: new size is (baseH x baseW)
  const rotW = baseH;
  const rotH = baseW;
  const rotated = new Uint8ClampedArray(rotW * rotH * 4);
  for (let y = 0; y < baseH; y++) {
    for (let x = 0; x < baseW; x++) {
      const si = (y * baseW + x) * 4;
      const nx = baseH - 1 - y;
      const ny = x;
      const di = (ny * rotW + nx) * 4;
      rotated[di] = imgData[si];
      rotated[di + 1] = imgData[si + 1];
      rotated[di + 2] = imgData[si + 2];
      rotated[di + 3] = 255;
    }
  }
  return { data: rotated, width: rotW, height: rotH };
}

function makeOffer(overrides: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = overrides.price !== undefined ? overrides.price : 4.99;
  return {
    id: overrides.id ?? Math.floor(Math.random() * 1e6),
    flyerId: overrides.flyerId ?? 101,
    merchant: overrides.merchant ?? "Maxi",
    merchantLogo: null,
    name: overrides.name,
    brand: overrides.brand ?? null,
    description: overrides.description ?? null,
    saleStory: overrides.saleStory ?? null,
    price,
    originalPrice: overrides.originalPrice ?? null,
    priceDisplay: overrides.priceDisplay ?? formatPriceDisplay(price, null, overrides.postPriceText ?? null),
    prePriceText: null,
    postPriceText: overrides.postPriceText ?? null,
    cutoutImageUrl: null,
    validFrom: overrides.validFrom ?? "2026-12-03T05:00:00+00:00",
    validTo: overrides.validTo ?? "2026-12-10T04:59:59+00:00",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: overrides.aisle ?? classifyAisle(overrides.name, overrides.description),
    normalizedKey: overrides.name.toLowerCase(),
    unitInfo:
      overrides.unitInfo !== undefined
        ? overrides.unitInfo
        : parseNormalizedUnit(price, overrides.name, overrides.description, overrides.postPriceText),
    discountPercent: overrides.discountPercent ?? null,
  };
}

// ---------------------------------------------------------------------------
// 1. GS1 barcode utilities, UPC-E expansion, check digits & consensus
// ---------------------------------------------------------------------------
describe("V4.4 — Utilitaires GS1 (UPC-A, EAN-13, EAN-8, UPC-E, consensus)", () => {
  it("valide exactement les chiffres de contrôle GS1 (UPC-A, EAN-13, EAN-8, GTIN-14)", () => {
    assert.equal(computeGtinCheckDigit("06513796122"), 8);
    assert.equal(isValidGtinCheckDigit("065137961228"), true); // Flamingo (photo utilisateur)
    assert.equal(isValidGtinCheckDigit("0065137961228"), true); // même produit en EAN-13
    assert.equal(isValidGtinCheckDigit("0068100084245"), true); // Beurre d'arachide Kraft
    assert.equal(isValidGtinCheckDigit("0062020000842"), true); // Nutella 725g Canada
    assert.equal(isValidGtinCheckDigit("0067000013560"), true); // Coca-Cola Zero 355mL
    assert.equal(isValidGtinCheckDigit("55123457"), true); // EAN-8 valide
    assert.equal(isValidGtinCheckDigit("065137961229"), false); // dernier chiffre faux
    assert.equal(isValidGtinCheckDigit("0062020001204"), false); // ancien faux code Nutella
  });

  it("unifie UPC-A (12 chiffres) et EAN-13 (13 chiffres avec 0 initial)", () => {
    const upc = normalizeBarcodeForLookup("065137961228");
    const ean = normalizeBarcodeForLookup("0065137961228");
    assert.equal(upc.symbology, "UPC-A");
    assert.equal(ean.symbology, "EAN-13");
    assert.equal(upc.formattedDisplay, "0 65137 96122 8");
    assert.equal(formatBarcodeForDisplay("065137961228", "UPC-A"), "0 65137 96122 8");
    assert.equal(
      canonicalBarcodeEquivalenceKey("065137961228"),
      canonicalBarcodeEquivalenceKey("0065137961228")
    );
    assert.deepEqual(upc.lookupCandidates, ["0065137961228", "065137961228"]);
  });

  it("déplie correctement les 4 règles GS1 UPC-E vers UPC-A 12 chiffres", () => {
    // Règle d6 ∈ {0,1,2}: 042100005264 <-> 04252614
    assert.equal(expandUpcEToUpcA("04252614"), "042100005264");
    // Règle d6 = 3: 012300000456 -> check = computeGtinCheckDigit("01230000045")
    const c3 = computeGtinCheckDigit("01230000045");
    assert.equal(expandUpcEToUpcA(`0123453${c3}`), `01230000045${c3}`);
    // Règle d6 = 4
    const c4 = computeGtinCheckDigit("01234000005");
    assert.equal(expandUpcEToUpcA(`0123454${c4}`), `01234000005${c4}`);
    // Règle d6 ∈ {5..9}
    const c5 = computeGtinCheckDigit("01234500009");
    assert.equal(expandUpcEToUpcA(`0123459${c5}`), `01234500009${c5}`);
    // Mauvaise clé de contrôle rejetée
    assert.equal(expandUpcEToUpcA("04252619"), null);
  });

  it("BarcodeConsensusTracker élimine les faux positifs et confirme UPC-A + EAN-13 concordants", () => {
    const tracker = new BarcodeConsensusTracker({ requiredReads: 2, windowMs: 1200 });
    // Mauvais checksum rejeté immédiatement
    assert.equal(
      tracker.observe({ rawValue: "065137961229", format: "UPCA", engine: "zxing-wasm" }, 1000),
      null
    );
    // 1re lecture valide -> en attente de confirmation
    assert.equal(
      tracker.observe({ rawValue: "065137961228", format: "UPCA", engine: "js-1d" }, 1100),
      null
    );
    // 2e lecture concordante sous forme EAN-13 -> confirmée !
    const hit = tracker.observe(
      { rawValue: "0065137961228", format: "EAN13", engine: "zxing-wasm" },
      1250
    );
    assert.ok(hit);
    assert.equal(hit.normalized.upca, "065137961228");
    assert.equal(hit.readsCount, 2);

    // Lecture instantConfirm (double moteur même image ou photo statique) -> immédiate
    const instant = tracker.observe(
      { rawValue: "065137961228", format: "UPCA", engine: "zxing-wasm", instantConfirm: true },
      2000
    );
    assert.ok(instant);
    assert.equal(instant.code, "065137961228");
  });
});

// ---------------------------------------------------------------------------
// 2. Pure-TS 1D Decoder (zero-dependency fallback working without WASM/BarcodeDetector)
// ---------------------------------------------------------------------------
describe("V4.4 — Décodeur 1D pur TypeScript (secours sans WASM ni BarcodeDetector)", () => {
  it("décode le vrai UPC-A Flamingo (065137961228) à 0°, 90°, 180°, faible contraste, reflets et flou", () => {
    const bits = encodeEan13Bits("0065137961228");

    const normal = renderBarcodeRgba(bits);
    assert.equal(decodeLinearBarcodeFromImageData(normal)?.code, "065137961228");

    const upsideDown = renderBarcodeRgba(bits, { upsideDown: true });
    assert.equal(decodeLinearBarcodeFromImageData(upsideDown)?.code, "065137961228");

    const rotated90 = renderBarcodeRgba(bits, { rotate90: true });
    assert.equal(decodeLinearBarcodeFromImageData(rotated90)?.code, "065137961228");

    const dimLowContrast = renderBarcodeRgba(bits, { bg: [115, 112, 108], fg: [48, 46, 44] });
    assert.equal(decodeLinearBarcodeFromImageData(dimLowContrast)?.code, "065137961228");

    const brightGlare = renderBarcodeRgba(bits, { bg: [255, 255, 255], fg: [145, 145, 148] });
    assert.equal(decodeLinearBarcodeFromImageData(brightGlare)?.code, "065137961228");

    const softBlur = renderBarcodeRgba(bits, { moduleW: 4, horizontalBlurRadius: 2 });
    assert.equal(decodeLinearBarcodeFromImageData(softBlur)?.code, "065137961228");

    const invertedDarkCan = renderBarcodeRgba(bits, { bg: [18, 18, 22], fg: [242, 242, 245] });
    assert.equal(decodeLinearBarcodeFromImageData(invertedDarkCan)?.code, "065137961228");
  });

  it("décode aussi les vrais EAN-13 internationaux (parité L/G) et EAN-8", () => {
    const ean13 = renderBarcodeRgba(encodeEan13Bits("3017620422003"));
    const r13 = decodeLinearBarcodeFromImageData(ean13);
    assert.ok(r13);
    assert.equal(r13.code, "3017620422003");
    assert.equal(r13.format, "EAN-13");

    const ean8 = renderBarcodeRgba(encodeEan8Bits("55123457"));
    const r8 = decodeLinearBarcodeFromImageData(ean8);
    assert.ok(r8);
    assert.equal(r8.code, "55123457");
    assert.equal(r8.format, "EAN-8");
  });

  it("renvoie null sans faux positif sur une image vide ou rayée aléatoirement", () => {
    const blank = { data: new Uint8ClampedArray(300 * 120 * 4).fill(220), width: 300, height: 120 };
    assert.equal(decodeLinearBarcodeFromImageData(blank), null);

    // Pseudo-random vertical stripes
    const stripes = new Uint8ClampedArray(320 * 100 * 4);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 320; x++) {
        const v = (x * 17 + 3) % 7 < 3 ? 20 : 240;
        const i = (y * 320 + x) * 4;
        stripes[i] = v;
        stripes[i + 1] = v;
        stripes[i + 2] = v;
        stripes[i + 3] = 255;
      }
    }
    assert.equal(decodeLinearBarcodeFromImageData({ data: stripes, width: 320, height: 100 }), null);
  });
});

// ---------------------------------------------------------------------------
// 3. Self-hosted ZXing-C++ WebAssembly decoder verification
// ---------------------------------------------------------------------------
describe("V4.4 — Moteur ZXing-C++ WebAssembly auto-hébergé (public/wasm/zxing_reader.wasm)", () => {
  it("charge le binaire WASM local et décode UPC-A, EAN-13, EAN-8, faible contraste, 180° et 90°", async () => {
    const wasmPath = path.resolve("public/wasm/zxing_reader.wasm");
    assert.ok(fs.existsSync(wasmPath), "public/wasm/zxing_reader.wasm doit exister");
    const wasmBuf = fs.readFileSync(wasmPath);
    // Vérifie l'en-tête magique WebAssembly (\0asm)
    assert.deepEqual(Array.from(wasmBuf.subarray(0, 4)), [0x00, 0x61, 0x73, 0x6d]);

    await prepareZXingModule({
      overrides: {
        wasmBinary: wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength),
      },
      fireImmediately: true,
    });

    const cases = [
      {
        label: "UPC-A Flamingo",
        img: renderBarcodeRgba(encodeEan13Bits("0065137961228")),
        expectedKey: "0065137961228",
      },
      {
        label: "UPC-A Flamingo faible contraste",
        img: renderBarcodeRgba(encodeEan13Bits("0065137961228"), {
          bg: [120, 118, 114],
          fg: [52, 50, 48],
        }),
        expectedKey: "0065137961228",
      },
      {
        label: "UPC-A Flamingo à l'envers 180°",
        img: renderBarcodeRgba(encodeEan13Bits("0065137961228"), { upsideDown: true }),
        expectedKey: "0065137961228",
      },
      {
        label: "UPC-A Flamingo vertical 90°",
        img: renderBarcodeRgba(encodeEan13Bits("0065137961228"), { rotate90: true }),
        expectedKey: "0065137961228",
      },
      {
        label: "EAN-13 international",
        img: renderBarcodeRgba(encodeEan13Bits("3017620422003")),
        expectedKey: "3017620422003",
      },
      {
        label: "EAN-8",
        img: renderBarcodeRgba(encodeEan8Bits("55123457")),
        expectedKey: "55123457",
      },
    ];

    for (const c of cases) {
      const results = await readBarcodes(
        {
          data: c.img.data,
          width: c.img.width,
          height: c.img.height,
          colorSpace: "srgb",
        } as ImageData,
        {
          formats: ["EAN13", "EAN8", "UPCA", "UPCE"],
          tryHarder: true,
          tryRotate: true,
          tryInvert: true,
          tryDownscale: true,
        }
      );
      assert.ok(results.length > 0, `ZXing WASM doit décoder ${c.label}`);
      assert.equal(
        canonicalBarcodeEquivalenceKey(results[0].text, results[0].format),
        c.expectedKey,
        `Mauvais code décodé pour ${c.label}`
      );
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Promo verification, variant cautions, unpriced products & list cross-check
// ---------------------------------------------------------------------------
describe("V4.4 — Vérification de promotion en rayon & détection des variantes", () => {
  const DEC_6_2026 = new Date("2026-12-06T20:00:00Z"); // Dimanche 6 déc. 2026 à 15h HNE

  it("cas réel photo Maxi (065137961228) : distingue Filets (EXACT 10,88 $) vs Languettes/Pépites (VARIANT 6,88 $) et exclut dindon & jouets", () => {
    const flamingoFillets: ScannedProductProfile = {
      name: "Filet De Poulet",
      englishName: "Chicken Breast Fillets",
      brand: "Flamingo",
      quantity: "",
      imageUrl: null,
      isHalalLabeled: false,
      source: "Open Food Facts Canada",
      isFood: true,
    };

    const queries = buildBarcodeFlyerQueries(flamingoFillets);
    assert.ok(queries.some((q) => /flamingo/i.test(q)));
    assert.ok(!queries.some((q) => /poitrine de poulet/i.test(q)));

    const rawOffers: FlyerItem[] = [
      makeOffer({
        id: 1,
        merchant: "Maxi",
        name: "BOUCHÉES OU FILETS DE POULET PANÉ FLAMINGO | BREADED CHICKEN BITES OR FILLETS, 600/750 g",
        price: 10.88,
      }),
      makeOffer({
        id: 2,
        merchant: "Maxi",
        name: "LANGUETTES, PÉPITES, BURGERS OU POPCORN DE POULET FLAMINGO, 530-680 g",
        price: 6.88,
      }),
      makeOffer({
        id: 3,
        merchant: "Super C",
        name: "jeune dindon Flamingo | Flamingo frozen young turkey",
        price: 1.75,
        postPriceText: "/lb",
      }),
      makeOffer({
        id: 4,
        merchant: "Jean Coutu",
        name: "VTECH, Bébé Flamingo",
        price: 22.99,
      }),
      makeOffer({
        id: 5,
        merchant: "Rossy",
        name: "Flamingo rigolo",
        price: 16.96,
      }),
      makeOffer({
        id: 6,
        merchant: "Metro",
        name: "BIÈRE STELLA ARTOIS | BEER",
        price: null,
      }),
      makeOffer({
        id: 7,
        merchant: "Maxi",
        name: "POITRINES DE POULET FRAIS",
        price: 4.98,
        postPriceText: "/lb",
      }),
    ];

    const { annotatedOffers, verdict } = evaluateBarcodePromoVerdict(
      flamingoFillets,
      rawOffers,
      DEC_6_2026
    );

    assert.equal(verdict.status, "on_sale_now");
    assert.equal(verdict.exactActiveCount, 1);
    assert.equal(verdict.variantCount, 1);

    const exact = annotatedOffers.find((a) => a.offer.id === 1);
    assert.ok(exact);
    assert.equal(exact.matchLevel, "exact");

    const variant = annotatedOffers.find((a) => a.offer.id === 2);
    assert.ok(variant);
    assert.equal(variant.matchLevel, "variant");
    assert.match(variant.caution ?? "", /languettes|pépites|variété/i);

    // Dindon, jouets, bière et poulet frais /lb tous exclus !
    for (const badId of [3, 4, 5, 6, 7]) {
      assert.equal(
        annotatedOffers.some((a) => a.offer.id === badId),
        false,
        `L'offre hors-sujet id=${badId} doit être exclue`
      );
    }
  });

  it("gère les plages de formats multi-tailles (Kraft 1kg vs Maxi 750 G/1 KG exact vs Pharmaprix 500 g variant)", () => {
    const kraftPb: ScannedProductProfile = {
      name: "Beurre d'arachide crémeux",
      brand: "Kraft",
      quantity: "1kg",
      imageUrl: null,
      isHalalLabeled: false,
      isFood: true,
    };

    const maxiMulti = makeOffer({
      id: 10,
      merchant: "Maxi",
      name: "BEURRE D'ARACHIDE KRAFT, 750 G/1 KG",
      price: 5.97,
    });
    const pharmaprixSmall = makeOffer({
      id: 11,
      merchant: "Pharmaprix",
      name: "KRAFT Peanut Butter (500 g)",
      price: 5.99,
    });

    const mMaxi = classifyScannedOfferMatch(kraftPb, maxiMulti, DEC_6_2026);
    const mPharm = classifyScannedOfferMatch(kraftPb, pharmaprixSmall, DEC_6_2026);
    assert.equal(mMaxi?.matchLevel, "exact");
    assert.equal(mMaxi?.caution, null);
    assert.equal(mPharm?.matchLevel, "variant");
    assert.match(mPharm?.caution ?? "", /Format différent/i);
  });

  it("exclut les confitures des équivalents Nutella et distingue les biscuits B-ready", () => {
    const nutella: ScannedProductProfile = {
      name: "Nutella",
      brand: "Nutella",
      quantity: "725 g",
      imageUrl: null,
      isHalalLabeled: false,
      isFood: true,
    };

    const jam = makeOffer({
      id: 20,
      merchant: "Maxi",
      name: "CONFITURE OU MARMELADE SANS NOM, 470 ML",
      price: 4.5,
    });
    const biscuits = makeOffer({
      id: 21,
      merchant: "IGA",
      name: "Biscuits Nutella B-ready, 132 g",
      price: 3.99,
    });
    const exactSpread = makeOffer({
      id: 22,
      merchant: "Walmart",
      name: "Tartinade aux noisettes Nutella, 725 g",
      price: 6.97,
    });

    assert.equal(classifyScannedOfferMatch(nutella, jam, DEC_6_2026), null);
    assert.equal(classifyScannedOfferMatch(nutella, biscuits, DEC_6_2026)?.matchLevel, "variant");
    assert.equal(classifyScannedOfferMatch(nutella, exactSpread, DEC_6_2026)?.matchLevel, "exact");
  });

  it("affiche proprement un produit sans promo / sans prix et filtre les offres expirées ou à venir", () => {
    const product: ScannedProductProfile = {
      name: "Beurre d'amande artisanal",
      brand: "Maison QC",
      quantity: "500 g",
      imageUrl: null,
      isHalalLabeled: false,
      isFood: true,
    };

    // Produit sans aucune promo
    const empty = evaluateBarcodePromoVerdict(product, [], DEC_6_2026);
    assert.equal(empty.verdict.status, "not_on_sale");
    assert.match(empty.verdict.subtext, /sans prix/i);

    // Offre expirée filtrée + offre semaine prochaine reconnue
    const expiredOffer = makeOffer({
      id: 30,
      merchant: "Pharmaprix",
      name: "Beurre d'amande Maison QC, 500 g",
      price: 7.99,
      validFrom: "2026-11-26T05:00:00+00:00",
      validTo: "2026-12-03T04:59:59+00:00",
    });
    const nextWeekOffer = makeOffer({
      id: 31,
      merchant: "IGA",
      name: "Beurre d'amande Maison QC, 500 g",
      price: 8.49,
      validFrom: "2026-12-10T05:00:00+00:00",
      validTo: "2026-12-17T04:59:59+00:00",
    });

    const res = evaluateBarcodePromoVerdict(product, [expiredOffer, nextWeekOffer], DEC_6_2026);
    assert.equal(res.verdict.expiredFilteredCount, 1);
    assert.equal(res.verdict.status, "upcoming_sale");
    assert.equal(res.annotatedOffers.length, 1);
    assert.equal(res.annotatedOffers[0].timingStatus, "upcoming");
  });

  it("alerte l'utilisateur si sa liste contient les Languettes Flamingo (6,88 $) mais qu'il scanne les Filets (10,88 $)", () => {
    const flamingoFillets: ScannedProductProfile = {
      name: "Filet De Poulet",
      englishName: "Chicken Breast Fillets",
      brand: "Flamingo",
      quantity: "",
      imageUrl: null,
      isHalalLabeled: false,
      isFood: true,
    };

    const listItemVariant: ShoppingListItem = {
      id: "list-1",
      name: "LANGUETTES, PÉPITES, BURGERS OU POPCORN DE POULET FLAMINGO, 530-680 g",
      merchant: "Maxi",
      flyerId: 101,
      flyerItemId: 2,
      price: 6.88,
      originalPrice: null,
      unitBadge: null,
      quantity: 1,
      aisle: "Surgelés",
      checked: false,
      isPriceMatch: false,
      priceMatchTargetStore: null,
      cutoutImageUrl: null,
      validFrom: null,
      validTo: null,
      saleStory: null,
      notes: null,
      createdAt: "2026-12-06T00:00:00Z",
    };

    const { annotatedOffers } = evaluateBarcodePromoVerdict(
      flamingoFillets,
      [
        makeOffer({
          id: 2,
          merchant: "Maxi",
          name: "LANGUETTES, PÉPITES, BURGERS OU POPCORN DE POULET FLAMINGO, 530-680 g",
          price: 6.88,
        }),
      ],
      DEC_6_2026
    );

    const check = matchScannedProductToShoppingList(
      flamingoFillets,
      annotatedOffers,
      [listItemVariant]
    );
    assert.equal(check.status, "different_variant_in_list");
    assert.match(check.message ?? "", /Attention/i);
  });
});

// ---------------------------------------------------------------------------
// 5. Integration & iOS Safari guardrails
// ---------------------------------------------------------------------------
describe("V4.4 — Garde-fous d'intégration iOS Safari, WASM auto-hébergé & normalisation", () => {
  it("normalizeBarcodeLookupResult conserve la tolérance aux erreurs et les nouveaux champs V4.4", () => {
    const bad = normalizeBarcodeLookupResult({ error: "Indisponible" }, "065137961228");
    assert.equal(bad.found, false);
    assert.deepEqual(bad.offers, []);
    assert.deepEqual(bad.annotatedOffers, []);
    assert.equal(bad.formattedCode, "0 65137 96122 8");
    assert.equal(bad.symbology, "UPC-A");
    assert.equal(bad.checkDigitValid, true);
  });

  it("BarcodeScannerModal ne dépend plus uniquement de window.BarcodeDetector et gère iOS Safari + photo", () => {
    // La lecture est partagée par les deux écrans (anciens styles et Vitrine).
    const modalSrc = ["src/components/BarcodeScannerModal.tsx", "src/components/scanner/useBarcodeScanner.ts"]
      .map((file) => fs.readFileSync(path.resolve(file), "utf8"))
      .join("\n");
    assert.ok(
      modalSrc.includes("decodeVideoFrame"),
      "Le scanner doit utiliser le moteur multi-décodeur cross-browser (iOS/Android/Desktop)"
    );
    assert.ok(
      modalSrc.includes('capture="environment"'),
      "Le scanner doit offrir le mode secours « Prendre une photo » pour iPhone"
    );
    assert.ok(
      modalSrc.includes("createPortal"),
      "Le modal doit rester rendu via createPortal"
    );
    assert.ok(
      modalSrc.includes("isOfferQuickLookOpen"),
      "Échap doit respecter l'overlay Aperçu d'offre"
    );
    assert.ok(
      !modalSrc.includes('if (!win.BarcodeDetector) return;'),
      "Ne jamais abandonner silencieusement sur iOS Safari quand BarcodeDetector est absent"
    );
  });

  it("sw.js et next.config.ts mettent en cache et servent /wasm/zxing_reader.wasm correctement", () => {
    const swSrc = fs.readFileSync(path.resolve("public/sw.js"), "utf8");
    assert.ok(swSrc.includes("/wasm/zxing_reader.wasm"));
    assert.match(swSrc, /circulaireqc-v4\.[4-9]\./);

    const nextCfg = fs.readFileSync(path.resolve("next.config.ts"), "utf8");
    assert.ok(nextCfg.includes("application/wasm"));
  });
});
