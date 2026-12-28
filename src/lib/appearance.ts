import type { WeightDisplayUnit } from "./types";

export type DesignStyleId = "vitrine" | "editorial" | "liquid_glass" | "fresh_market";

export type SurfaceThemeId = "warm" | "mist" | "crisp" | "sand" | "dark" | "oled" | "auto";

export type UiModeId = "epure" | "complet";

export type AccentPaletteId =
  | "foret"
  | "laurent"
  | "erable"
  | "bleuet"
  | "prune"
  | "sauge"
  | "charbon";

export type ContainerWidthId = "compact" | "standard" | "wide";

export type SidebarPositionId = "right" | "left" | "hidden";

export type FlyerGridStyleId = "cards" | "compact" | "list";

export type DensityId = "comfortable" | "standard" | "compact";

export type CornerStyleId = "sharp" | "rounded" | "pill";

export type FontScaleId = "sm" | "md" | "lg";

export type StartTabId = "circulaires" | "promos" | "favoris" | "comparer" | "planificateur" | "liste";

export type DefaultFlyerViewId = "visual" | "grid";

export type FullscreenBackdropId = "matched" | "black" | "white";

export type DefaultTimingFilterId = "active" | "upcoming" | "all";
export type DefaultFavOfferSortId = "unit" | "per_container" | "price" | "score" | "discount";
export type DefaultPromosSortId = "score" | "discount" | "price" | "unit";
export type DefaultCompareSortId = "price" | "unit" | "score" | "discount";
export type WeightUnitDisplayId = WeightDisplayUnit;

export interface UserAppearanceSettings {
  designStyle: DesignStyleId;
  uiMode: UiModeId;
  surface: SurfaceThemeId;
  accent: AccentPaletteId;
  containerWidth: ContainerWidthId;
  sidebarPosition: SidebarPositionId;
  flyerGridStyle: FlyerGridStyleId;
  density: DensityId;
  cornerStyle: CornerStyleId;
  fontScale: FontScaleId;
  showRecordsStrip: boolean;
  showTopDealsStrip: boolean;
  reduceMotion: boolean;
  defaultStartTab: StartTabId;
  defaultFlyerView: DefaultFlyerViewId;
  defaultQuickCircle: boolean;
  defaultShowHotspots: boolean;
  defaultFullscreenBackdrop: FullscreenBackdropId;
  /** V4.1 : Réglages avancés de confort et de tris par défaut partout dans l'application */
  autoOpenInspector: boolean;
  defaultRailCollapsed: boolean;
  defaultRightDockOpen: boolean;
  showExpiredOnFlyer: boolean;
  defaultTimingFilter: DefaultTimingFilterId;
  defaultFavOfferSort: DefaultFavOfferSortId;
  defaultPromosSort: DefaultPromosSortId;
  defaultCompareSort: DefaultCompareSortId;
  /** Unité de comparaison au poids partout dans l'appli : $/100g (défaut) ou $/lb */
  weightUnit: WeightUnitDisplayId;
  /** Version du passage de style déjà faite sur ce profil (voir migrateAppearance). */
  designRev: number;
}

/** 1 = refonte Vitrine (déc. 2026). À augmenter seulement si un nouveau style doit s'imposer une fois. */
export const DESIGN_REV = 1;

export const APPEARANCE_STORAGE_KEY = "circulaireqc_appearance_v1";

export const DEFAULT_APPEARANCE: UserAppearanceSettings = {
  designStyle: "vitrine",
  uiMode: "epure",
  surface: "warm",
  accent: "foret",
  containerWidth: "standard",
  sidebarPosition: "right",
  flyerGridStyle: "cards",
  density: "standard",
  cornerStyle: "rounded",
  fontScale: "md",
  showRecordsStrip: true,
  showTopDealsStrip: true,
  reduceMotion: false,
  defaultStartTab: "circulaires",
  defaultFlyerView: "visual",
  defaultQuickCircle: false,
  defaultShowHotspots: true,
  defaultFullscreenBackdrop: "matched",
  autoOpenInspector: true,
  defaultRailCollapsed: false,
  defaultRightDockOpen: true,
  showExpiredOnFlyer: true,
  defaultTimingFilter: "active",
  defaultFavOfferSort: "unit",
  defaultPromosSort: "score",
  defaultCompareSort: "price",
  weightUnit: "100g",
  designRev: DESIGN_REV,
};

