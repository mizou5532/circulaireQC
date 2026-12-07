/**
 * Pure GS1 / retail barcode utilities (UPC-A, UPC-E, EAN-13, EAN-8, GTIN-14).
 * Zero DOM dependencies — safe for both browser and Node.js server/tests.
 */

export type BarcodeSymbology =
  | "UPC-A"
  | "EAN-13"
  | "EAN-8"
  | "UPC-E"
  | "GTIN-14"
  | "CODE-128"
  | "UNKNOWN";

export interface NormalizedBarcode {
  /** Raw numeric digits extracted from input */
  rawDigits: string;
  /** Canonical code used for deduplication and caching (UPC-E expanded to 12-digit UPC-A) */
  canonicalCode: string;
  /** 13-digit EAN-13 representation when applicable (leading 0 added for 12-digit UPC-A) */
  ean13: string | null;
  /** 12-digit UPC-A representation when applicable (EAN-13 starting with 0, or expanded UPC-E) */
  upca: string | null;
  /** Ordered list of candidate codes to try against external product databases */
  lookupCandidates: string[];
  /** Human-readable grouped barcode string (e.g. "0 65137 96122 8") */
  formattedDisplay: string;
  symbology: BarcodeSymbology;
  /** True when the GS1 Mod-10 check digit is mathematically valid */
  checkDigitValid: boolean;
}

/** Strips all non-numeric characters from a scanned or manually typed barcode. */
export function cleanBarcodeDigits(raw: string): string {
  return String(raw ?? "").replace(/[^0-9]/g, "");
}

/**
 * Computes the standard GS1 Mod-10 check digit for a GTIN payload
 * (everything except the trailing check digit: 7, 11, 12, or 13 digits).
 * Weights alternate 3, 1, 3, 1... starting from the RIGHTMOST payload digit.
 */
