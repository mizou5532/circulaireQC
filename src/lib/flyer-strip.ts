/**
 * Géométrie du lecteur Vitrine : toutes les pages d'une circulaire à la suite, en pourcentages.
 *
 * Les images des circulaires existent en plusieurs grosseurs (`resolutions`, de la plus légère à la
 * plus fine). Le lecteur prend la plus légère qui reste nette à la taille affichée : ouvrir une
 * circulaire de 13 pages charge ainsi quelques images par page au lieu d'une centaine.
 */
import type { FlyerItem, FlyerPage } from "./types";

const TILE = 256;
/** Les morceaux d'image se chevauchent d'un cheveu, sinon une ligne claire paraît entre eux. */
const OVERLAP = 0.9;

export interface StripFlyer {
  path: string | null;
  width: number;
  height: number;
  resolutions: number[];
}

export interface StripTile {
  key: string;
  url: string;
  /** En pourcentage de la page. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface StripBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

type PageBounds = Pick<FlyerPage, "left" | "right" | "top" | "bottom">;

const pageWidth = (p: PageBounds) => Math.max(1, p.right - p.left);
const pageHeight = (p: PageBounds) => Math.max(1, p.top - p.bottom);

/** Largeur divisée par hauteur (0,45 pour une page haute). */
export function pageAspect(page: PageBounds): number {
  return pageWidth(page) / pageHeight(page);
}

/**
 * Le niveau d'image le plus léger qui reste net pour une page affichée sur `cssWidth` pixels.
 * `density` : pixels réels par pixel affiché (2 ou 3 sur un téléphone).
 */
export function pickTileLevel(resolutions: number[], page: PageBounds, cssWidth: number, density = 1): number {
  const last = resolutions.length - 1;
  if (last <= 0) return Math.max(0, last);
  const needed = cssWidth * Math.min(3, Math.max(1, density)) * 0.95;
  for (let i = 0; i <= last; i += 1) {
    const res = resolutions[i];
    if (res > 0 && pageWidth(page) / res >= needed) return i;
  }
  return last;
}

/** Les morceaux d'image d'une page à un niveau donné (les rangées se comptent à partir du bas). */
export function pageTiles(flyer: StripFlyer, page: PageBounds, level: number): StripTile[] {
  const res = flyer.resolutions[level];
  if (!flyer.path || !res) return [];
  const fullH = flyer.height / res;
  const left = page.left / res;
  const right = page.right / res;
  const top = -page.top / res;
  const bottom = -page.bottom / res;
  const w = Math.max(1, right - left);
  const h = Math.max(1, bottom - top);
  const maxCol = Math.ceil(flyer.width / res / TILE) - 1;
  const maxRow = Math.ceil(fullH / TILE) - 1;
  const cols = [Math.max(0, Math.floor(left / TILE)), Math.min(maxCol, Math.floor((right - 0.5) / TILE))];
  const rows = [Math.max(0, Math.floor((fullH - bottom) / TILE)), Math.min(maxRow, Math.floor((fullH - top - 0.5) / TILE))];
  const base = `https://f.wishabi.net/${flyer.path.replace(/^\/+/, "").replace(/\/?$/, "/")}`;
  const tiles: StripTile[] = [];
  for (let r = rows[1]; r >= rows[0]; r -= 1) {
    for (let c = cols[0]; c <= cols[1]; c += 1) {
      tiles.push({
        key: `${level}_${c}_${r}`,
        url: `${base}${level}_${c}_${r}.jpg`,
        left: ((c * TILE - left) / w) * 100,
        top: ((fullH - (r + 1) * TILE - top) / h) * 100,
        width: ((TILE + OVERLAP) / w) * 100,
        height: ((TILE + OVERLAP) / h) * 100,
      });
    }
  }
  return tiles;
}

/** La place d'un produit sur sa page, en pourcentage. */
export function itemBox(item: Pick<FlyerItem, "left" | "right" | "top" | "bottom">, page: PageBounds): StripBox {
  const w = pageWidth(page);
  const h = pageHeight(page);
  return {
    left: ((item.left - page.left) / w) * 100,
    top: ((page.top - item.top) / h) * 100,
    width: ((item.right - item.left) / w) * 100,
    height: ((item.top - item.bottom) / h) * 100,
  };
}

/** Chaque produit va dans la page qui contient son centre (même règle que le lecteur classique). */
export function itemsByPageIndex<T extends Pick<FlyerItem, "left" | "right">>(pages: PageBounds[], items: T[]): T[][] {
  const out: T[][] = pages.map(() => []);
  for (const it of items) {
    const cx = (it.left + it.right) / 2;
    const i = pages.findIndex((p) => cx >= p.left && cx <= p.right);
    if (i >= 0) out[i].push(it);
  }
  return out;
}

export const MIN_STRIP_ZOOM = 0.5;
export const MAX_STRIP_ZOOM = 5;

export function clampStripZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.max(MIN_STRIP_ZOOM, Math.min(MAX_STRIP_ZOOM, Math.round(z * 1000) / 1000));
}

/** Le palier suivant des boutons − et + : 50, 75, 100, 125, 150, 200, 250, 300, 400, 500 %. */
export function nextStripZoom(z: number, direction: 1 | -1): number {
  const steps = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5];
  if (direction > 0) return steps.find((s) => s > z + 0.02) ?? MAX_STRIP_ZOOM;
  return [...steps].reverse().find((s) => s < z - 0.02) ?? MIN_STRIP_ZOOM;
}
