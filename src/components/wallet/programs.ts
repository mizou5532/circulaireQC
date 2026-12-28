/** Programmes de fidélité du Québec proposés dans le portefeuille, communs à tous les styles. */
import type { LoyaltyWalletProgramId } from "@/lib/types";

export interface ProgramPreset {
  id: LoyaltyWalletProgramId;
  label: string;
  banners: string;
  color: string;
  defaultFormat: "CODE128" | "EAN13" | "QR";
  emoji: string;
}

export const QC_PROGRAM_PRESETS: readonly ProgramPreset[] = [
  {
    id: "pc_optimum",
    label: "PC Optimum",
    banners: "Maxi · Provigo · Pharmaprix",
    color: "#181C1A",
    defaultFormat: "CODE128",
    emoji: "🛒",
  },
  {
    id: "scene_plus",
    label: "Scène+",
    banners: "IGA · Rachelle Béry · Tradition",
    color: "#0F5132",
    defaultFormat: "CODE128",
    emoji: "🧺",
  },
  {
    id: "moi",
    label: "Programme Moi",
    banners: "Metro · Super C · Jean Coutu · Adonis",
    color: "#B91C1C",
    defaultFormat: "CODE128",
    emoji: "🔥",
  },
  {
    id: "costco",
    label: "Costco",
    banners: "Entrepôt Costco Québec",
    color: "#005DAA",
    defaultFormat: "CODE128",
    emoji: "📦",
  },
  {
    id: "jean_coutu",
    label: "Jean Coutu",
    banners: "Pharmacie Jean Coutu",
    color: "#00698F",
    defaultFormat: "CODE128",
    emoji: "💊",
  },
  {
    id: "adonis",
    label: "Adonis",
    banners: "Marché Adonis",
    color: "#0F6A4A",
    defaultFormat: "CODE128",
    emoji: "🌙",
  },
  {
    id: "air_miles",
    label: "AIR MILES",
    banners: "Partenaires Québec",
    color: "#1D5D9B",
    defaultFormat: "CODE128",
    emoji: "✈️",
  },
  {
    id: "custom",
    label: "Autre carte",
    banners: "Carte magasin personnalisée",
    color: "#6B4E71",
    defaultFormat: "CODE128",
    emoji: "💳",
  },
];

export function getPresetById(id: LoyaltyWalletProgramId): ProgramPreset {
  return QC_PROGRAM_PRESETS.find((p) => p.id === id) ?? QC_PROGRAM_PRESETS[QC_PROGRAM_PRESETS.length - 1];
}

/** Couleurs données à tour de rôle aux cartes hors programme, pour les distinguer d'un coup d'œil. */
const CUSTOM_COLORS = ["#6B4E71", "#2F5D8A", "#8A4B2A", "#33684F", "#7A3350"];

export function cardColor(preset: ProgramPreset, cards: ReadonlyArray<{ programId: LoyaltyWalletProgramId }>): string {
  if (preset.id !== "custom") return preset.color;
  return CUSTOM_COLORS[cards.filter((c) => c.programId === "custom").length % CUSTOM_COLORS.length];
}
