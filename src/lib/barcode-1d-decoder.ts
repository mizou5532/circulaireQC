import { computeGtinCheckDigit } from "./barcode-utils";

/**
 * Pure TypeScript zero-dependency 1D retail barcode decoder (EAN-13, UPC-A, EAN-8).
 * Operates directly on RGBA ImageData buffers — serves as a resilient fallback when
 * WebAssembly (ZXing-C++) and native BarcodeDetector are unavailable, and can also
 * corroborate live detections.
 */

export interface RgbaImageLike {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface DecodedLinearBarcode {
  code: string;
  format: "EAN-13" | "UPC-A" | "EAN-8";
  confidence: number;
}

// Official EAN/UPC run-length tables (4 runs per digit, total = 7 modules)
// Left odd (L): space, bar, space, bar
const L_PATTERNS: ReadonlyArray<readonly [number, number, number, number]> = [
  [3, 2, 1, 1], // 0
  [2, 2, 2, 1], // 1
  [2, 1, 2, 2], // 2
  [1, 4, 1, 1], // 3
  [1, 1, 3, 2], // 4
  [1, 2, 3, 1], // 5
  [1, 1, 1, 4], // 6
  [1, 3, 1, 2], // 7
  [1, 2, 1, 3], // 8
  [3, 1, 1, 2], // 9
];

// Left even (G): mirror of R (space, bar, space, bar)
const G_PATTERNS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, 1, 2, 3], // 0
  [1, 2, 2, 2], // 1
  [2, 2, 1, 2], // 2
  [1, 1, 4, 1], // 3
  [2, 3, 1, 1], // 4
  [1, 3, 2, 1], // 5
  [4, 1, 1, 1], // 6
  [2, 1, 3, 1], // 7
  [3, 1, 2, 1], // 8
  [2, 1, 1, 3], // 9
];

// Right (R): bar, space, bar, space (same numerical widths as L)
const R_PATTERNS = L_PATTERNS;

// 6-bit parity mask (0 = L, 1 = G) -> EAN-13 leading digit (0..9)
const PARITY_TO_FIRST_DIGIT: Record<string, number> = {
  "000000": 0, // UPC-A equivalent (leading 0)
  "001011": 1,
  "001101": 2,
  "001110": 3,
  "010011": 4,
  "011001": 5,
  "011100": 6,
  "010101": 7,
  "010110": 8,
  "011010": 9,
};

const MAX_AVG_PATTERN_VARIANCE = 0.48;
const MAX_INDIVIDUAL_VARIANCE = 0.72;

function matchPattern(
  runs: number[],
  offset: number,
  table: ReadonlyArray<readonly [number, number, number, number]>
): { digit: number; error: number } | null {
  const total = runs[offset] + runs[offset + 1] + runs[offset + 2] + runs[offset + 3];
  if (total <= 0) return null;
  const unit = total / 7;

  let bestDigit = -1;
  let bestError = MAX_AVG_PATTERN_VARIANCE;

  for (let d = 0; d < table.length; d++) {
    const pat = table[d];
    let totalErr = 0;
    let rejected = false;
    for (let k = 0; k < 4; k++) {
      const scaled = runs[offset + k] / unit;
      const diff = Math.abs(scaled - pat[k]);
      if (diff > MAX_INDIVIDUAL_VARIANCE) {
        rejected = true;
        break;
      }
      totalErr += diff;
    }
    if (rejected) continue;
    const avgErr = totalErr / 4;
    if (avgErr < bestError) {
      bestError = avgErr;
      bestDigit = d;
    }
  }

  return bestDigit >= 0 ? { digit: bestDigit, error: bestError } : null;
}

function matchLeftDigit(
  runs: number[],
  offset: number
): { digit: number; parity: "0" | "1"; error: number } | null {
  const l = matchPattern(runs, offset, L_PATTERNS);
  const g = matchPattern(runs, offset, G_PATTERNS);
  if (l && (!g || l.error <= g.error)) {
    return { digit: l.digit, parity: "0", error: l.error };
  }
  if (g) {
    return { digit: g.digit, parity: "1", error: g.error };
  }
  return null;
}

