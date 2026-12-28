/** Disposition des pages d'une circulaire dans Vitrine : côte à côte ou l'une sous l'autre. */
export type ReaderLayout = "row" | "stack";

/** Propre à cet appareil, jamais synchronisé (un ordinateur n'est pas un téléphone). */
const LAYOUT_KEY = "circulaireqc_vitrine_reader_v1";

/** `null` : rien de choisi, la largeur de l'écran décide. */
export function loadReaderLayout(): ReaderLayout | null {
  try {
    const v = window.localStorage.getItem(LAYOUT_KEY);
    return v === "row" || v === "stack" ? v : null;
  } catch {
    return null;
  }
}

export function saveReaderLayout(layout: ReaderLayout | null) {
  try {
    if (layout) window.localStorage.setItem(LAYOUT_KEY, layout);
    else window.localStorage.removeItem(LAYOUT_KEY);
  } catch {
    // Navigation privée : la disposition vaut pour cette visite.
  }
}
