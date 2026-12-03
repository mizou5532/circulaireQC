import { normalizeSearchText } from "./pricing";

export interface BuiltInStaplePhoto {
  id: string;
  label: string;
  category: string;
  keywords: RegExp;
  dataUrl: string;
}

function makeStudioSvgDataUrl(opts: {
  bgTop: string;
  bgBottom: string;
  accent: string;
  badge: string;
  iconSvg: string;
}): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${opts.bgTop}"/>
      <stop offset="100%" stop-color="${opts.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect width="160" height="160" rx="26" fill="url(#g)"/>
  <ellipse cx="80" cy="130" rx="44" ry="9" fill="#000000" opacity="0.09"/>
  ${opts.iconSvg}
  <rect x="24" y="126" width="112" height="22" rx="11" fill="#FFFFFF" opacity="0.94"/>
  <text x="80" y="141" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="11.5" font-weight="800" fill="${opts.accent}">${opts.badge}</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const BUILTIN_STAPLE_PHOTOS: BuiltInStaplePhoto[] = [
  {
    id: "lait_2",
    label: "Lait frais (2 % / 3,25 %)",
    category: "Laitiers",
    keywords: /\b(lait|milk|purfiltre|natrel|quebon|sealtest|beatrice|nutrilait)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#EFF6FF",
      bgBottom: "#DBEAFE",
      accent: "#1D4ED8",
      badge: "LAIT FRAIS",
      iconSvg: `<path d="M56 36 L80 22 L104 36 L104 116 rx=6 L56 116 Z" fill="#FFFFFF" stroke="#2563EB" stroke-width="3.5" stroke-linejoin="round"/>
      <polygon points="56,36 80,22 104,36 96,46 64,46" fill="#3B82F6"/>
      <rect x="61" y="58" width="38" height="36" rx="6" fill="#2563EB"/>
      <text x="80" y="81" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" font-weight="900" fill="#FFFFFF">2 %</text>`,
    }),
  },
  {
    id: "lait_sans_lactose",
    label: "Lait sans lactose",
    category: "Laitiers",
    keywords: /\bsans lactose|lactose free\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#F5F3FF",
      bgBottom: "#EDE9FE",
      accent: "#6D28D9",
      badge: "SANS LACTOSE",
      iconSvg: `<path d="M56 36 L80 22 L104 36 L104 116 L56 116 Z" fill="#FFFFFF" stroke="#7C3AED" stroke-width="3.5" stroke-linejoin="round"/>
      <polygon points="56,36 80,22 104,36 96,46 64,46" fill="#8B5CF6"/>
      <rect x="61" y="58" width="38" height="36" rx="6" fill="#7C3AED"/>
      <text x="80" y="80" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="900" fill="#FFFFFF">0% LAC</text>`,
    }),
  },
  {
    id: "beurre_454g",
    label: "Beurre 454 g",
    category: "Laitiers",
    keywords: /\b(beurre|butter|lactantia|gay lea)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FEFCE8",
      bgBottom: "#FEF08A",
      accent: "#A16207",
      badge: "BEURRE 454 g",
      iconSvg: `<rect x="34" y="54" width="92" height="52" rx="10" fill="#FDE047" stroke="#CA8A04" stroke-width="3.5"/>
      <rect x="34" y="66" width="92" height="24" fill="#DC2626"/>
      <text x="80" y="82" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="900" fill="#FFFFFF">454 g</text>`,
    }),
  },
  {
    id: "oeufs_12",
    label: "Œufs (12 unités)",
    category: "Laitiers",
    keywords: /\b(oeufs?|eggs?)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFFBEB",
      bgBottom: "#FDE68A",
      accent: "#92400E",
      badge: "12 ŒUFS",
      iconSvg: `<rect x="32" y="68" width="96" height="38" rx="10" fill="#D6C7B2" stroke="#8B7355" stroke-width="3"/>
      <ellipse cx="52" cy="64" rx="11" ry="15" fill="#FFFDF7" stroke="#D97706" stroke-width="2.5"/>
      <ellipse cx="80" cy="62" rx="12" ry="16" fill="#FDE68A" stroke="#B45309" stroke-width="2.5"/>
      <ellipse cx="108" cy="64" rx="11" ry="15" fill="#FFFDF7" stroke="#D97706" stroke-width="2.5"/>`,
    }),
  },
  {
    id: "fromage_bloc",
    label: "Fromage cheddar / bloc",
    category: "Laitiers",
    keywords: /\b(fromage|cheddar|mozzarella|saputo|cracker barrel|p'tit quebec)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFF7ED",
      bgBottom: "#FED7AA",
      accent: "#C2410C",
      badge: "FROMAGE",
      iconSvg: `<polygon points="36,96 86,44 126,64 126,98 36,98" fill="#FB923C" stroke="#C2410C" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="68" cy="82" r="5" fill="#FFEDD5"/>
      <circle cx="94" cy="76" r="6.5" fill="#FFEDD5"/>
      <circle cx="110" cy="88" r="4" fill="#FFEDD5"/>`,
    }),
  },
  {
    id: "yogourt",
    label: "Yogourt grec / nature",
    category: "Laitiers",
    keywords: /\b(yogourt|yaourt|yogurt|oikos|activia|liberte|iogo)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#F0F9FF",
      bgBottom: "#BAE6FD",
      accent: "#0369A1",
      badge: "YOGOURT",
      iconSvg: `<path d="M48 48 L112 48 L104 110 L56 110 Z" fill="#FFFFFF" stroke="#0284C7" stroke-width="3.5" stroke-linejoin="round"/>
      <rect x="42" y="40" width="76" height="10" rx="5" fill="#0284C7"/>
      <rect x="56" y="66" width="48" height="22" rx="5" fill="#E0F2FE"/>`,
    }),
  },
  {
    id: "poulet_frais",
    label: "Poitrines / Poulet frais",
    category: "Protéines",
    keywords: /\b(poitrine|poulet frais|cuisse|pilon|volaille)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FEF2F2",
      bgBottom: "#FECACA",
      accent: "#B91C1C",
      badge: "POULET",
      iconSvg: `<rect x="34" y="50" width="92" height="60" rx="14" fill="#FFFFFF" stroke="#EF4444" stroke-width="3"/>
      <path d="M52 84 C52 62, 82 58, 98 72 C110 82, 104 98, 82 98 C64 98, 52 94, 52 84 Z" fill="#FCA5A5" stroke="#DC2626" stroke-width="2.5"/>`,
    }),
  },
  {
    id: "poulet_pane",
    label: "Pépites / Lanières de poulet",
    category: "Protéines",
    keywords: /\b(pepite|pepites|languette|languettes|laniere|lanieres|croquette|popcorn de poulet|flamingo|st-hubert|la cage)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFF7ED",
      bgBottom: "#FDBA74",
      accent: "#9A3412",
      badge: "POULET CROUSTILLANT",
      iconSvg: `<rect x="42" y="34" width="76" height="80" rx="10" fill="#DC2626" stroke="#991B1B" stroke-width="3"/>
      <circle cx="66" cy="82" r="13" fill="#F59E0B" stroke="#FEF3C7" stroke-width="2"/>
      <circle cx="88" cy="78" r="14" fill="#D97706" stroke="#FEF3C7" stroke-width="2"/>
      <circle cx="78" cy="94" r="12" fill="#FBBF24" stroke="#FEF3C7" stroke-width="2"/>`,
    }),
  },
  {
    id: "boeuf_viande",
    label: "Bœuf / Steak / Rôti",
    category: "Protéines",
    keywords: /\b(boeuf|steak|bifteck|roti|porc|filet|cotelette|viande)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FEF2F2",
      bgBottom: "#FCA5A5",
      accent: "#991B1B",
      badge: "VIANDE & BŒUF",
      iconSvg: `<path d="M40 78 C40 52, 78 44, 108 58 C124 66, 122 96, 96 104 C66 112, 40 98, 40 78 Z" fill="#DC2626" stroke="#7F1D1D" stroke-width="3.5"/>
      <path d="M58 72 C72 68, 88 76, 98 86" stroke="#FECACA" stroke-width="4" stroke-linecap="round" fill="none"/>`,
    }),
  },
  {
    id: "bacon",
    label: "Bacon fumé",
    category: "Protéines",
    keywords: /\bbacon\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFF1F2",
      bgBottom: "#FECDD3",
      accent: "#9F1239",
      badge: "BACON",
      iconSvg: `<path d="M38 62 Q60 52 80 62 T122 62" stroke="#BE123C" stroke-width="10" stroke-linecap="round" fill="none"/>
      <path d="M38 82 Q60 72 80 82 T122 82" stroke="#FB7185" stroke-width="9" stroke-linecap="round" fill="none"/>
      <path d="M38 100 Q60 90 80 100 T122 100" stroke="#BE123C" stroke-width="10" stroke-linecap="round" fill="none"/>`,
    }),
  },
  {
    id: "saumon_poisson",
    label: "Saumon & Fruits de mer",
    category: "Protéines",
    keywords: /\b(saumon|poisson|crevette|crevettes|truite|tilapia|morue|thon)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#ECFEFF",
      bgBottom: "#A5F3FC",
      accent: "#0E7490",
      badge: "POISSON & MER",
      iconSvg: `<path d="M36 78 C54 54, 92 54, 114 78 C92 102, 54 102, 36 78 Z" fill="#FB7185" stroke="#E11D48" stroke-width="3"/>
      <polygon points="112,78 128,62 128,94" fill="#FB7185" stroke="#E11D48" stroke-width="3" stroke-linejoin="round"/>`,
    }),
  },
  {
    id: "red_bull",
    label: "Red Bull (Canette / Pack)",
    category: "Boissons",
    keywords: /\bred\s*bull\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#EFF6FF",
      bgBottom: "#BFDBFE",
      accent: "#1E3A8A",
      badge: "RED BULL",
      iconSvg: `<rect x="58" y="28" width="44" height="88" rx="8" fill="#E5E7EB" stroke="#1E40AF" stroke-width="3"/>
      <path d="M58 36 L80 36 L80 72 L58 72 Z" fill="#1D4ED8"/>
      <path d="M80 72 L102 72 L102 108 L80 108 Z" fill="#1D4ED8"/>
      <circle cx="80" cy="72" r="9" fill="#FACC15"/>
      <path d="M68 72 L92 72" stroke="#DC2626" stroke-width="4" stroke-linecap="round"/>`,
    }),
  },
  {
    id: "monster_energy",
    label: "Monster / Boisson énergisante",
    category: "Boissons",
    keywords: /\b(monster|guru|celsius|rockstar|energisante)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#ECFDF5",
      bgBottom: "#A7F3D0",
      accent: "#065F46",
      badge: "ÉNERGISANT",
      iconSvg: `<rect x="56" y="28" width="48" height="88" rx="9" fill="#18181B" stroke="#10B981" stroke-width="3"/>
      <path d="M68 48 L72 94 M80 44 L80 96 M92 48 L88 94" stroke="#22C55E" stroke-width="4.5" stroke-linecap="round"/>`,
    }),
  },
  {
    id: "pepsi_cola",
    label: "Boisson gazeuse (Pepsi / Cola / Caisse)",
    category: "Boissons",
    keywords: /\b(pepsi|coca|cola|7up|sprite|canada dry|boissons? gazeuses?|soda)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#EFF6FF",
      bgBottom: "#93C5FD",
      accent: "#1E40AF",
      badge: "BOISSON GAZEUSE",
      iconSvg: `<rect x="34" y="50" width="66" height="58" rx="8" fill="#1D4ED8" stroke="#1E3A8A" stroke-width="3"/>
      <text x="67" y="84" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="900" fill="#FFFFFF">24x</text>
      <rect x="94" y="42" width="32" height="68" rx="6" fill="#2563EB" stroke="#FFFFFF" stroke-width="2.5"/>
      <circle cx="110" cy="76" r="9" fill="#EF4444"/>`,
    }),
  },
  {
    id: "cafe",
    label: "Café (Moulu / Grains / Capsules)",
    category: "Boissons",
    keywords: /\b(cafe|coffee|lavazza|van houtte|nescafe|tim hortons|starbucks|k-cup)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FEF3C7",
      bgBottom: "#FDE68A",
      accent: "#78350F",
      badge: "CAFÉ",
      iconSvg: `<rect x="48" y="34" width="64" height="80" rx="10" fill="#78350F" stroke="#451A03" stroke-width="3"/>
      <ellipse cx="80" cy="74" rx="14" ry="18" fill="#D97706"/>
      <path d="M80 58 C75 68, 85 80, 80 90" stroke="#451A03" stroke-width="3" fill="none"/>`,
    }),
  },
  {
    id: "jus_orange",
    label: "Jus d'orange & Boissons",
    category: "Boissons",
    keywords: /\b(jus|tropicana|oasis|simply|limonade)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFFBEB",
      bgBottom: "#FDE68A",
      accent: "#B45309",
      badge: "JUS FRAIS",
      iconSvg: `<path d="M56 36 L80 24 L104 36 L104 114 L56 114 Z" fill="#F97316" stroke="#C2410C" stroke-width="3"/>
      <circle cx="80" cy="78" r="15" fill="#FDE047" stroke="#FFFFFF" stroke-width="2.5"/>`,
    }),
  },
  {
    id: "pain_boulangerie",
    label: "Pain tranché & Bagels",
    category: "Garde-manger",
    keywords: /\b(pain|bagel|gadoua|pom|bon matin|st-methode|croissant|tortilla)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FEF3C7",
      bgBottom: "#FCD34D",
      accent: "#92400E",
      badge: "BOULANGERIE",
      iconSvg: `<path d="M44 66 C38 46, 122 46, 116 66 L112 108 L48 108 Z" fill="#F59E0B" stroke="#92400E" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M54 68 L106 68 L103 102 L57 102 Z" fill="#FEF3C7"/>`,
    }),
  },
  {
    id: "fraises_petits_fruits",
    label: "Fraises, Bleuets & Petits fruits",
    category: "Fruits & légumes",
    keywords: /\b(fraise|fraises|bleuet|bleuets|framboise|framboises|mure|mures)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFF1F2",
      bgBottom: "#FECDD3",
      accent: "#BE123C",
      badge: "PETITS FRUITS",
      iconSvg: `<path d="M80 46 C104 46, 110 76, 80 108 C50 76, 56 46, 80 46 Z" fill="#E11D48" stroke="#9F1239" stroke-width="3"/>
      <path d="M66 44 L80 52 L94 44 L80 34 Z" fill="#16A34A"/>
      <circle cx="72" cy="68" r="2" fill="#FDE047"/><circle cx="88" cy="68" r="2" fill="#FDE047"/><circle cx="80" cy="82" r="2" fill="#FDE047"/>`,
    }),
  },
  {
    id: "legumes_frais",
    label: "Fruits & Légumes frais",
    category: "Fruits & légumes",
    keywords: /\b(brocoli|concombre|tomate|poivron|avocat|laitue|pomme|banane|orange|raisin|carotte|patate)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#F0FDF4",
      bgBottom: "#BBF7D0",
      accent: "#15803D",
      badge: "FRUITS & LÉGUMES",
      iconSvg: `<circle cx="66" cy="66" r="18" fill="#16A34A"/><circle cx="92" cy="64" r="19" fill="#15803D"/><circle cx="80" cy="54" r="18" fill="#22C55E"/>
      <rect x="73" y="78" width="14" height="30" rx="5" fill="#4ADE80" stroke="#15803D" stroke-width="2.5"/>`,
    }),
  },
  {
    id: "pates_garde_manger",
    label: "Pâtes, Riz & Garde-manger",
    category: "Garde-manger",
    keywords: /\b(pates|spaghetti|barilla|catelli|riz|cereale|croustille|chips|sauce|soupe)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#EFF6FF",
      bgBottom: "#DBEAFE",
      accent: "#1E40AF",
      badge: "GARDE-MANGER",
      iconSvg: `<rect x="44" y="38" width="72" height="74" rx="8" fill="#1D4ED8" stroke="#1E3A8A" stroke-width="3"/>
      <rect x="54" y="56" width="52" height="24" rx="5" fill="#FACC15"/>`,
    }),
  },
  {
    id: "huile_olive",
    label: "Huile d'olive & Condiments",
    category: "Garde-manger",
    keywords: /\b(huile|olive|mayonnaise|ketchup|vinaigre|sirop)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#F7FEE7",
      bgBottom: "#D9F99D",
      accent: "#3F6212",
      badge: "HUILE & CONDIMENTS",
      iconSvg: `<rect x="72" y="28" width="16" height="16" rx="3" fill="#365314"/>
      <rect x="60" y="44" width="40" height="68" rx="10" fill="#84CC16" stroke="#3F6212" stroke-width="3"/>
      <rect x="66" y="64" width="28" height="26" rx="4" fill="#FEFCE8"/>`,
    }),
  },
  {
    id: "pizza_surgele",
    label: "Pizza & Surgelés",
    category: "Garde-manger",
    keywords: /\b(pizza|surgele|creme glacee|frites)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#FFF7ED",
      bgBottom: "#FED7AA",
      accent: "#C2410C",
      badge: "SURGELÉS",
      iconSvg: `<polygon points="80,34 120,104 40,104" fill="#FBBF24" stroke="#D97706" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="76" cy="74" r="6" fill="#DC2626"/><circle cx="90" cy="90" r="6" fill="#DC2626"/><circle cx="66" cy="92" r="5" fill="#DC2626"/>`,
    }),
  },
  {
    id: "papier_maison",
    label: "Papier, Lessive & Maison",
    category: "Maison",
    keywords: /\b(papier hygienique|essuie-tout|charmin|cashmere|royale|tide|detergent|lessive|savon)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#F0F9FF",
      bgBottom: "#E0F2FE",
      accent: "#0369A1",
      badge: "MAISON",
      iconSvg: `<ellipse cx="80" cy="52" rx="28" ry="12" fill="#FFFFFF" stroke="#0284C7" stroke-width="3"/>
      <path d="M52 52 L52 100 C52 108, 108 108, 108 100 L108 52" fill="#FFFFFF" stroke="#0284C7" stroke-width="3"/>
      <ellipse cx="80" cy="52" rx="9" ry="4" fill="#BAE6FD"/>`,
    }),
  },
  {
    id: "lave_glace_auto",
    label: "Lave-glace & Auto / Entretien",
    category: "Maison",
    keywords: /\b(lave[\s-]?glace|washer|antigel|auto|nettoyant)\b/,
    dataUrl: makeStudioSvgDataUrl({
      bgTop: "#ECFEFF",
      bgBottom: "#BAE6FD",
      accent: "#0369A1",
      badge: "LAVE-GLACE",
      iconSvg: `<rect x="64" y="28" width="16" height="10" rx="3" fill="#DC2626"/>
      <path d="M52 44 L96 44 L108 62 L108 112 L52 112 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M92 52 L102 64 L102 78 L92 78 Z" fill="#E0F2FE"/>
      <text x="76" y="92" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="900" fill="#FFFFFF">-40°C</text>`,
    }),
  },
];

/**
 * Finds the best built-in zero-network studio illustration matching a product label/query.
 */
export function findBuiltInStaplePhoto(queryOrLabel: string): BuiltInStaplePhoto | null {
  const norm = normalizeSearchText(queryOrLabel);
  if (!norm) return null;
  // Check specific variants before broad categories (e.g. sans lactose before general lait, poulet pané before poulet)
  const orderedIds = [
    "lait_sans_lactose",
    "poulet_pane",
    "lave_glace_auto",
    "red_bull",
    "monster_energy",
    "pepsi_cola",
    "beurre_454g",
    "lait_2",
    "oeufs_12",
    "fromage_bloc",
    "yogourt",
    "bacon",
    "saumon_poisson",
    "poulet_frais",
    "boeuf_viande",
    "cafe",
    "jus_orange",
    "pain_boulangerie",
    "fraises_petits_fruits",
    "legumes_frais",
    "huile_olive",
    "pizza_surgele",
    "pates_garde_manger",
    "papier_maison",
  ];
  for (const id of orderedIds) {
    const found = BUILTIN_STAPLE_PHOTOS.find((p) => p.id === id);
    if (found && found.keywords.test(norm)) return found;
  }
  return null;
}