function isGuard111(runs: number[], offset: number, expectedModule: number): boolean {
  const r0 = runs[offset];
  const r1 = runs[offset + 1];
  const r2 = runs[offset + 2];
  const avg = (r0 + r1 + r2) / 3;
  if (avg < 0.75) return false;
  const ref = expectedModule > 0 ? expectedModule : avg;
  return (
    Math.abs(r0 / ref - 1) <= 0.65 &&
    Math.abs(r1 / ref - 1) <= 0.65 &&
    Math.abs(r2 / ref - 1) <= 0.65
  );
}

function isCenterGuard(runs: number[], offset: number, moduleWidth: number): boolean {
  for (let k = 0; k < 5; k++) {
    if (Math.abs(runs[offset + k] / moduleWidth - 1) > 0.72) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts a 1D luminance array along a horizontal or vertical strip (3-pixel thickness
 * averaged perpendicular to the scan direction to reduce noise).
 */
function sampleScanlineLuminance(
  img: RgbaImageLike,
  horizontal: boolean,
  coord: number
): Uint8Array {
  const { data, width, height } = img;
  if (horizontal) {
    const line = new Uint8Array(width);
    const y0 = Math.max(0, coord - 1);
    const y1 = Math.min(height - 1, coord + 1);
    const count = y1 - y0 + 1;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let y = y0; y <= y1; y++) {
        const idx = (y * width + x) * 4;
        // Fast perceptual luminance (BT.601 approximation)
        sum += (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
      }
      line[x] = Math.round(sum / count);
    }
    return line;
  } else {
    const line = new Uint8Array(height);
    const x0 = Math.max(0, coord - 1);
    const x1 = Math.min(width - 1, coord + 1);
    const count = x1 - x0 + 1;
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let x = x0; x <= x1; x++) {
        const idx = (y * width + x) * 4;
        sum += (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
      }
      line[y] = Math.round(sum / count);
    }
    return line;
  }
}

/**
 * Binarizes a 1D luminance scanline using either adaptive local mean (handles glare & shadows)
 * or global midpoint threshold (handles soft-focus blur), returning run lengths starting
 * with a white (0) run if `startsBlack` is false.
 */
function binarizeToRuns(
  lum: Uint8Array,
  adaptive: boolean,
  bias = 0
): { runs: number[]; startsBlack: boolean } {
  const n = lum.length;
  const bits = new Uint8Array(n);

  if (adaptive) {
    // Prefix sums for O(n) local moving average
    const prefix = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + lum[i];
    const halfWin = Math.max(12, Math.min(48, Math.floor(n / 16)));
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - halfWin);
      const hi = Math.min(n, i + halfWin + 1);
      const localMean = (prefix[hi] - prefix[lo]) / (hi - lo);
      bits[i] = lum[i] < localMean - 4 + bias ? 1 : 0;
    }
  } else {
    let minV = 255;
    let maxV = 0;
    for (let i = 0; i < n; i++) {
      if (lum[i] < minV) minV = lum[i];
      if (lum[i] > maxV) maxV = lum[i];
    }
    if (maxV - minV < 18) return { runs: [], startsBlack: false };
    const threshold = (minV + maxV) * 0.5 + bias;
    for (let i = 0; i < n; i++) {
      bits[i] = lum[i] < threshold ? 1 : 0;
    }
  }

  const runs: number[] = [];
  let current = bits[0];
  let len = 1;
  for (let i = 1; i < n; i++) {
    if (bits[i] === current) {
      len++;
    } else {
      runs.push(len);
      current = bits[i];
      len = 1;
    }
  }
  runs.push(len);
  return { runs, startsBlack: bits[0] === 1 };
}