export interface DesignStyleOption {
  id: DesignStyleId;
  label: string;
  badge: string;
  tagline: string;
  desc: string;
  previewBg: string;
  previewSurface: string;
  previewPrimary: string;
  previewSecondary: string;
}

export const DESIGN_STYLE_OPTIONS: DesignStyleOption[] = [
  {
    id: "vitrine",
    label: "Vitrine",
    badge: "Nouveau",
    tagline: "Grand, blanc et arrondi",
    desc: "Chaque produit sur sa scène de couleur, de gros titres, un menu simple à gauche et une barre flottante au téléphone.",
    previewBg: "#FFFFFF",
    previewSurface: "#F0F0F3",
    previewPrimary: "#0066D6",
    previewSecondary: "#BD3B27",
  },
  {
    id: "editorial",
    label: "Éditorial QC",
    badge: "Classique",
    tagline: "Papier chaud & vert forêt",
    desc: "Le visuel d'origine : barre supérieure classique, tons chauds apaisants et cartes sobres.",
    previewBg: "#F7F5F0",
    previewSurface: "#FFFFFF",
    previewPrimary: "#114B3C",
    previewSecondary: "#D94E28",
  },
  {
    id: "liquid_glass",
    label: "Verre Liquide",
    badge: "Style Apple",
    tagline: "Menu givré & bleu d'action",
    desc: "Barre latérale gauche translucide sur ordinateur, barre flottante en pilule sur téléphone et cartes solides ultra-nettes.",
    previewBg: "linear-gradient(135deg, #E6F0FD 0%, #F5F5F7 55%, #EDF2F8 100%)",
    previewSurface: "rgba(255, 255, 255, 0.85)",
    previewPrimary: "#0066CC",
    previewSecondary: "#157347",
  },
  {
    id: "fresh_market",
    label: "Marché Frais",
    badge: "Style marché",
    tagline: "Recherche en pilule & rayons",
    desc: "Accueil lumineux avec grande recherche en pilule, ruban de rayons visuels, vert basilic frais et cartes généreusement arrondies.",
    previewBg: "#FFFFFF",
    previewSurface: "#F2F6F2",
    previewPrimary: "#147546",
    previewSecondary: "#C74332",
  },
];

export interface SurfaceOption {
  id: SurfaceThemeId;
  label: string;
  desc: string;
  previewBg: string;
  previewCard: string;
  previewBorder: string;
  previewInk: string;
  isDark?: boolean;
}

export const SURFACE_OPTIONS: SurfaceOption[] = [
  {
    id: "warm",
    label: "Papier chaud",
    desc: "Éditorial apaisant (défaut)",
    previewBg: "#F8F7F3",
    previewCard: "#FFFFFF",
    previewBorder: "#EAE5DA",
    previewInk: "#181C1A",
  },
  {
    id: "mist",
    label: "Brume nordique",
    desc: "Sauge pâle ultra-calme",
    previewBg: "#F3F6F5",
    previewCard: "#FFFFFF",
    previewBorder: "#DCE6E2",
    previewInk: "#14221E",
  },
  {
    id: "crisp",
    label: "Blanc pur",
    desc: "Ultra-lumineux et neutre",
    previewBg: "#F4F6F8",
    previewCard: "#FFFFFF",
    previewBorder: "#DCE2E8",
    previewInk: "#0F172A",
  },
  {
    id: "sand",
    label: "Parchemin",
    desc: "Doux pour les yeux",
    previewBg: "#EFE9DC",
    previewCard: "#FAF7F0",
    previewBorder: "#DCD2BE",
    previewInk: "#231F18",
  },
  {
    id: "dark",
    label: "Mode Nuit",
    desc: "Ardoise sombre reposante",
    previewBg: "#111615",
    previewCard: "#1A2220",
    previewBorder: "#2B3734",
    previewInk: "#F1F5F3",
    isDark: true,
  },
  {
    id: "oled",
    label: "Noir OLED",
    desc: "Noir pur, idéal sur mobile",
    previewBg: "#050706",
    previewCard: "#111614",
    previewBorder: "#232D2A",
    previewInk: "#F4F7F6",
    isDark: true,
  },
  {
    id: "auto",
    label: "Auto (Système)",
    desc: "Suit l'appareil jour/nuit",
    previewBg: "linear-gradient(135deg, #F8F7F3 50%, #111615 50%)",
    previewCard: "#FFFFFF",
    previewBorder: "#B7B3A8",
    previewInk: "#181C1A",
  },
];

