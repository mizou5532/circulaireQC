import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseNormalizedUnit } from "../pricing";
import { matchStatCanQuebecSeries, scaleStatCanPriceToTarget } from "../statcan-qc";

describe("statcan-qc.ts — Official Statistics Canada Table 18-10-0245-01 Quebec series mapping", () => {
  it("maps conventional dairy butter to member 17 (454 g) without matching garlic or peanut butter", () => {
    const butter = matchStatCanQuebecSeries({ name: "Beurre Gay Lea", description: "454 g" });
    assert.ok(butter);
    assert.equal(butter.memberId, 17);
    assert.equal(butter.refAmount, 454);

    const garlicButter = matchStatCanQuebecSeries({ name: "Beurre à l'ail Lactantia 125 g" });
    assert.equal(garlicButter, null);

    const peanutButter = matchStatCanQuebecSeries({ name: "Beurre d'arachide Kraft 1 kg" });
    assert.ok(peanutButter);
    assert.equal(peanutButter.memberId, 68);
  });

  it("maps raw chicken breast to member 8 and converts $/kg cleanly to $/lb", () => {
    const unitLb = parseNormalizedUnit(5.99, "Poitrine de poulet désossée", null, "/lb");
    const series = matchStatCanQuebecSeries({
      name: "Poitrine de poulet désossée sans peau",
      postPriceText: "/lb",
      unitInfo: unitLb,
    });
    assert.ok(series);
    assert.equal(series.memberId, 8);

    // $15.43/kg / 2.20462 = $7.00/lb
    const scaled = scaleStatCanPriceToTarget(15.43, series, unitLb, 5.99);
    assert.ok(scaled);
    assert.equal(scaled.scaled, true);
    assert.ok(Math.abs(scaled.price - 7.0) <= 0.02, `Expected ~$7.00/lb, got ${scaled.price}`);

    // Breaded frozen nuggets must NEVER map to raw chicken breast member 8
    const nuggets = matchStatCanQuebecSeries({
      name: "Lanières ou pépites de poulet panées La Cage",
      description: "600 g",
    });
    assert.equal(nuggets, null);
  });

  it("scales 1,36 L orange juice against 2 L StatCan benchmark but refuses extreme 325 ml distortion", () => {
    const largeUnit = parseNormalizedUnit(3.97, "JUS RÉFRIGÉRÉ TROPICANA", "1,36 L");
    const smallUnit = parseNormalizedUnit(2.0, "JUS RÉFRIGÉRÉ TROPICANA", "325 ml");
    const series = matchStatCanQuebecSeries({
      name: "JUS RÉFRIGÉRÉ TROPICANA",
      description: "1,36 L",
      unitInfo: largeUnit,
    });
    assert.ok(series);
    assert.equal(series.memberId, 62);

    const scaledLarge = scaleStatCanPriceToTarget(5.8, series, largeUnit, 3.97);
    assert.ok(scaledLarge);
    assert.equal(scaledLarge.scaled, true);
    assert.ok(Math.abs(scaledLarge.price - 3.94) <= 0.05);

    const scaledSmall = scaleStatCanPriceToTarget(5.8, series, smallUnit, 2.0);
    assert.equal(scaledSmall, null);
  });
});

describe("statcan-qc.ts — audit déc. 2026 : la série « Riz blanc » ne vise que du riz", () => {
  it("ni cuiseur à riz, ni vermicelles ou bâtonnets de riz, ni riz frit, ni légumes en riz, ni poulet et riz", () => {
    for (const name of [
      "Cuiseur à riz Micom de Salton 20 tasse",
      "VERMICELLE DE RIZ LUCKY KOI | LUCKY KOI RICE VERMICELLI",
      "BÂTONNETS DE RIZ 4 MM",
      "RIZ FRIT AUX CREVETTES DE YANGZHOU(GRAND)",
      "BULDAK RIZ FRIT EPICE",
      "Légumes de base, légumes en riz ou à-côtés comme au restaurant Géant Vert",
      "POULET ET RIZ",
      "SÉRIES DE CROÛTE DE RIZ",
    ]) {
      assert.equal(matchStatCanQuebecSeries({ name })?.memberId === 94, false, `${name} : pas la série « Riz blanc »`);
    }
  });
});

describe("statcan-qc.ts — audit déc. 2026 : pas de série « Crevettes » pour un plat préparé", () => {
  it("« BOULETTE POISSON FARCIE / RAVIOLI ASIAT CREVETTE » : aucune série", () => {
    assert.equal(matchStatCanQuebecSeries({ name: "BOULETTE POISSON FARCIE/ RAVIOLI ASIAT CREVETTE, 454G", description: "(congelée)" }), null);
  });
});
