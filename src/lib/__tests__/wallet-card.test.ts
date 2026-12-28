import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeEan13CheckDigit, formatCardNumberDisplay, generateBarcodeSvg } from "../barcode-svg";
import { cardFromScan, fitsFormat, isCardNumber } from "../wallet-card";

describe("Carte de fidélité lue par la caméra", () => {
  it("garde le format du code, peu importe le lecteur", () => {
    assert.deepEqual(cardFromScan("6275000000000001", "code_128"), { number: "6275000000000001", format: "CODE128" });
    assert.deepEqual(cardFromScan(" 6275000000000001 ", "Code128"), { number: "6275000000000001", format: "CODE128" });
    assert.deepEqual(cardFromScan("4006381333931", "ean_13"), { number: "4006381333931", format: "EAN13" });
    assert.deepEqual(cardFromScan("4006381333931", "EAN13"), { number: "4006381333931", format: "EAN13" });
    assert.deepEqual(cardFromScan("SCENE-123", "qr_code"), { number: "SCENE-123", format: "QR" });
    assert.deepEqual(cardFromScan("SCENE-123", "QRCode"), { number: "SCENE-123", format: "QR" });
  });

  it("redessine les mêmes barres pour une carte UPC-A", () => {
    const upc = "065137961228";
    const card = cardFromScan(upc, "UPCA")!;
    assert.deepEqual(card, { number: `0${upc}`, format: "EAN13" });
    const made = generateBarcodeSvg(card.number, "EAN13");
    assert.equal(made.formatUsed, "EAN13");
    // Le dernier chiffre de la carte reste son chiffre de contrôle.
    assert.equal(computeEan13CheckDigit(card.number), Number(upc.at(-1)));
  });

  it("écrit les chiffres par groupes, et le reste d'un seul morceau", () => {
    assert.equal(formatCardNumberDisplay("6048320012345678"), "6048 3200 1234 5678");
    assert.equal(formatCardNumberDisplay("https://exemple.ca/c/8842"), "https://exemple.ca/c/8842");
    assert.equal(formatCardNumberDisplay("SCENE-ABC-123"), "SCENE-ABC-123");
  });

  it("refuse un numéro vide ou trop court", () => {
    assert.equal(cardFromScan(undefined, "code_128"), null);
    assert.equal(cardFromScan("12", "code_128"), null);
    assert.equal(isCardNumber("1 2 3"), false);
    assert.equal(isCardNumber("1 2 3 4"), true);
  });

  it("prévient quand un code-barres ne peut pas écrire le numéro", () => {
    assert.equal(fitsFormat("6048 3200 1234 5678", "CODE128"), true);
    assert.equal(fitsFormat("ABC-123", "CODE128"), true);
    assert.equal(fitsFormat("É1234", "CODE128"), false);
    assert.equal(fitsFormat("É1234", "QR"), true);
  });
});