/** Fonds montrés dans les Réglages : mêmes choix pour tous les styles, avec les vraies teintes de chacun. */
const SURFACE_OVERRIDES: Partial<
  Record<DesignStyleId, Partial<Record<SurfaceThemeId, Partial<SurfaceOption>>>>
> = {
  vitrine: {
    warm: {
      label: "Blanc pur",
      desc: "Le fond de Vitrine (défaut)",
      previewBg: "#FFFFFF",
      previewCard: "#FFFFFF",
      previewBorder: "#E4E4E9",
      previewInk: "#1D1D1F",
    },
    mist: {
      label: "Brume",
      desc: "Vert très pâle",
      previewBg: "#EEF5F1",
      previewCard: "#FFFFFF",
      previewBorder: "#D9E5DF",
      previewInk: "#17211C",
    },
    crisp: {
      label: "Gris perle",
      desc: "Cartes blanches sur gris doux",
      previewBg: "#F5F5F7",
      previewCard: "#FFFFFF",
      previewBorder: "#DDDDE3",
      previewInk: "#1D1D1F",
    },
    sand: {
      label: "Sable",
      desc: "Doux pour les yeux",
      previewBg: "#F5EFE3",
      previewCard: "#FDFAF4",
      previewBorder: "#E0D5BF",
      previewInk: "#221E17",
    },
    dark: {
      label: "Nuit",
      desc: "Gris très foncé",
      previewBg: "#0E0E10",
      previewCard: "#1B1B1E",
      previewBorder: "#2F2F34",
      previewInk: "#F5F5F7",
    },
    oled: {
      label: "Noir pur",
      desc: "Idéal sur téléphone",
      previewBg: "#000000",
      previewCard: "#161618",
      previewBorder: "#2A2A2E",
      previewInk: "#F5F5F7",
    },
    auto: {
      label: "Automatique",
      desc: "Suit ton appareil, jour et nuit",
      previewBg: "linear-gradient(135deg, #FFFFFF 50%, #0E0E10 50%)",
      previewBorder: "#D2D2D8",
      previewInk: "#8A8A90",
    },
  },
  liquid_glass: {
    warm: {
      label: "Clair Apple",
      desc: "Fond perle translucide (défaut)",
      previewBg: "linear-gradient(135deg, #EEF3FA 0%, #F5F2FB 100%)",
      previewCard: "#FFFFFF",
      previewBorder: "#D2D9E5",
    },
  },
  fresh_market: {
    warm: {
      label: "Blanc marché",
      desc: "Fond blanc lumineux (défaut)",
      previewBg: "#FFFFFF",
      previewCard: "#F4F8F4",
      previewBorder: "#DFE7E1",
    },
  },
};

export function getSurfaceOptionsForDesign(design: DesignStyleId): SurfaceOption[] {
  const overrides = SURFACE_OVERRIDES[design];
  if (!overrides) return SURFACE_OPTIONS;
  return SURFACE_OPTIONS.map((opt) => ({ ...opt, ...overrides[opt.id] }));
}

