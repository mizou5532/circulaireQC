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
