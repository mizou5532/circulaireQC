/**
 * V3.5 (P1-14) — Titres de circulaires Flipp en français québécois.
 * Flipp renvoie souvent des titres anglais/tronqués (« Weekly Flyer - Valid Thursday… », « Flyer »,
 * « Indexed », « Sante », « Holiday Insiders Report »). Les dates étant déjà affichées en français
 * juste en dessous, on retire les mentions de validité anglaises redondantes.
 */
const EXACT_TITLES: Array<[RegExp, string]> = [
  [/^weekly\s*flyer$/i, "Circulaire de la semaine"],
  [/^weekly\s*ad$/i, "Circulaire de la semaine"],
  [/^flyer$/i, "Circulaire"],
  [/^circulaire$/i, "Circulaire"],
  [/^indexed$/i, "Catalogue complet"],
  [/^sante$/i, "Santé"],
  [/^health$/i, "Santé"],
  [/^beauty$/i, "Beauté"],
  [/^holiday\s+insiders?\s+report$/i, "Guide des Fêtes"],
  [/^holiday\s+gift\s+guide$/i, "Guide-cadeaux des Fêtes"],
  [/^gift\s+guide$/i, "Guide-cadeaux"],
  [/^black\s+friday$/i, "Vendredi fou"],
  [/^cyber\s+monday$/i, "Cyberlundi"],
  [/^boxing\s+day$/i, "Après-Noël"],
  [/^weekly\s+specials?$/i, "Spéciaux de la semaine"],
  [/^in[\s-]?store\s+specials?$/i, "Spéciaux en magasin"],
  [/^pharmacy$/i, "Pharmacie"],
  [/^grocery$/i, "Épicerie"],
];

export function formatQuebecFlyerTitle(rawName: string | null | undefined): string {
  let t = (rawName ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "Circulaire";

  // Retire « - Valid Thursday November 27 - Wednesday December 3 » / « Valid until… » / « Valid from… »
  t = t
    .replace(/\s*[-–|:]\s*valid\b.*$/i, "")
    .replace(/\s*\(\s*valid\b[^)]*\)\s*/i, " ")
    .replace(/^valid\b.*$/i, "")
    .trim();

  for (const [re, fr] of EXACT_TITLES) {
    if (re.test(t)) return fr;
  }

  // Remplacements partiels fréquents
  t = t
    .replace(/\bweekly\s+flyer\b/i, "Circulaire de la semaine")
    .replace(/\bflyer\b/i, "Circulaire")
    .replace(/\bholiday\b/i, "des Fêtes")
    .replace(/\bsante\b/i, "Santé");

  return t || "Circulaire";
}

/**
 * V3.6 (QA 9) — Coquilles fréquentes dans le texte des détaillants (relevées au QA du 30 nov. 2026).
 * Corrigées à l'affichage SEULEMENT quand l'erreur est certaine (mot qui n'existe dans aucune des
 * deux langues). La casse d'origine (MAJUSCULES / Majuscule initiale) est conservée.
 * `prefix` = mot de contexte conservé tel quel (ex. « BEURRE » dans « BEURRE SALE »).
 */
const RETAILER_TYPOS: Array<{ re: RegExp; fix: (m: RegExpExecArray) => { keep: string; word: string; tail: string } }> = [
  { re: /\brevoln\b/gi, fix: () => ({ keep: "", word: "revlon", tail: "" }) },
  { re: /\bparnish\b/gi, fix: () => ({ keep: "", word: "panais", tail: "" }) },
  { re: /\bpeines de savon\b/gi, fix: () => ({ keep: "", word: "pains de savon", tail: "" }) },
  { re: /\bac{2,3}es+oires\b/gi, fix: () => ({ keep: "", word: "accessoires", tail: "" }) },
  { re: /\bartifical\b/gi, fix: () => ({ keep: "", word: "artificial", tail: "" }) },
  { re: /\bm{3,}eilleur(e?s?)\b/gi, fix: (m) => ({ keep: "", word: "meilleur", tail: m[1] ?? "" }) },
  // « Sale » sans accent seulement dans un contexte français non ambigu (≠ « Sale » anglais)
  {
    re: /\b(beurre|non|l[eé]g[eè]rement|demi|caramel|craquelins?)(\s+)sale(s?)\b/gi,
    fix: (m) => ({ keep: `${m[1]}${m[2]}`, word: "salé", tail: m[3] ?? "" }),
  },
  { re: /\bsante\b/gi, fix: () => ({ keep: "", word: "santé", tail: "" }) },
];

