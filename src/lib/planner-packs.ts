import type { LoyaltyProgram, StapleItem } from "./types";

/** Paniers de départ et cartes de points du Planificateur (tous les styles). */

export const LOYALTY_OPTIONS: Array<{ id: LoyaltyProgram; label: string; stores: string }> = [
  { id: "pc_optimum", label: "PC Optimum", stores: "Maxi · Provigo · Pharmaprix" },
  { id: "scene_plus", label: "Scène+", stores: "IGA · Tradition · Bonichoix" },
  { id: "moi", label: "Programme Moi", stores: "Metro · Super C · Adonis · Jean Coutu" },
];

export type StarterPack = "halal" | "classic";
type StarterStaple = { query: string; label: string; halalOnly?: boolean };

const HALAL_STARTER_STAPLES: StarterStaple[] = [
  { query: "poulet halal", label: "Poulet halal (poitrines / cuisses)", halalOnly: true },
  { query: "boeuf hache halal", label: "Bœuf haché halal", halalOnly: true },
  { query: "beurre", label: "Beurre 454 g" },
  { query: "lait", label: "Lait 2 L / 4 L" },
  { query: "oeufs", label: "Œufs (12 un.)" },
  { query: "fromage cheddar", label: "Fromage cheddar / mozzarella" },
  { query: "pain", label: "Pain tranché / pita" },
  { query: "riz basmati", label: "Riz basmati" },
  { query: "fraises", label: "Fraises ou fruits frais" },
  { query: "huile d'olive", label: "Huile d'olive / cuisson" },
];

const CLASSIC_STARTER_STAPLES: StarterStaple[] = [
  { query: "poitrine de poulet", label: "Poitrine de poulet" },
  { query: "boeuf hache", label: "Bœuf haché" },
  { query: "beurre", label: "Beurre 454 g" },
  { query: "lait", label: "Lait" },
  { query: "oeufs", label: "Œufs (12 un.)" },
  { query: "fromage cheddar", label: "Fromage cheddar" },
  { query: "pain", label: "Pain" },
  { query: "cafe", label: "Café" },
  { query: "fraises", label: "Fraises" },
  { query: "papier hygienique", label: "Papier hygiénique" },
];

const PACKS: Record<StarterPack, StarterStaple[]> = { halal: HALAL_STARTER_STAPLES, classic: CLASSIC_STARTER_STAPLES };

export function buildStarterStaples(kind: StarterPack): StapleItem[] {
  const stamp = Date.now();
  return PACKS[kind].map((s, idx) => ({
    id: `st-${stamp}-${idx}`,
    query: s.query,
    label: s.label,
    halalOnly: Boolean(s.halalOnly),
    quantity: 1,
  }));
}

/** Le panier de départ reconnu dans une liste, ou `null` si elle a été personnalisée. */
export function detectStarterPack(staples: Pick<StapleItem, "query">[]): StarterPack | null {
  const wanted = staples.map((s) => s.query).sort().join("|");
  return (Object.keys(PACKS) as StarterPack[]).find((k) => PACKS[k].map((s) => s.query).sort().join("|") === wanted) ?? null;
}