export interface AccentOption {
  id: AccentPaletteId;
  label: string;
  tagline: string;
  primary: string;
  primaryDarkMode: string;
  accent: string;
  soft: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  {
    id: "foret",
    label: "Forêt & Érable",
    tagline: "Identité CirculaireQC",
    primary: "#114B3C",
    primaryDarkMode: "#34B88B",
    accent: "#D94E28",
    soft: "#E6F2EE",
  },
  {
    id: "laurent",
    label: "Saint-Laurent",
    tagline: "Bleu Québec & framboise",
    primary: "#1D4ED8",
    primaryDarkMode: "#60A5FA",
    accent: "#E11D48",
    soft: "#E8F0FE",
  },
  {
    id: "erable",
    label: "Érable d'automne",
    tagline: "Terracotta & ambre doré",
    primary: "#B93815",
    primaryDarkMode: "#FB923C",
    accent: "#D97706",
    soft: "#FCECE7",
  },
  {
    id: "bleuet",
    label: "Bleuet Boréal",
    tagline: "Indigo & sarcelle nordique",
    primary: "#4338CA",
    primaryDarkMode: "#818CF8",
    accent: "#0D9488",
    soft: "#EEF2FF",
  },
  {
    id: "prune",
    label: "Prune & Miel",
    tagline: "Bourgogne riche & miel",
    primary: "#7E225B",
    primaryDarkMode: "#F472B6",
    accent: "#CA8A04",
    soft: "#FAEAF4",
  },
  {
    id: "sauge",
    label: "Sauge & Olive",
    tagline: "Botanique & terre cuite",
    primary: "#3F6212",
    primaryDarkMode: "#A3E635",
    accent: "#C2410C",
    soft: "#ECF5DF",
  },
  {
    id: "charbon",
    label: "Charbon Chic",
    tagline: "Minimaliste & émeraude",
    primary: "#1F2937",
    primaryDarkMode: "#94A3B8",
    accent: "#059669",
    soft: "#ECEFF3",
  },
];

/** Couleurs d'accent montrées dans les Réglages, avec les vraies teintes du style actif. */
const ACCENT_OVERRIDES: Partial<
  Record<DesignStyleId, Partial<Record<AccentPaletteId, Partial<AccentOption>>>>
> = {
  vitrine: {
    foret: {
      label: "Bleu",
      tagline: "La couleur de Vitrine",
      primary: "#0066D6",
      primaryDarkMode: "#5AA9FF",
      accent: "#BD3B27",
      soft: "#E8F2FE",
    },
    laurent: {
      label: "Bleu roi",
      tagline: "Plus profond",
      primary: "#1D4ED8",
      primaryDarkMode: "#8CAEFF",
      accent: "#BD3B27",
      soft: "#E9EEFD",
    },
    erable: {
      label: "Corail",
      tagline: "Chaud et vif",
      primary: "#BD3B27",
      primaryDarkMode: "#FF9A87",
      accent: "#8A5A00",
      soft: "#FCEDEA",
    },
    bleuet: {
      label: "Indigo",
      tagline: "Entre bleu et violet",
      primary: "#4338CA",
      primaryDarkMode: "#B0ADFF",
      accent: "#BD3B27",
      soft: "#EEEDFD",
    },
    prune: {
      label: "Prune",
      tagline: "Violet doux",
      primary: "#7A3E9D",
      primaryDarkMode: "#D6A5F2",
      accent: "#BD3B27",
      soft: "#F5ECFA",
    },
    sauge: {
      label: "Vert",
      tagline: "Frais comme le marché",
      primary: "#0B7A4B",
      primaryDarkMode: "#4FD093",
      accent: "#BD3B27",
      soft: "#E5F5ED",
    },
    charbon: {
      label: "Encre",
      tagline: "Noir et blanc",
      primary: "#1D1D1F",
      primaryDarkMode: "#F5F5F7",
      accent: "#BD3B27",
      soft: "#EDEDF0",
    },
  },
  liquid_glass: {
    foret: {
      label: "Couleur du design (Bleu Apple)",
      tagline: "Palette d'origine Verre Liquide",
      primary: "#0066CC",
      accent: "#BF3626",
      soft: "#E8F3FF",
    },
  },
  fresh_market: {
    foret: {
      label: "Couleur du design (Basilic & corail)",
      tagline: "Palette d'origine Marché Frais",
      primary: "#147546",
      accent: "#BD3827",
      soft: "#E6F7EE",
    },
  },
};