function tryDecodeEan13Or8FromRuns(
  runs: number[],
  startsBlack: boolean
): DecodedLinearBarcode | null {
  // We need start index `s` to be a BLACK bar (guard bar 1), preceded by a quiet space (runs[s-1])
  const firstBlack = startsBlack ? 0 : 1;

  for (let s = firstBlack; s + 3 < runs.length; s += 2) {
    // Check quiet zone before start guard (if not at very edge)
    const guardAvg = (runs[s] + runs[s + 1] + runs[s + 2]) / 3;
    if (guardAvg < 0.9) continue;
    if (!isGuard111(runs, s, 0)) continue;
    if (s > 0 && runs[s - 1] < guardAvg * 3.5) continue;

    // --- Attempt EAN-13 / UPC-A (59 runs total: 3 start + 24 left + 5 center + 24 right + 3 end) ---
    if (s + 59 <= runs.length) {
      let leftErr = 0;
      let parity = "";
      let leftDigits = "";
      let ok = true;

      for (let i = 0; i < 6; i++) {
        const m = matchLeftDigit(runs, s + 3 + i * 4);
        if (!m) {
          ok = false;
          break;
        }
        leftDigits += String(m.digit);
        parity += m.parity;
        leftErr += m.error;
      }

      if (ok && parity in PARITY_TO_FIRST_DIGIT) {
        const firstDigit = PARITY_TO_FIRST_DIGIT[parity];
        // Compute accurate module width from the 6 left digits (42 modules)
        let leftTotalPx = 0;
        for (let k = 0; k < 24; k++) leftTotalPx += runs[s + 3 + k];
        const modW = leftTotalPx / 42;

        if (isCenterGuard(runs, s + 27, modW)) {
          let rightDigits = "";
          let rightErr = 0;
          let rightOk = true;
          for (let i = 0; i < 6; i++) {
            const m = matchPattern(runs, s + 32 + i * 4, R_PATTERNS);
            if (!m) {
              rightOk = false;
              break;
            }
            rightDigits += String(m.digit);
            rightErr += m.error;
          }

          if (rightOk && isGuard111(runs, s + 56, modW)) {
            const code13 = `${firstDigit}${leftDigits}${rightDigits}`;
            const expectedCheck = computeGtinCheckDigit(code13.slice(0, 12));
            if (expectedCheck === Number(code13[12])) {
              const avgErr = (leftErr + rightErr) / 12;
              const isUpcA = code13.startsWith("0");
              return {
                code: isUpcA ? code13.slice(1) : code13,
                format: isUpcA ? "UPC-A" : "EAN-13",
                confidence: Math.max(0.1, 1 - avgErr),
              };
            }
          }
        }
      }
    }

    // --- Attempt EAN-8 (43 runs total: 3 start + 16 left + 5 center + 16 right + 3 end) ---
    if (s + 43 <= runs.length) {
      let leftErr = 0;
      let leftDigits = "";
      let ok = true;
      for (let i = 0; i < 4; i++) {
        const m = matchPattern(runs, s + 3 + i * 4, L_PATTERNS);
        if (!m) {
          ok = false;
          break;
        }
        leftDigits += String(m.digit);
        leftErr += m.error;
      }

      if (ok) {
        let leftTotalPx = 0;
        for (let k = 0; k < 16; k++) leftTotalPx += runs[s + 3 + k];
        const modW = leftTotalPx / 28;

        if (isCenterGuard(runs, s + 19, modW)) {
          let rightDigits = "";
          let rightErr = 0;
          let rightOk = true;
          for (let i = 0; i < 4; i++) {
            const m = matchPattern(runs, s + 24 + i * 4, R_PATTERNS);
            if (!m) {
              rightOk = false;
              break;
            }
            rightDigits += String(m.digit);
            rightErr += m.error;
          }

          if (rightOk && isGuard111(runs, s + 40, modW)) {
            const code8 = `${leftDigits}${rightDigits}`;
            const expectedCheck = computeGtinCheckDigit(code8.slice(0, 7));
            if (expectedCheck === Number(code8[7])) {
              const avgErr = (leftErr + rightErr) / 8;
              return {
                code: code8,
                format: "EAN-8",
                confidence: Math.max(0.1, 1 - avgErr),
              };
            }
          }
        }
      }
    }
  }

  return null;
}

