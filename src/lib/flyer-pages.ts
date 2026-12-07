import type { FlyerPage } from "./types";

/**
 * Audit déc. 2026 (§3.2, §8.1, §8.4) : règles des pages d'un circulaire, partagées par l'extraction
 * (flipp.ts) et l'affichage (FlyerViewer) pour que « somme des pages = total d'articles ».
 */

type PageBounds = Pick<FlyerPage, "page" | "left" | "right">;

/**
 * Page d'un article selon le centre horizontal de sa zone. Chaque article tombe dans UNE seule page :
 * intervalle [gauche, droite[ (une zone pile sur la couture va à la page de droite), puis la dernière
 * page si l'article touche son bord droit, sinon la page la plus proche (avant : page 1 par défaut).
 */
export function pageForItemCenter<P extends PageBounds>(pages: P[], cx: number): P | undefined {
  if (!pages.length || !Number.isFinite(cx)) return pages[0];
  const inside = pages.find((p) => cx >= p.left && cx < p.right);
  if (inside) return inside;
  const onRightEdge = pages.find((p) => cx === p.right);
  if (onRightEdge) return onRightEdge;
  let best = pages[0];
  let bestGap = Number.POSITIVE_INFINITY;
  for (const p of pages) {
    const gap = cx < p.left ? p.left - cx : cx - p.right;
    if (gap < bestGap) {
      bestGap = gap;
      best = p;
    }
  }
  return best;
}

/**
 * Range chaque article dans exactement une page connue (celle calculée à l'extraction, sinon la
 * première) : la somme des pages égale donc toujours le nombre d'articles reçus.
 */
export function groupItemsByPage<T extends { pageNumber?: number }>(
  pages: Pick<FlyerPage, "page">[],
  items: T[]
): Map<number, T[]> {
  const byPage = new Map<number, T[]>();
  if (!pages.length) return byPage;
  const known = new Set(pages.map((p) => p.page));
  const firstPage = pages[0].page;
  for (const p of pages) byPage.set(p.page, []);
  for (const it of items) {
    const pg = it.pageNumber != null && known.has(it.pageNumber) ? it.pageNumber : firstPage;
    byPage.get(pg)!.push(it);
  }
  return byPage;
}

/** Pages où Flipp n'a repéré aucune offre (triées). */
export function emptyFlyerPages(byPage: Map<number, unknown[]>): number[] {
  return [...byPage.entries()]
    .filter(([, list]) => list.length === 0)
    .map(([page]) => page)
    .sort((a, b) => a - b);
}

/** « 8, 9 et 11 à 15 » : liste de pages lisible en français (plages de 3 pages ou plus). */
export function formatPageList(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    if (j - i >= 2) {
      parts.push(`${sorted[i]} à ${sorted[j]}`);
    } else {
      for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    }
    i = j + 1;
  }
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`;
}