export function getAccentOptionsForDesign(design: DesignStyleId): AccentOption[] {
  const overrides = ACCENT_OVERRIDES[design];
  if (!overrides) return ACCENT_OPTIONS;
  return ACCENT_OPTIONS.map((opt) => ({ ...opt, ...overrides[opt.id] }));
}

const VALID_DESIGN_STYLES = new Set<DesignStyleId>([
  "vitrine",
  "editorial",
  "liquid_glass",
  "fresh_market",
]);
const VALID_UI_MODES = new Set<UiModeId>(["epure", "complet"]);
const VALID_SURFACES = new Set<SurfaceThemeId>([
  "warm",
  "mist",
  "crisp",
  "sand",
  "dark",
  "oled",
  "auto",
]);
const VALID_ACCENTS = new Set<AccentPaletteId>([
  "foret",
  "laurent",
  "erable",
  "bleuet",
  "prune",
  "sauge",
  "charbon",
]);
const VALID_WIDTHS = new Set<ContainerWidthId>(["compact", "standard", "wide"]);
const VALID_SIDEBARS = new Set<SidebarPositionId>(["right", "left", "hidden"]);
const VALID_GRID_STYLES = new Set<FlyerGridStyleId>(["cards", "compact", "list"]);
const VALID_DENSITIES = new Set<DensityId>(["comfortable", "standard", "compact"]);
const VALID_CORNERS = new Set<CornerStyleId>(["sharp", "rounded", "pill"]);
const VALID_FONT_SCALES = new Set<FontScaleId>(["sm", "md", "lg"]);
const VALID_START_TABS = new Set<StartTabId>([
  "circulaires",
  "promos",
  "favoris",
  "comparer",
  "planificateur",
  "liste",
]);
const VALID_FLYER_VIEWS = new Set<DefaultFlyerViewId>(["visual", "grid"]);
const VALID_BACKDROPS = new Set<FullscreenBackdropId>(["matched", "black", "white"]);
const VALID_TIMING_FILTERS = new Set<DefaultTimingFilterId>(["active", "upcoming", "all"]);
const VALID_FAV_SORTS = new Set<DefaultFavOfferSortId>([
  "unit",
  "per_container",
  "price",
  "score",
  "discount",
]);
const VALID_PROMOS_SORTS = new Set<DefaultPromosSortId>(["score", "discount", "price", "unit"]);
const VALID_COMPARE_SORTS = new Set<DefaultCompareSortId>(["price", "unit", "score", "discount"]);
const VALID_WEIGHT_UNITS = new Set<WeightUnitDisplayId>(["100g", "lb"]);