function applyCase(sample: string, replacement: string): string {
  if (/[a-z]/i.test(sample) && sample === sample.toUpperCase()) return replacement.toUpperCase();
  if (sample[0] && sample[0] !== sample[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Audit déc. 2026 (§5.4) : certains magasins remplissent la marque avec un mot de remplissage
 * (« PAS AFFICHÉ », « N/A »). Ce n'est pas une marque : on la traite comme absente.
 */
export function cleanFlyerBrand(brand: string | null | undefined): string | null {
  const fixed = fixRetailerTypos(brand ?? null);
  if (!fixed) return null;
  const key = fixed.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/^(?:pas|non) affiche$|^n\/?a$|^aucune?(?: marque)?$|^sans marque$|^-+$/.test(key)) return null;
  return fixed;
}

export function fixRetailerTypos(text: string): string;
export function fixRetailerTypos(text: string | null): string | null;
export function fixRetailerTypos(text: string | null): string | null {
  if (!text) return text;
  // Sauts de ligne Flipp (« BEURRE\nLACTANTIA ») → espace, sinon certains lecteurs les collent.
  let out = text.replace(/\s+/g, " ").trim();
  for (const { re, fix } of RETAILER_TYPOS) {
    out = out.replace(re, (...args: unknown[]) => {
      const match = args[0] as string;
      // args = [match, g1, …, gN, offset (number), input (string), groups?]
      const offsetIdx = args.findIndex((a, i) => i > 0 && typeof a === "number");
      const groups = args.slice(1, offsetIdx) as string[];
      const exec = Object.assign([match, ...groups], { index: 0, input: out }) as unknown as RegExpExecArray;
      const { keep, word, tail } = fix(exec);
      const sample = match.slice(keep.length);
      return `${keep}${applyCase(sample, word)}${sample === sample.toUpperCase() ? tail.toUpperCase() : tail}`;
    });
  }
  return out;
}

const FORMAT_WORDS = new Set([
  "sac", "sacs", "bag", "of", "de", "du", "des", "d", "le", "la", "les", "paquet", "pqt", "caisse",
  "boite", "boites", "format", "formats", "g", "kg", "lb", "lbs", "oz", "ml", "l", "un", "unites",
  "unite", "u", "ch", "mc", "md", "tm", "ou", "or", "et", "and", "certaines", "varietes",
]);

function titleWords(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
}

/**
 * Audit 11 déc. 2026 (M3) : Maxi publie « DÉLICES DU MARCHÉ, sac de 3 lb » (des oranges, mais le mot
 * n'est que sur la photo). Un titre qui n'a que la marque et le format reçoit une mention claire au
 * lieu de passer pour un nom de produit.
 */
export function labelNamelessFlyerItem(name: string, brand: string | null | undefined): string {
  const brandWords = new Set(titleWords(brand ?? ""));
  if (brandWords.size === 0) return name;
  const rest = titleWords(name).filter(
    (w) => !brandWords.has(w) && !FORMAT_WORDS.has(w) && !/^\d+$/.test(w) && !/^\d+(g|kg|lb|ml|l|oz)$/.test(w)
  );
  return rest.length === 0 ? `Produit non nommé (voir la photo) · ${name}` : name;
}
