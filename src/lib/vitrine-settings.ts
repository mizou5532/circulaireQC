import type { SurfaceThemeId, UserAppearanceSettings } from "./appearance";
import { formatMoment } from "./vitrine-format";

/* ---------- Thème et fond ---------- */

export type ThemeChoice = "light" | "dark" | "auto";

/** Un fond appartient à un seul thème : la page montre d'abord le thème, puis ses fonds. */
export function themeOf(surface: SurfaceThemeId): ThemeChoice {
  if (surface === "auto") return "auto";
  return surface === "dark" || surface === "oled" ? "dark" : "light";
}

/** Fond à prendre en changeant de thème : le même s'il convient déjà, sinon celui de départ. */
export function surfaceForTheme(theme: ThemeChoice, current: SurfaceThemeId): SurfaceThemeId {
  if (theme === themeOf(current)) return current;
  return theme === "auto" ? "auto" : theme === "dark" ? "dark" : "warm";
}

/* ---------- Remettre une section au départ ---------- */

/** Ce qu'il faut changer pour revenir au départ, et de quoi l'annuler ; `null` si rien n'a bougé. */
export function resetValues<T extends object, K extends keyof T>(
  current: T,
  defaults: Pick<T, K>,
  keys: readonly K[]
): { patch: Pick<T, K>; undo: Pick<T, K> } | null {
  const changed = keys.filter((k) => JSON.stringify(current[k]) !== JSON.stringify(defaults[k]));
  if (changed.length === 0) return null;
  const pick = (from: Pick<T, K>) => Object.fromEntries(changed.map((k) => [k, from[k]])) as unknown as Pick<T, K>;
  return { patch: pick(defaults), undo: pick(current) };
}

/* ---------- Chercher un réglage ---------- */

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Sections et réglages qui contiennent tous les mots cherchés (titre, aide, mots voisins). */
export function findSettings<R extends { title: string; help?: string; words?: string }, S extends { title: string; rows: R[] }>(
  sections: S[],
  query: string
): S[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return sections;
  const has = (text: string) => words.every((w) => plain(text).includes(w));
  return sections
    .map((s) => (has(s.title) ? s : { ...s, rows: s.rows.filter((r) => has(`${r.title} ${r.help ?? ""} ${r.words ?? ""}`)) }))
    .filter((s) => s.rows.length > 0);
}

/* ---------- Diagnostic ---------- */

export interface DiagnosticFacts {
  build: string | undefined;
  commit: string | undefined;
  browser: string;
  screen: string;
  online: boolean;
  installed: boolean;
  appearance: UserAppearanceSettings;
  linked: boolean;
  lists: number;
  favorites: number;
  lastPrice: string | null;
}

/** Texte à coller dans un signalement. Jamais de code de synchro, de code postal ni de clé. */
export function siteDiagnostic(f: DiagnosticFacts): string {
  const s = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  return [
    "CirculaireQC, diagnostic",
    `Version : ${formatMoment(f.build)}${f.commit ? ` (${f.commit})` : ""}`,
    `Navigateur : ${f.browser}`,
    `Écran : ${f.screen}`,
    `En ligne : ${f.online ? "oui" : "non"}, installé : ${f.installed ? "oui" : "non"}`,
    `Style : ${f.appearance.designStyle}, fond ${f.appearance.surface}, couleur ${f.appearance.accent}, texte ${f.appearance.fontScale}`,
    `Appareils reliés : ${f.linked ? "oui" : "non"}`,
    `Contenu : ${s(f.lists, "liste")}, ${s(f.favorites, "favori")}`,
    `Dernier relevé de prix : ${formatMoment(f.lastPrice)}`,
  ].join("\n");
}