export function normalizeAppearance(
  raw?: Partial<UserAppearanceSettings> | null
): UserAppearanceSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_APPEARANCE };

  return {
    designStyle:
      raw.designStyle && VALID_DESIGN_STYLES.has(raw.designStyle)
        ? raw.designStyle
        : DEFAULT_APPEARANCE.designStyle,
    uiMode:
      raw.uiMode && VALID_UI_MODES.has(raw.uiMode) ? raw.uiMode : DEFAULT_APPEARANCE.uiMode,
    surface:
      raw.surface && VALID_SURFACES.has(raw.surface) ? raw.surface : DEFAULT_APPEARANCE.surface,
    accent: raw.accent && VALID_ACCENTS.has(raw.accent) ? raw.accent : DEFAULT_APPEARANCE.accent,
    containerWidth:
      raw.containerWidth && VALID_WIDTHS.has(raw.containerWidth)
        ? raw.containerWidth
        : DEFAULT_APPEARANCE.containerWidth,
    sidebarPosition:
      raw.sidebarPosition && VALID_SIDEBARS.has(raw.sidebarPosition)
        ? raw.sidebarPosition
        : DEFAULT_APPEARANCE.sidebarPosition,
    flyerGridStyle:
      raw.flyerGridStyle && VALID_GRID_STYLES.has(raw.flyerGridStyle)
        ? raw.flyerGridStyle
        : DEFAULT_APPEARANCE.flyerGridStyle,
    density:
      raw.density && VALID_DENSITIES.has(raw.density) ? raw.density : DEFAULT_APPEARANCE.density,
    cornerStyle:
      raw.cornerStyle && VALID_CORNERS.has(raw.cornerStyle)
        ? raw.cornerStyle
        : DEFAULT_APPEARANCE.cornerStyle,
    fontScale:
      raw.fontScale && VALID_FONT_SCALES.has(raw.fontScale)
        ? raw.fontScale
        : DEFAULT_APPEARANCE.fontScale,
    showRecordsStrip:
      typeof raw.showRecordsStrip === "boolean"
        ? raw.showRecordsStrip
        : DEFAULT_APPEARANCE.showRecordsStrip,
    showTopDealsStrip:
      typeof raw.showTopDealsStrip === "boolean"
        ? raw.showTopDealsStrip
        : DEFAULT_APPEARANCE.showTopDealsStrip,
    reduceMotion:
      typeof raw.reduceMotion === "boolean" ? raw.reduceMotion : DEFAULT_APPEARANCE.reduceMotion,
    defaultStartTab:
      raw.defaultStartTab && VALID_START_TABS.has(raw.defaultStartTab)
        ? raw.defaultStartTab
        : DEFAULT_APPEARANCE.defaultStartTab,
    defaultFlyerView:
      raw.defaultFlyerView && VALID_FLYER_VIEWS.has(raw.defaultFlyerView)
        ? raw.defaultFlyerView
        : DEFAULT_APPEARANCE.defaultFlyerView,
    defaultQuickCircle:
      typeof raw.defaultQuickCircle === "boolean"
        ? raw.defaultQuickCircle
        : DEFAULT_APPEARANCE.defaultQuickCircle,
    defaultShowHotspots:
      typeof raw.defaultShowHotspots === "boolean"
        ? raw.defaultShowHotspots
        : DEFAULT_APPEARANCE.defaultShowHotspots,
    defaultFullscreenBackdrop:
      raw.defaultFullscreenBackdrop && VALID_BACKDROPS.has(raw.defaultFullscreenBackdrop)
        ? raw.defaultFullscreenBackdrop
        : DEFAULT_APPEARANCE.defaultFullscreenBackdrop,
    autoOpenInspector:
      typeof raw.autoOpenInspector === "boolean"
        ? raw.autoOpenInspector
        : DEFAULT_APPEARANCE.autoOpenInspector,
    defaultRailCollapsed:
      typeof raw.defaultRailCollapsed === "boolean"
        ? raw.defaultRailCollapsed
        : DEFAULT_APPEARANCE.defaultRailCollapsed,
    defaultRightDockOpen:
      typeof raw.defaultRightDockOpen === "boolean"
        ? raw.defaultRightDockOpen
        : DEFAULT_APPEARANCE.defaultRightDockOpen,
    showExpiredOnFlyer:
      typeof raw.showExpiredOnFlyer === "boolean"
        ? raw.showExpiredOnFlyer
        : DEFAULT_APPEARANCE.showExpiredOnFlyer,
    defaultTimingFilter:
      raw.defaultTimingFilter && VALID_TIMING_FILTERS.has(raw.defaultTimingFilter)
        ? raw.defaultTimingFilter
        : DEFAULT_APPEARANCE.defaultTimingFilter,
    defaultFavOfferSort:
      raw.defaultFavOfferSort && VALID_FAV_SORTS.has(raw.defaultFavOfferSort)
        ? raw.defaultFavOfferSort
        : DEFAULT_APPEARANCE.defaultFavOfferSort,
    defaultPromosSort:
      raw.defaultPromosSort && VALID_PROMOS_SORTS.has(raw.defaultPromosSort)
        ? raw.defaultPromosSort
        : DEFAULT_APPEARANCE.defaultPromosSort,
    defaultCompareSort:
      raw.defaultCompareSort && VALID_COMPARE_SORTS.has(raw.defaultCompareSort)
        ? raw.defaultCompareSort
        : DEFAULT_APPEARANCE.defaultCompareSort,
    weightUnit:
      raw.weightUnit && VALID_WEIGHT_UNITS.has(raw.weightUnit)
        ? raw.weightUnit
        : DEFAULT_APPEARANCE.weightUnit,
    designRev: DESIGN_REV,
  };
}

