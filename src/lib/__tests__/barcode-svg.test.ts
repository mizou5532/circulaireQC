import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeEan13CheckDigit,
  encodeCode128Values,
  formatCardNumberDisplay,
  generateBarcodeSvg,
  generateCode128Svg,
  generateEan13Svg,
} from "../barcode-svg";

describe("barcode-svg.ts (#9 Loyalty Wallet Code 128 & EAN-13 SVG)", () => {
  it("encodes a 16-digit Quebec loyalty card using Code 128C with valid start, checksum, and stop", () => {
    const card = "6032200012345678";
    const { codes, checksum } = encodeCode128Values(card);

    // START_C (105) + 8 pairs + checksum + STOP (106) = 11 symbols
    assert.equal(codes[0], 105);
    assert.equal(codes[codes.length - 1], 106);
    assert.equal(codes[codes.length - 2], checksum);
    assert.equal(codes.length, 11);

    // Manually verify ISO/IEC 15417 modulo-103 checksum
    let expectedSum = codes[0];
    for (let i = 1; i < codes.length - 2; i++) {
      expectedSum += codes[i] * i;
    }
    assert.equal(checksum, expectedSum % 103);

    const res = generateCode128Svg(card);
    assert.equal(res.formatUsed, "CODE128");
    assert.ok(res.svg.startsWith("<svg "));
    assert.ok(res.svg.includes("</svg>"));
    assert.ok(res.svg.includes('fill="#FFFFFF"'));
    assert.ok(res.svg.includes('fill="#000000"'));
    assert.ok(res.totalModules > 100);
  });

  it("handles odd-length numeric cards and alphanumeric codes cleanly", () => {
    const oddNumeric = generateCode128Svg("12345678901");
    assert.equal(oddNumeric.codes[0], 105); // START_C
    assert.equal(oddNumeric.codes[oddNumeric.codes.length - 1], 106); // STOP
    assert.ok(oddNumeric.svg.includes("<rect "));

    const alpha = generateCode128Svg("QC-OPT-9981");
    assert.equal(alpha.codes[0], 104); // START_B
    assert.equal(alpha.codes[alpha.codes.length - 1], 106);
    assert.ok(alpha.svg.includes("<svg "));
  });

  it("computes accurate EAN-13 check digit and generates 95-module + quiet-zone SVG", () => {
    // Known valid EAN-13: 4006381333931 (check digit = 1)
    assert.equal(computeEan13CheckDigit("400638133393"), 1);
    const ean = generateEan13Svg("4006381333931");
    assert.equal(ean.formatUsed, "EAN13");
    assert.equal(ean.totalModules, 95 + 18); // 95 EAN modules + 2x9 quiet zones
    assert.ok(ean.svg.includes("<svg "));
  });

  it("falls back safely to Code 128 when EAN13 is selected for a 16-digit card", () => {
    const res = generateBarcodeSvg("6032200012345678", "EAN13");
    assert.equal(res.formatUsed, "CODE128");
    assert.ok(res.svg.includes("<svg "));
  });

  it("formats card numbers clearly with spaces for readability under the barcode", () => {
    assert.equal(formatCardNumberDisplay("6032200012345678"), "6032 2000 1234 5678");
    assert.equal(formatCardNumberDisplay("4006381333931"), "4 006381 333931");
  });
});