export function computeGtinCheckDigit(payloadWithoutCheck: string): number {
  let sum = 0;
  for (let i = 0; i < payloadWithoutCheck.length; i++) {
    const digit = payloadWithoutCheck.charCodeAt(payloadWithoutCheck.length - 1 - i) - 48;
    if (digit < 0 || digit > 9) return -1;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Expands a 6-, 7-, or 8-digit UPC-E barcode into its equivalent 12-digit UPC-A.
 * - 8 digits: [numberSystem (0 or 1)][6 body digits][checkDigit]
 * - 7 digits: [numberSystem (0 or 1)][6 body digits] (check digit computed)
 * - 6 digits: [6 body digits] (assumes numberSystem = 0, check digit computed)
 * Returns null if the input is not a valid UPC-E structure or check digit mismatches.
 */
export function expandUpcEToUpcA(rawUpce: string): string | null {
  const digits = cleanBarcodeDigits(rawUpce);
  let numberSystem = "0";
  let body = "";
  let providedCheck: number | null = null;

  if (digits.length === 8) {
    if (digits[0] !== "0" && digits[0] !== "1") return null;
    numberSystem = digits[0];
    body = digits.slice(1, 7);
    providedCheck = Number(digits[7]);
  } else if (digits.length === 7) {
    if (digits[0] !== "0" && digits[0] !== "1") return null;
    numberSystem = digits[0];
    body = digits.slice(1, 7);
  } else if (digits.length === 6) {
    body = digits;
  } else {
    return null;
  }

  const [d1, d2, d3, d4, d5, d6] = body.split("");
  let manufacturer: string;
  let product: string;

  if (d6 === "0" || d6 === "1" || d6 === "2") {
    manufacturer = `${d1}${d2}${d6}00`;
    product = `00${d3}${d4}${d5}`;
  } else if (d6 === "3") {
    manufacturer = `${d1}${d2}${d3}00`;
    product = `000${d4}${d5}`;
  } else if (d6 === "4") {
    manufacturer = `${d1}${d2}${d3}${d4}0`;
    product = `0000${d5}`;
  } else {
    manufacturer = `${d1}${d2}${d3}${d4}${d5}`;
    product = `0000${d6}`;
  }

  const payload11 = `${numberSystem}${manufacturer}${product}`;
  const expectedCheck = computeGtinCheckDigit(payload11);
  if (expectedCheck < 0) return null;
  if (providedCheck !== null && providedCheck !== expectedCheck) {
    return null;
  }

  return `${payload11}${expectedCheck}`;
}

/**
 * Validates the GS1 Mod-10 check digit for standard retail GTIN lengths:
 * EAN-8 (8), UPC-A (12), EAN-13 (13), GTIN-14 (14), or 8-digit UPC-E.
 */
export function isValidGtinCheckDigit(
  raw: string,
  hintSymbology?: BarcodeSymbology
): boolean {
  const digits = cleanBarcodeDigits(raw);
  if (hintSymbology === "UPC-E") {
    return expandUpcEToUpcA(digits) !== null;
  }
  if (digits.length === 8) {
    const ean8Expected = computeGtinCheckDigit(digits.slice(0, 7));
    if (ean8Expected === Number(digits[7])) return true;
    // Could also be an 8-digit UPC-E (starts with 0 or 1)
    return expandUpcEToUpcA(digits) !== null;
  }
  if (digits.length === 12 || digits.length === 13 || digits.length === 14) {
    const expected = computeGtinCheckDigit(digits.slice(0, -1));
    return expected === Number(digits[digits.length - 1]);
  }
  if (digits.length === 6 || digits.length === 7) {
    return expandUpcEToUpcA(digits) !== null;
  }
  return false;
}

/** Maps ZXing / BarcodeDetector format strings to our unified BarcodeSymbology. */
export function mapFormatToSymbology(formatRaw?: string | null): BarcodeSymbology {
  const f = (formatRaw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (f === "upca") return "UPC-A";
  if (f === "upce") return "UPC-E";
  if (f === "ean13") return "EAN-13";
  if (f === "ean8") return "EAN-8";
  if (f === "itf14" || f === "gtin14") return "GTIN-14";
  if (f === "code128") return "CODE-128";
  return "UNKNOWN";
}

/** Infers symbology from digit length + check digit when no scanner format hint is present. */
export function detectBarcodeSymbology(
  digits: string,
  formatHint?: string | null
): BarcodeSymbology {
  const mapped = mapFormatToSymbology(formatHint);
  if (mapped !== "UNKNOWN") return mapped;

  if (digits.length === 12) return "UPC-A";
  if (digits.length === 13) return "EAN-13";
  if (digits.length === 14) return "GTIN-14";
  if (digits.length === 8) {
    // Distinguish EAN-8 vs 8-digit UPC-E: check EAN-8 first unless only UPC-E is valid
    const ean8Valid = computeGtinCheckDigit(digits.slice(0, 7)) === Number(digits[7]);
    const upceValid = expandUpcEToUpcA(digits) !== null;
    if (!ean8Valid && upceValid) return "UPC-E";
    return "EAN-8";
  }
  if (digits.length === 6 || digits.length === 7) return "UPC-E";
  return "UNKNOWN";
}

/** Formats retail barcodes cleanly with standard visual spacing (like on packaging). */
export function formatBarcodeForDisplay(digits: string, symbology?: BarcodeSymbology): string {
  const clean = cleanBarcodeDigits(digits);
  if (clean.length === 12 || symbology === "UPC-A") {
    if (clean.length === 12) {
      return `${clean[0]} ${clean.slice(1, 6)} ${clean.slice(6, 11)} ${clean[11]}`;
    }
  }
  if (clean.length === 13) {
    // North American UPC-A encoded as EAN-13 with leading 0 -> show nicely
    if (clean.startsWith("0")) {
      return `${clean[0]} ${clean.slice(1, 7)} ${clean.slice(7, 13)}`;
    }
    return `${clean[0]} ${clean.slice(1, 7)} ${clean.slice(7, 13)}`;
  }
  if (clean.length === 8) {
    return `${clean.slice(0, 4)} ${clean.slice(4, 8)}`;
  }
  if (clean.length === 14) {
    return `${clean.slice(0, 2)} ${clean.slice(2, 8)} ${clean.slice(8, 13)} ${clean[13]}`;
  }
  return clean;
}

/**
 * Normalizes any scanned or typed barcode into canonical forms & ordered lookup candidates.
 * Crucially bridges North American UPC-A (12 digits: 065137961228) and EAN-13 (13 digits: 0065137961228)
 * as well as UPC-E expansion!
 */
export function normalizeBarcodeForLookup(
  raw: string,
  formatHint?: string | null
): NormalizedBarcode {
  const rawDigits = cleanBarcodeDigits(raw);
  const symbology = detectBarcodeSymbology(rawDigits, formatHint);

  let upca: string | null = null;
  let ean13: string | null = null;
  let canonicalCode = rawDigits;
  let checkDigitValid = false;

  if (symbology === "UPC-E") {
    const expanded = expandUpcEToUpcA(rawDigits);
    if (expanded) {
      upca = expanded;
      ean13 = `0${expanded}`;
      canonicalCode = expanded;
      checkDigitValid = true;
    }
  } else if (rawDigits.length === 12) {
    upca = rawDigits;
    ean13 = `0${rawDigits}`;
    canonicalCode = rawDigits;
    checkDigitValid = computeGtinCheckDigit(rawDigits.slice(0, 11)) === Number(rawDigits[11]);
  } else if (rawDigits.length === 13) {
    ean13 = rawDigits;
    if (rawDigits.startsWith("0")) {
      upca = rawDigits.slice(1);
    }
    canonicalCode = rawDigits;
    checkDigitValid = computeGtinCheckDigit(rawDigits.slice(0, 12)) === Number(rawDigits[12]);
  } else if (rawDigits.length === 8) {
    canonicalCode = rawDigits;
    checkDigitValid = computeGtinCheckDigit(rawDigits.slice(0, 7)) === Number(rawDigits[7]);
    if (!checkDigitValid) {
      const expanded = expandUpcEToUpcA(rawDigits);
      if (expanded) {
        upca = expanded;
        ean13 = `0${expanded}`;
        canonicalCode = expanded;
        checkDigitValid = true;
      }
    }
  } else if (rawDigits.length === 14) {
    canonicalCode = rawDigits;
    checkDigitValid = computeGtinCheckDigit(rawDigits.slice(0, 13)) === Number(rawDigits[13]);
    // GTIN-14 with indicator 0 wraps an EAN-13 / UPC-A
    if (rawDigits.startsWith("0")) {
      const inner13 = rawDigits.slice(1);
      if (computeGtinCheckDigit(inner13.slice(0, 12)) === Number(inner13[12])) {
        ean13 = inner13;
        if (inner13.startsWith("0")) upca = inner13.slice(1);
      }
    }
  }

  // Build ordered deduplicated lookup candidates.
  // Open Food Facts stores North American products primarily under 13-digit EAN-13 ("0" + UPC-A)
  // AND also resolves 12-digit UPC-A; UPCitemdb prefers 12-digit UPC-A.
  const candidates: string[] = [];
  const pushUnique = (v: string | null) => {
    if (v && !candidates.includes(v)) candidates.push(v);
  };
  if (ean13) pushUnique(ean13);
  if (upca) pushUnique(upca);
  pushUnique(rawDigits);

  // Display preference: for North American EAN-13 starting with 0 (actually UPC-A),
  // formatting the 12-digit UPC-A matches what's printed right on the box in Quebec!
  const displayCode = upca && (symbology === "UPC-A" || symbology === "UPC-E" || rawDigits.length === 12)
    ? upca
    : canonicalCode;

  return {
    rawDigits,
    canonicalCode,
    ean13,
    upca,
    lookupCandidates: candidates,
    formattedDisplay: formatBarcodeForDisplay(displayCode, symbology),
    symbology,
    checkDigitValid,
  };
}

/**
 * Returns a stable canonical equivalence key so that UPC-A `065137961228`,
 * EAN-13 `0065137961228`, and an equivalent UPC-E all collapse to the exact same key!
 */
export function canonicalBarcodeEquivalenceKey(raw: string, formatHint?: string | null): string {
  const norm = normalizeBarcodeForLookup(raw, formatHint);
  return norm.ean13 ?? norm.canonicalCode;
}

export interface LiveScanCandidate {
  rawValue: string;
  format?: string | null;
  engine: "zxing-wasm" | "native" | "js-1d";
  /** If true (e.g. static photo or dual-engine agreement), confirms on first valid read */
  instantConfirm?: boolean;
}

export interface ConfirmedScanResult {
  code: string;
  normalized: NormalizedBarcode;
  engine: LiveScanCandidate["engine"];
  readsCount: number;
}

/**
 * Temporal consensus tracker for live video scanning.
 * Eliminates 1D false reads caused by motion blur or partial bars while keeping
 * real barcode confirmation under ~200ms (2 matching valid reads within windowMs).
 */
export class BarcodeConsensusTracker {
  private readonly requiredReads: number;
  private readonly windowMs: number;
  private readonly history: Array<{
    key: string;
    normalized: NormalizedBarcode;
    engine: LiveScanCandidate["engine"];
    at: number;
  }> = [];

  constructor(options?: { requiredReads?: number; windowMs?: number }) {
    this.requiredReads = Math.max(1, options?.requiredReads ?? 2);
    this.windowMs = Math.max(300, options?.windowMs ?? 1500);
  }

  reset(): void {
    this.history.length = 0;
  }

  /**
   * Feeds a raw detection from any engine.
   * Returns a ConfirmedScanResult once consensus is reached, or null if still waiting.
   */
  observe(candidate: LiveScanCandidate, nowMs = Date.now()): ConfirmedScanResult | null {
    const digits = cleanBarcodeDigits(candidate.rawValue);
    if (digits.length < 6 || digits.length > 14) return null;

    const normalized = normalizeBarcodeForLookup(digits, candidate.format);

    // Retail 1D formats MUST pass GS1 check-digit math (eliminates 90%+ of random noise reads)
    const requiresGtinCheck =
      normalized.symbology === "UPC-A" ||
      normalized.symbology === "EAN-13" ||
      normalized.symbology === "EAN-8" ||
      normalized.symbology === "UPC-E" ||
      normalized.symbology === "GTIN-14";

    if (requiresGtinCheck && !normalized.checkDigitValid) {
      return null;
    }
    if (!requiresGtinCheck && digits.length < 8) {
      return null;
    }

    const key = normalized.ean13 ?? normalized.canonicalCode;
    // In North America/Quebec, an EAN-13 with leading "0" is printed on boxes as 12-digit UPC-A
    const preferredCode = normalized.upca ?? normalized.canonicalCode;

    if (candidate.instantConfirm || this.requiredReads <= 1) {
      this.reset();
      return {
        code: preferredCode,
        normalized,
        engine: candidate.engine,
        readsCount: 1,
      };
    }

    // Prune stale observations outside window
    const cutoff = nowMs - this.windowMs;
    while (this.history.length > 0 && this.history[0].at < cutoff) {
      this.history.shift();
    }

    this.history.push({ key, normalized, engine: candidate.engine, at: nowMs });

    const matching = this.history.filter((h) => h.key === key);
    if (matching.length >= this.requiredReads) {
      this.reset();
      return {
        code: preferredCode,
        normalized,
        engine: candidate.engine,
        readsCount: matching.length,
      };
    }

    return null;
  }
}
