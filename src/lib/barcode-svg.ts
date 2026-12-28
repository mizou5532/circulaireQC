/**
 * Pure TypeScript ISO/IEC 15417 Code 128 (Auto Code-C / Code-B) & EAN-13 SVG generator.
 * Produces crisp, laser-scannable high-contrast vector barcodes with quiet zones
 * for Quebec loyalty cards (PC Optimum, Scène+, Moi, Costco, Jean Coutu, Adonis).
 */

// Official 107 Code 128 bar-space module width patterns (indices 0..106)
// Indices 0..105 = 11 modules each; index 106 (STOP) = 13 modules (2331112).
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const START_C = 105;
const CODE_B_SWITCH = 100;
const STOP_CODE = 106;

const EAN_L = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const EAN_G = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
];
const EAN_R = [
  "1110010", "1100110", "1101100", "1000010", "1011100",
  "1001110", "1010000", "1000100", "1001000", "1110100",
];
const EAN_PARITY = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

export interface BarcodeSvgResult {
  formatUsed: "CODE128" | "EAN13";
  encodedValue: string;
  codes: number[];
  checksum: number;
  totalModules: number;
  svg: string;
}

export function sanitizeCardNumber(raw: string): string {
  return raw.replace(/\s+/g, "").trim();
}

export function formatCardNumberDisplay(raw: string): string {
  const clean = sanitizeCardNumber(raw);
  if (!clean) return "";
  if (/^\d{13}$/.test(clean)) {
    return `${clean[0]} ${clean.slice(1, 7)} ${clean.slice(7)}`;
  }
  // Une adresse ou un code avec des lettres se lit mieux d'un seul morceau.
  if (!/^\d+$/.test(clean)) return clean;
  return clean.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * Encodes an ASCII string into Code 128 symbol values (auto-using Code 128C for
 * pure numeric loyalty cards >= 4 digits for compact, ultra-scannable bars).
 */
export function encodeCode128Values(rawInput: string): {
  codes: number[];
  checksum: number;
  sanitized: string;
} {
  const sanitized = sanitizeCardNumber(rawInput).replace(/[^\x20-\x7E]/g, "");
  if (!sanitized) {
    throw new Error("Numéro de carte vide ou invalide pour Code 128.");
  }

  const codes: number[] = [];
  const isPureDigits = /^\d+$/.test(sanitized);

  if (isPureDigits && sanitized.length >= 4) {
    // Use high-density Code 128C for numeric pairs (ideal for 16-20 digit QC loyalty cards)
    codes.push(START_C);
    let i = 0;
    while (i + 1 < sanitized.length) {
      codes.push(Number.parseInt(sanitized.slice(i, i + 2), 10));
      i += 2;
    }
    if (i < sanitized.length) {
      // Switch to Code B for final trailing odd digit
      codes.push(CODE_B_SWITCH);
      codes.push(sanitized.charCodeAt(i) - 32);
    }
  } else {
    codes.push(START_B);
    for (let i = 0; i < sanitized.length; i++) {
      codes.push(sanitized.charCodeAt(i) - 32);
    }
  }

  let sum = codes[0];
  for (let i = 1; i < codes.length; i++) {
    sum += codes[i] * i;
  }
  const checksum = sum % 103;
  codes.push(checksum, STOP_CODE);

  return { codes, checksum, sanitized };
}

function buildSvgFromBinaryBits(
  bits: string,
  quietZoneModules = 10,
  barHeight = 96
): { svg: string; totalModules: number } {
  const totalModules = bits.length + quietZoneModules * 2;
  const rects: string[] = [];

  let i = 0;
  while (i < bits.length) {
    if (bits[i] === "1") {
      const start = i;
      while (i < bits.length && bits[i] === "1") i += 1;
      const runWidth = i - start;
      rects.push(
        `<rect x="${start + quietZoneModules}" y="0" width="${runWidth}" height="${barHeight}" fill="#000000"/>`
      );
    } else {
      i += 1;
    }
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${barHeight}" width="100%" height="100%" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Code-barres de carte de fidélité">`,
    `<rect x="0" y="0" width="${totalModules}" height="${barHeight}" fill="#FFFFFF"/>`,
    ...rects,
    `</svg>`,
  ].join("");

  return { svg, totalModules };
}

export function generateCode128Svg(rawInput: string, barHeight = 96): BarcodeSvgResult {
  const { codes, checksum, sanitized } = encodeCode128Values(rawInput);

  let bits = "";
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    for (let p = 0; p < pattern.length; p++) {
      const width = Number.parseInt(pattern[p], 10);
      const isBar = p % 2 === 0;
      bits += (isBar ? "1" : "0").repeat(width);
    }
  }

  const { svg, totalModules } = buildSvgFromBinaryBits(bits, 10, barHeight);
  return {
    formatUsed: "CODE128",
    encodedValue: sanitized,
    codes,
    checksum,
    totalModules,
    svg,
  };
}

export function computeEan13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number.parseInt(first12[i], 10);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

export function generateEan13Svg(rawInput: string, barHeight = 96): BarcodeSvgResult {
  const digits = rawInput.replace(/\D/g, "");
  if (digits.length !== 12 && digits.length !== 13) {
    // Fallback cleanly to Code 128 if user entered a non-13-digit card
    return generateCode128Svg(rawInput, barHeight);
  }
  const first12 = digits.slice(0, 12);
  const check = computeEan13CheckDigit(first12);
  const full13 = digits.length === 13 ? digits : `${first12}${check}`;

  const firstDigit = Number.parseInt(full13[0], 10);
  const parity = EAN_PARITY[firstDigit];
  let bits = "101"; // left guard
  for (let i = 1; i <= 6; i++) {
    const d = Number.parseInt(full13[i], 10);
    bits += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  bits += "01010"; // center guard
  for (let i = 7; i <= 12; i++) {
    const d = Number.parseInt(full13[i], 10);
    bits += EAN_R[d];
  }
  bits += "101"; // right guard

  const { svg, totalModules } = buildSvgFromBinaryBits(bits, 9, barHeight);
  return {
    formatUsed: "EAN13",
    encodedValue: full13,
    codes: full13.split("").map((d) => Number.parseInt(d, 10)),
    checksum: check,
    totalModules,
    svg,
  };
}

export function generateBarcodeSvg(
  cardNumber: string,
  format: "CODE128" | "EAN13" = "CODE128",
  barHeight = 96
): BarcodeSvgResult {
  if (format === "EAN13") {
    return generateEan13Svg(cardNumber, barHeight);
  }
  return generateCode128Svg(cardNumber, barHeight);
}