/**
 * Relecture d'un profil enregistré. La refonte Vitrine (déc. 2026) devient le style de tout le
 * monde une seule fois : un profil d'avant (sans `designRev`) passe à Vitrine en gardant ses autres
 * réglages, puis le style choisi ensuite dans les Réglages est respecté.
 * Le script de départ de layout.tsx applique la même règle avant l'affichage.
 */
export function migrateAppearance(
  raw?: Partial<UserAppearanceSettings> | null
): UserAppearanceSettings {
  const appearance = normalizeAppearance(raw);
  if (raw && typeof raw === "object" && (raw.designRev ?? 0) >= DESIGN_REV) return appearance;
  return { ...appearance, designStyle: DEFAULT_APPEARANCE.designStyle };
}

export function resolveEffectiveSurface(
  surface: SurfaceThemeId,
  systemPrefersDark: boolean
): Exclude<SurfaceThemeId, "auto"> {
  if (surface === "auto") {
    return systemPrefersDark ? "dark" : "warm";
  }
  return surface;
}

export function isDarkSurface(effectiveSurface: Exclude<SurfaceThemeId, "auto">): boolean {
  return effectiveSurface === "dark" || effectiveSurface === "oled";
}

const VITRINE_PAPER: Record<Exclude<SurfaceThemeId, "auto">, string> = {
  warm: "#FFFFFF",
  mist: "#EEF5F1",
  crisp: "#F5F5F7",
  sand: "#F5EFE3",
  dark: "#0E0E10",
  oled: "#000000",
};

export function getThemeColorForAppearance(
  appearance: UserAppearanceSettings,
  systemPrefersDark = false
): string {
  const effective = resolveEffectiveSurface(appearance.surface, systemPrefersDark);
  if (appearance.designStyle === "vitrine") {
    // Vitrine : la barre du téléphone se fond dans la page.
    return VITRINE_PAPER[effective];
  }
  if (effective === "oled") return "#050706";
  if (effective === "dark") {
    if (appearance.designStyle === "liquid_glass") return "#0E0F12";
    if (appearance.designStyle === "fresh_market") return "#0F1512";
    return "#111615";
  }
  if (appearance.accent === "foret") {
    if (appearance.designStyle === "liquid_glass") return "#0066CC";
    if (appearance.designStyle === "fresh_market") return "#147546";
  }
  const accent = ACCENT_OPTIONS.find((a) => a.id === appearance.accent);
  return accent?.primary ?? "#114B3C";
}

export function getContainerMaxWidthClass(width: ContainerWidthId): string {
  if (width === "compact") return "max-w-[1240px]";
  if (width === "wide") return "max-w-none";
  return "max-w-[1600px]";
}

export function applyAppearanceToDocument(
  appearance: UserAppearanceSettings,
  systemPrefersDark = false
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const effectiveSurface = resolveEffectiveSurface(appearance.surface, systemPrefersDark);
  const dark = isDarkSurface(effectiveSurface);

  root.dataset.design = appearance.designStyle;
  root.dataset.surface = effectiveSurface;
  root.dataset.colorMode = dark ? "dark" : "light";
  root.dataset.accent = appearance.accent;
  root.dataset.density = appearance.density;
  root.dataset.radius = appearance.cornerStyle;
  root.dataset.fontScale = appearance.fontScale;
  root.dataset.reduceMotion = appearance.reduceMotion ? "true" : "false";

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", getThemeColorForAppearance(appearance, systemPrefersDark));
  }
}