function tryDecodeDirections(lum: Uint8Array): DecodedLinearBarcode | null {
  const modes: ReadonlyArray<{ adaptive: boolean; bias: number }> = [
    { adaptive: true, bias: 0 },
    { adaptive: false, bias: 0 },
    { adaptive: true, bias: 8 },
    { adaptive: false, bias: -10 },
  ];

  for (const mode of modes) {
    const { runs, startsBlack } = binarizeToRuns(lum, mode.adaptive, mode.bias);
    if (runs.length < 43) continue;

    // Forward direction (left-to-right)
    const fwd = tryDecodeEan13Or8FromRuns(runs, startsBlack);
    if (fwd) return fwd;

    // Reverse direction (upside-down 180° barcode)
    const revRuns = runs.slice().reverse();
    const endsBlack = startsBlack ? runs.length % 2 === 1 : runs.length % 2 === 0;
    const rev = tryDecodeEan13Or8FromRuns(revRuns, endsBlack);
    if (rev) return rev;
  }

  return null;
}

function decodeFromLuminanceLine(lum: Uint8Array, allowInverted = true): DecodedLinearBarcode | null {
  const normal = tryDecodeDirections(lum);
  if (normal) return normal;

  // Inverted barcodes (white bars on black/dark cans such as energy drinks or dark boxes)
  if (allowInverted) {
    const inverted = new Uint8Array(lum.length);
    for (let i = 0; i < lum.length; i++) inverted[i] = 255 - lum[i];
    return tryDecodeDirections(inverted);
  }

  return null;
}

/**
 * Decodes an EAN-13, UPC-A, or EAN-8 barcode from an RGBA image buffer.
 * Scans multiple horizontal and vertical scanlines and requires either 2 agreeing
 * scanlines or a single high-confidence read (> 0.80) for maximum reliability.
 */
export function decodeLinearBarcodeFromImageData(
  img: RgbaImageLike,
  options?: { scanVertical?: boolean; scanlineCount?: number }
): DecodedLinearBarcode | null {
  if (!img || img.width < 120 || img.height < 20) return null;

  const scanVertical = options?.scanVertical ?? true;
  const lineCount = Math.max(7, Math.min(25, options?.scanlineCount ?? 15));

  const votes = new Map<string, { best: DecodedLinearBarcode; count: number }>();

  const recordVote = (hit: DecodedLinearBarcode | null): DecodedLinearBarcode | null => {
    if (!hit) return null;
    const existing = votes.get(hit.code);
    if (existing) {
      existing.count += 1;
      if (hit.confidence > existing.best.confidence) existing.best = hit;
      if (existing.count >= 2) return existing.best;
    } else {
      votes.set(hit.code, { best: hit, count: 1 });
    }
    return null;
  };

  // Horizontal scanlines (prioritize center outward where the viewfinder sits)
  const hOrder: number[] = [];
  const stepH = img.height / (lineCount + 1);
  const midIdx = Math.floor(lineCount / 2);
  for (let delta = 0; delta <= midIdx + 1; delta++) {
    const a = midIdx + delta;
    const b = midIdx - delta;
    if (a >= 0 && a < lineCount) hOrder.push(Math.round((a + 1) * stepH));
    if (delta > 0 && b >= 0 && b < lineCount) hOrder.push(Math.round((b + 1) * stepH));
  }

  for (const y of hOrder) {
    const lum = sampleScanlineLuminance(img, true, y);
    const confirmed = recordVote(decodeFromLuminanceLine(lum));
    if (confirmed) return confirmed;
  }

  // Vertical scanlines (handles 90° / 270° rotated barcodes)
  if (scanVertical && img.height >= 120) {
    const vCount = Math.min(11, lineCount);
    const stepV = img.width / (vCount + 1);
    for (let i = 0; i < vCount; i++) {
      const x = Math.round((i + 1) * stepV);
      const lum = sampleScanlineLuminance(img, false, x);
      const confirmed = recordVote(decodeFromLuminanceLine(lum));
      if (confirmed) return confirmed;
    }
  }

  // Single-scanline fallback only when confidence is very high (clean fit + valid GS1 checksum)
  let topSingle: DecodedLinearBarcode | null = null;
  for (const entry of votes.values()) {
    if (
      entry.best.confidence >= 0.78 &&
      (!topSingle || entry.best.confidence > topSingle.confidence)
    ) {
      topSingle = entry.best;
    }
  }

  return topSingle;
}
