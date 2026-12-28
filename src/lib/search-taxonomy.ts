import type { FlyerItem, GroceryAisle } from "./types";

export interface BannerTheme {
  bgFrom: string;
  bgTo: string;
  accent: string;
  fullscreenBg: string;
  badgeBg: string;
  badgeText: string;
  emoji: string;
}

const BANNER_THEMES: Array<{ keys: string[]; theme: BannerTheme }> = [
  {
    keys: ["maxi"],
    theme: {
      bgFrom: "#0055A5",
      bgTo: "#003B73",
      accent: "#FFD100",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #0C2547 0%, #07111F 65%, #05080D 100%)",
      badgeBg: "#E6F0FA",
      badgeText: "#004B91",
      emoji: "🛒",
    },
  },
  {
    keys: ["super c"],
    theme: {
      bgFrom: "#D61F26",
      bgTo: "#8F1117",
      accent: "#FFE169",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #3B1014 0%, #17080A 65%, #090607 100%)",
      badgeBg: "#FDECEC",
      badgeText: "#B91C1C",
      emoji: "🔥",
    },
  },
  {
    keys: ["iga"],
    theme: {
      bgFrom: "#C8102E",
      bgTo: "#7E0A1D",
      accent: "#FFFFFF",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #3A0E16 0%, #16070A 65%, #080506 100%)",
      badgeBg: "#FCECEE",
      badgeText: "#A60D26",
      emoji: "🧺",
    },
  },
  {
    keys: ["metro"],
    theme: {
      bgFrom: "#B91C1C",
      bgTo: "#1E3A5F",
      accent: "#FDE047",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #2C1422 0%, #110B14 65%, #070609 100%)",
      badgeBg: "#FEE2E2",
      badgeText: "#991B1B",
      emoji: "🥖",
    },
  },
  {
    keys: ["provigo"],
    theme: {
      bgFrom: "#C41230",
      bgTo: "#5A1220",
      accent: "#F9D649",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #351019 0%, #14080C 65%, #080506 100%)",
      badgeBg: "#FCEBEF",
      badgeText: "#9B1028",
      emoji: "🍎",
    },
  },
  {
    keys: ["walmart"],
    theme: {
      bgFrom: "#0071CE",
      bgTo: "#004C91",
      accent: "#FFC220",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #0B2A4A 0%, #071324 65%, #05080F 100%)",
      badgeBg: "#E6F3FC",
      badgeText: "#005AA3",
      emoji: "⭐",
    },
  },
  {
    keys: ["adonis", "aurès", "aures", "akhavan", "al-iman", "salam", "boustan"],
    theme: {
      bgFrom: "#0F6A4A",
      bgTo: "#093F2C",
      accent: "#F4C430",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #0C2E21 0%, #071610 65%, #040907 100%)",
      badgeBg: "#E6F5EE",
      badgeText: "#0B533A",
      emoji: "🌙",
    },
  },
  {
    keys: ["costco"],
    theme: {
      bgFrom: "#005DAA",
      bgTo: "#8B1325",
      accent: "#FFFFFF",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #102442 0%, #09101E 65%, #05070C 100%)",
      badgeBg: "#E8F1FA",
      badgeText: "#004C8C",
      emoji: "📦",
    },
  },
  {
    keys: ["tigre geant", "tigre géant", "giant tiger"],
    theme: {
      bgFrom: "#EAB308",
      bgTo: "#B45309",
      accent: "#111827",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #362608 0%, #161006 65%, #080705 100%)",
      badgeBg: "#FEF9C3",
      badgeText: "#854D0E",
      emoji: "🐯",
    },
  },
  {
    keys: ["jean coutu", "brunet", "familiprix"],
    theme: {
      bgFrom: "#00698F",
      bgTo: "#00425C",
      accent: "#7DD3FC",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #0B2B38 0%, #06141B 65%, #04090C 100%)",
      badgeBg: "#E0F2FE",
      badgeText: "#0369A1",
      emoji: "💊",
    },
  },
  {
    keys: ["pharmaprix", "shoppers"],
    theme: {
      bgFrom: "#BE123C",
      bgTo: "#7F1D1D",
      accent: "#FDE68A",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #380F1C 0%, #15070C 65%, #080507 100%)",
      badgeBg: "#FFE4E6",
      badgeText: "#9F1239",
      emoji: "🧴",
    },
  },
  {
    keys: ["avril", "rachelle", "kim phat", "c&t", "marché", "marche"],
    theme: {
      bgFrom: "#15803D",
      bgTo: "#114B3C",
      accent: "#BBF7D0",
      fullscreenBg: "radial-gradient(circle at 50% 18%, #102F22 0%, #071610 65%, #040907 100%)",
      badgeBg: "#DCFCE7",
      badgeText: "#166534",
      emoji: "🌿",
    },
  },
];

const DEFAULT_THEME: BannerTheme = {
  bgFrom: "#114B3C",
  bgTo: "#0A2F25",
  accent: "#D94E28",
  fullscreenBg: "radial-gradient(circle at 50% 18%, #16241F 0%, #0B110F 65%, #060807 100%)",
  badgeBg: "#E6F2EE",
  badgeText: "#114B3C",
  emoji: "🛍️",
};

export function getBannerTheme(merchantName: string): BannerTheme {
  const low = merchantName.toLowerCase();
  const found = BANNER_THEMES.find((entry) => entry.keys.some((k) => low.includes(k)));
  return found ? found.theme : DEFAULT_THEME;
}

export const HD_BANNER_LOGOS: Array<{ match: string[]; src: string }> = [
  { match: ["walmart"], src: "/icons/logos/walmart.svg" },
  { match: ["maxi"], src: "/icons/logos/maxi.svg" },
  { match: ["pharmaprix", "shoppers drug mart"], src: "/icons/logos/pharmaprix.svg" },
  { match: ["adonis"], src: "/icons/logos/adonis.png" },
  { match: ["super c"], src: "/icons/logos/super-c.png" },
  { match: ["iga"], src: "/icons/logos/iga.svg" },
  { match: ["metro"], src: "/icons/logos/metro.svg" },
  { match: ["provigo"], src: "/icons/logos/provigo.png" },
  { match: ["costco"], src: "/icons/logos/costco.svg" },
  { match: ["jean coutu"], src: "/icons/logos/jean-coutu.svg" },
  { match: ["tigre geant", "tigre géant", "giant tiger"], src: "/icons/logos/tigre-geant.svg" },
  { match: ["avril"], src: "/icons/logos/avril.svg" },
  { match: ["canadian tire"], src: "/icons/logos/canadian-tire.svg" },
  { match: ["club entrepot", "club entrepôt", "wholesale club"], src: "/icons/logos/club-entrepot.svg" },
  { match: ["brunet"], src: "/icons/logos/brunet.svg" },
  { match: ["familiprix"], src: "/icons/logos/familiprix.svg" },
  { match: ["mayrand"], src: "/icons/logos/mayrand.png" },
  { match: ["rachelle bery", "rachelle-bery", "rachelle béry"], src: "/icons/logos/rachelle-bery.svg" },
  { match: ["richelieu"], src: "/icons/logos/marche-richelieu.svg" },
  { match: ["t&t", "t & t"], src: "/icons/logos/tnt.svg" },
];

/**
 * Returns a razor-sharp local vector SVG logo for major Quebec banners (replacing blurry/low-res Flipp icons),
 * or falls back cleanly to the merchant's remote logo URL.
 */
export function resolveHighResBannerLogo(
  merchantName: string,
  fallbackUrl?: string | null
): string | null {
  const norm = merchantName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  // Avoid matching "iga" inside words like "rigatoni" or "cigare" — match word boundary for short names
  for (const entry of HD_BANNER_LOGOS) {
    for (const key of entry.match) {
      if (key.length <= 4) {
        const re = new RegExp(`\\b${key}\\b`, "i");
        if (re.test(norm)) return entry.src;
      } else if (norm.includes(key)) {
        return entry.src;
      }
    }
  }
  return fallbackUrl ?? null;
}

/** Le logo net dit-il à lui seul le nom du commerce ? Non pour « Familiprix Santé » (logo Familiprix). */
export function hasExactBannerLogo(merchantName: string): boolean {
  const norm = merchantName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  return HD_BANNER_LOGOS.some((entry) => entry.match.includes(norm));
}

export function getAisleEmoji(aisle: GroceryAisle | string): string {
  switch (aisle) {
    case "Fruits & légumes":
      return "🥦";
    case "Viandes & poissons":
      return "🥩";
    case "Produits laitiers & œufs":
      return "🧈";
    case "Boulangerie":
      return "🥖";
    case "Garde-manger":
      return "🥫";
    case "Surgelés":
      return "❄️";
    case "Boissons":
      return "☕";
    case "Pharmacie & maison":
      return "🧻";
    default:
      return "🛍️";
  }
}

export function getFoodEmoji(name: string, aisle?: GroceryAisle | string): string {
  const norm = normText(name);
  // Les circulaires écrivent presque toujours au pluriel : « Fraises », « Bananes », « Œufs ».

  if (/\b(poulet|dinde|dindon|volaille|ailes|pilons|cuisses|chicken|turkey)s?\b/.test(norm))
    return "🍗";
  if (/\b(boeuf|steak|bavette|roti|hache|veau|agneau|beef|lamb)s?\b/.test(norm)) return "🥩";
  if (/\b(saumon|poisson|truite|morue|thon|crevette|homard|crabe|salmon|fish|shrimp)s?\b/.test(norm))
    return "🐟";
  if (/\b(beurre|butter|margarine)s?\b/.test(norm)) return "🧈";
  if (/\b(fromage|cheddar|mozzarella|brie|parmesan|cheese)s?\b/.test(norm)) return "🧀";
  if (/\b(oeuf|egg)s?\b/.test(norm)) return "🥚";
  if (/\b(lait|creme|yogourt|yogurt|milk)s?\b/.test(norm)) return "🥛";
  if (/\b(fraise|framboise|bleuet|mure|berry|strawberr)s?\b/.test(norm)) return "🍓";
  if (/\bpommes? de terre\b/.test(norm)) return "🥬";
  if (/\b(pomme|banane|orange|raisin|mangue|avocat|citron|melon|poire)s?\b/.test(norm)) return "🍎";
  if (/\b(tomate|concombre|salade|laitue|brocoli|carotte|patate|oignon|poivron)s?\b/.test(norm))
    return "🥬";
  if (/\b(pain|baguette|croissant|bagel|muffin|tortilla|pita)s?\b/.test(norm)) return "🥖";
  if (/\b(cafe|coffee|expresso|nescafe)s?\b/.test(norm)) return "☕";
  if (/\b(jus|eau|pepsi|coca|soda|boisson|the)s?\b/.test(norm)) return "🧃";
  if (/\b(pizza|frite|creme glacee|glace)s?\b/.test(norm)) return "🍕";
  if (/\b(pate|spaghetti|macaroni|riz|farine|huile)s?\b/.test(norm)) return "🍝";
  if (/\b(papier|essuie|savon|detergent|shampoing|lessive)s?\b/.test(norm)) return "🧻";
  if (/\b(tranche|charcuterie|jambon|saucisse|bacon)s?\b/.test(norm)) return "🥪";

  return aisle ? getAisleEmoji(aisle) : "🛒";
}

/**
 * Generates an official store website URL for a product:
 * 1. Direct Flipp `ttm_url` when the store provides an exact product page (e.g. Walmart, Canadian Tire)
 * 2. Verified Quebec French store catalog search URL for major online grocers
 * 3. `null` when the merchant has no online catalog
 */
export function resolveStoreProductUrl(
  merchant: string,
  productName: string,
  directTtmUrl?: string | null
): { url: string; isDirect: boolean; label: string } | null {
  if (directTtmUrl && /^https?:\/\//i.test(directTtmUrl.trim())) {
    const cleanDirect = directTtmUrl.trim().replace(/^http:\/\//i, "https://");
    return {
      url: cleanDirect,
      isDirect: true,
      label: `Voir sur ${merchant}`,
    };
  }

  // Keep only the clean French title before "|" and strip excessive symbols
  const cleanName = productName
    .split("|")[0]
    .replace(/[®™©*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

  if (!cleanName) return null;
  const q = encodeURIComponent(cleanName);
  const low = merchant.toLowerCase();

  const CATALOG_URLS: Array<{ match: string[]; build: (query: string) => string }> = [
    { match: ["maxi"], build: (query) => `https://www.maxi.ca/fr/search?search-bar=${query}` },
    { match: ["provigo"], build: (query) => `https://www.provigo.ca/fr/search?search-bar=${query}` },
    { match: ["super c"], build: (query) => `https://www.superc.ca/recherche?filter=${query}` },
    {
      match: ["metro"],
      build: (query) => `https://www.metro.ca/epicerie-en-ligne/recherche?filter=${query}`,
    },
    { match: ["iga"], build: (query) => `https://www.iga.net/fr/epicerie_en_ligne/rechercher?k=${query}` },
    { match: ["walmart"], build: (query) => `https://www.walmart.ca/fr/search?q=${query}` },
    {
      match: ["tigre geant", "tigre géant", "giant tiger"],
      build: (query) => `https://www.gianttiger.com/fr/search?q=${query}`,
    },
    {
      match: ["pharmaprix", "shoppers"],
      build: (query) => `https://www.pharmaprix.ca/search?search-bar=${query}`,
    },
    {
      match: ["jean coutu"],
      build: (query) => `https://www.jeancoutu.com/magasiner/recherche/?q=${query}`,
    },
    {
      match: ["avril"],
      build: (query) => `https://avril.ca/fr/catalogsearch/result/?q=${query}`,
    },
    {
      match: ["costco"],
      build: (query) => `https://www.costco.ca/CatalogSearch?dept=All&keyword=${query}`,
    },
    {
      match: ["canadian tire"],
      build: (query) => `https://www.canadiantire.ca/fr/search-results.html?q=${query}`,
    },
    {
      match: ["aliments m&m", "m&m"],
      build: (query) => `https://www.mmfoodmarket.com/fr/search?q=${query}`,
    },
    {
      match: ["brunet"],
      build: (query) => `https://www.brunet.ca/recherche/?q=${query}`,
    },
    {
      match: ["adonis"],
      build: (query) => `https://www.groupeadonis.ca/fr/recherche?q=${query}`,
    },
  ];

  const found = CATALOG_URLS.find((c) => c.match.some((m) => low.includes(m)));
  if (!found) return null;

  return {
    url: found.build(q),
    isDirect: false,
    label: `Chercher sur ${merchant}`,
  };
}

// ---------------------------------------------------------------------------
// SMART CLASSIFICATION & INTERACTIVE REFINEMENT TREE
// ---------------------------------------------------------------------------

export type PrepForm =
  | "raw_fresh"
  | "deli_sliced"
  | "breaded_frozen"
  | "marinated_cooked"
  | "canned_pantry"
  | "other";

export type BoneStyle = "boneless" | "bone_in" | "unknown";
export type SkinStyle = "skinless" | "skin_on" | "unknown";
export type PricingMode = "per_weight" | "fixed_pack";

export interface ItemClassification {
  prepForm: PrepForm;
  boneStyle: BoneStyle;
  skinStyle: SkinStyle;
  pricingMode: PricingMode;
  dairyStyle: "salted" | "unsalted" | "block" | "shredded" | "slices" | "lactose_free" | null;
  /**
   * Teneur en gras du bœuf haché. `unspecified` : bœuf haché nature dont l'offre ne précise pas le gras
   * (audit déc. 2026 §5.3 : la facette doit couvrir toutes les offres, pas seulement celles qui le disent).
   */
  beefLean: "extra_lean" | "lean" | "medium" | "regular" | "unspecified" | null;
  coffeeForm: "beans" | "ground" | "pods" | "instant" | null;
  produceForm: "fresh" | "frozen" | "canned" | null;
  shortTag: { emoji: string; label: string; tone: "emerald" | "amber" | "slate" | "blue" } | null;
  isMeatOrPoultry: boolean;
}

function normText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // Audit déc. 2026 (§5.3) : « BŒUF » s'écrit souvent avec la ligature ; sans ce remplacement,
    // « Bœuf haché mi-maigre » n'était reconnu ni comme viande ni comme bœuf haché.
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

export function classifyItemAttributes(item: FlyerItem): ItemClassification {
  const full = normText(
    `${item.name} ${item.description ?? ""} ${item.saleStory ?? ""} ${item.postPriceText ?? ""}`
  );
  const titleOnly = normText(item.name);

  const meatWordRe =
    /\b(poulet|poitrine|cuisse|pilon|aile|dinde|dindon|boeuf|steak|hache|veau|agneau|porc|saumon|truite|crevette|chicken|beef|pork|turkey)\b/;
  // « BŒUF » se lit maintenant (ligature) ; pour garder le reste tel quel, un plat préparé
  // (« mini sandwichs Reuben », « plateau d'arancini ») ne devient pas une viande à cause d'un
  // « bœuf » écrit seulement dans sa description.
  const ligatureOnlyInDescription =
    /\b(sandwichs?|plateaux?|arancini|wraps?)\b/.test(titleOnly) &&
    !meatWordRe.test(titleOnly) &&
    !meatWordRe.test(full.replace(/\bboeuf\b/g, " "));
  const isMeatOrPoultry =
    item.aisle === "Viandes & poissons" || (meatWordRe.test(full) && !ligatureOnlyInDescription);

  // 1. Preparation Form (critical to separate raw chicken breast from sliced deli roast or frozen nuggets!)
  let prepForm: PrepForm = "other";

  const isDeli =
    /\b(tranche|tranches|sliced|charcuterie|deli|roti de poitrine|poitrine de poulet rotie|viande froide|sandwich|jambon|dinde fumee|smoked|bologne|salami|pastrami|pepperoni|cretons|terrine|pate)\b/.test(
      full
    ) && !/\b(a trancher|tranche epaisse|steak|bavette)\b/.test(full);

  const isCannedOrBroth =
    /\b(bouillon|soupe|broth|soup|conserves?|en boites?|en canne|canned|tinned|flocons|flaked|sauce|ramen|nouilles|chat|chien|cat|dog)\b/.test(
      full
    );

  const isFreshRawStrip =
    /\b(laniere|lanieres|strips)\b/.test(full) &&
    (/\b(frais|fraiche|fraiches|escalope|escalopes|cru|crue|crus)\b/.test(full) ||
      /(?:\/|\bpar\b|\bau\b|\bla\b)\s*(?:lb|lbs|livre|kg)\b/.test(full)) &&
    !/\b(pane|panes|panee|panees|breaded|croustillant|crispy|surgele|congele|frozen|pepite|pepites|nugget|nuggets|croquette|croquettes|precuit|entierement cuit)\b/.test(
      full
    );

  const isBreadedOrFrozen =
    !isFreshRawStrip &&
    /\b(pane|panes|panee|panees|breaded|pepite|pepites|nugget|nuggets|laniere|lanieres|strips|croquette|croquettes|popcorn|burger|burgers|filets de poulet croustillant|croustillant|crispy|surgele|surgeles|surgelee|surgelees|congele|congeles|frozen|entierement cuit|fully cooked|precuit|precuites|aile|ailes|bouchee|bouchees|wings|bites|tenders|tourtiere|pate au poulet|repas)\b/.test(
      full
    );

  const isMarinatedOrCooked =
    /\b(marine|marines|marinee|marinees|assaisonne|assaisonnee|brochette|brochettes|rotisserie|bbq|grille|grillee|grilles|cuit|cuite|cuites|epice|epicee|farci|farcie|farcies|saucisse|saucisses)\b/.test(
      full
    );

  if (isCannedOrBroth) {
    prepForm = "canned_pantry";
  } else if (isDeli) {
    prepForm = "deli_sliced";
  } else if (isBreadedOrFrozen) {
    prepForm = "breaded_frozen";
  } else if (isMarinatedOrCooked) {
    prepForm = "marinated_cooked";
  } else if (isMeatOrPoultry) {
    prepForm = "raw_fresh";
  }

  // 2. Bone style
  let boneStyle: BoneStyle = "unknown";
  if (/\b(desosse|desossee|desosses|desossees|sans os|boneless|filet|filets|escalope|escalopes)\b/.test(full)) {
    boneStyle = "boneless";
  } else if (
    /\b(avec os|avec dos|bone-in|bone in|split|fendu|fendues|entier|entiere|entiers|pilon|pilons|cuisse|cuisses|dos attache|with back)\b/.test(
      full
    )
  ) {
    boneStyle = "bone_in";
  } else if (prepForm === "raw_fresh" && /\bpoitrine/.test(titleOnly)) {
    // Unspecified raw chicken breast in Quebec flyers without "avec os/dos" — check unit price clue if needed, keep unknown unless explicit
    boneStyle = "unknown";
  }

  // 3. Skin style
  let skinStyle: SkinStyle = "unknown";
  if (/\b(sans peau|skinless)\b/.test(full)) {
    skinStyle = "skinless";
  } else if (/\b(avec peau|skin-on|skin on)\b/.test(full)) {
    skinStyle = "skin_on";
  }

  // 4. Pricing mode (per lb/kg vs fixed package)
  const pricingMode: PricingMode =
    /(?:\/|\bpar\b|\bau\b|\bla\b)\s*(?:lb|lbs|livre|kg)\b/.test(full) ||
    /\b(lb|lbs)\b/.test(normText(item.postPriceText ?? ""))
      ? "per_weight"
      : "fixed_pack";

  // 5. Dairy attributes
  let dairyStyle: ItemClassification["dairyStyle"] = null;
  if (/\b(non sale|sans sel|unsalted|doux)\b/.test(full)) dairyStyle = "unsalted";
  else if (/\b(sale|salted|demi-sel)\b/.test(full)) dairyStyle = "salted";
  else if (/\b(rape|rapee|shredded)\b/.test(full)) dairyStyle = "shredded";
  else if (/\b(tranche|tranches|slices)\b/.test(full) && /\bfromage|cheese\b/.test(full))
    dairyStyle = "slices";
  else if (/\b(sans lactose|lactose free|lactose-free)\b/.test(full)) dairyStyle = "lactose_free";
  else if (/\b(bloc|brique|brick|block|cheddar|mozzarella)\b/.test(full)) dairyStyle = "block";

  // 6. Beef lean grade — le titre d'abord (la description énumère souvent les autres formats offerts).
  const isPlainGroundBeef =
    /\b(boeuf|beef)\b/.test(titleOnly) &&
    /\b(hache|hachee|haches|hachees|ground)\b/.test(titleOnly) &&
    !/\b(porc|pork|veau|veal|agneau|lamb|poulet|chicken|dinde|turkey|melange|blend|duo|simili|vegetal|vegetale|vegetalien|plantes?|plant|beyond|burgers?|galettes?|boulettes?|sauces?|lasagnes?|tourtieres?|pates?|chili|empanadas?|samoussas?|tacos?|pizzas?|soupes?|repas|cigares?|pains? de viande)\b/.test(
      titleOnly
    );
  const leanOf = (t: string): ItemClassification["beefLean"] => {
    if (/\b(extra-maigre|extra maigre|extra lean)\b/.test(t)) return "extra_lean";
    if (/\b(mi-maigre|mi maigre|medium)\b/.test(t)) return "medium";
    if (/\b(maigre|lean)\b/.test(t)) return "lean";
    if (isPlainGroundBeef && /\b(regulier|ordinaire|regular)\b/.test(t)) return "regular";
    return null;
  };
  let beefLean: ItemClassification["beefLean"] = leanOf(titleOnly) ?? leanOf(full);
  if (!beefLean && isPlainGroundBeef) beefLean = "unspecified";

  // 7. Coffee form — le titre d'abord : « CAFÉ EN GRAINS » dont la description mentionne aussi
  // « capsules K-Cup » reste du café en grains (audit déc. 2026 §5.1).
  // Audit déc. 2026 : seulement pour du café (« lait finement filtré » n'est pas du café « moulu »,
  // ni le « pain aux grains » du café « en grains »).
  const isCoffeeItem =
    /\b(cafes?|coffee|espresso|expresso|k-cup|kcup|nespresso|keurig|tassimo|folgers|maxwell house|nabob|van houtte|starbucks|tim hortons|lavazza|kicking horse|mccafe|melitta|second cup|illy|kauai|baristas?)\b/.test(full);
  const coffeeFormOf = (t: string): ItemClassification["coffeeForm"] => {
    if (!isCoffeeItem) return null;
    if (/\b(capsule|capsules|k-cup|kcup|dosette|nespresso|keurig|tassimo)\b/.test(t)) return "pods";
    if (/\b(grain|grains|whole bean)\b/.test(t)) return "beans";
    if (/\b(instantane|instant)\b/.test(t)) return "instant";
    if (/\b(moulu|moulue|ground|filtre)\b/.test(t)) return "ground";
    return null;
  };
  const coffeeForm: ItemClassification["coffeeForm"] = coffeeFormOf(titleOnly) ?? coffeeFormOf(full);

  // 8. Produce form
  let produceForm: ItemClassification["produceForm"] = null;
  if (item.aisle === "Fruits & légumes" || /\b(fraise|bleuet|framboise|mangue|brocoli|mais|pois|tomate)\b/.test(full)) {
    if (/\b(surgele|congele|frozen)\b/.test(full)) produceForm = "frozen";
    else if (/\b(conserve|en boite|sirop|canned)\b/.test(full)) produceForm = "canned";
    else produceForm = "fresh";
  }

  // 9. Clear visual short tag displayed directly on product cards
  let shortTag: ItemClassification["shortTag"] = null;
  if (isMeatOrPoultry) {
    if (prepForm === "deli_sliced") {
      shortTag = { emoji: "🥪", label: "Charcuterie / tranché", tone: "amber" };
    } else if (prepForm === "breaded_frozen") {
      shortTag = { emoji: "❄️", label: "Pané / surgelé", tone: "blue" };
    } else if (prepForm === "canned_pantry") {
      shortTag = { emoji: "🥫", label: "Conserve / bouillon", tone: "slate" };
    } else if (prepForm === "marinated_cooked") {
      shortTag = { emoji: "🥘", label: "Mariné / prêt-à-cuire", tone: "amber" };
    } else if (isPlainGroundBeef && beefLean) {
      // Audit déc. 2026 (§5.3) : le gras se voit dans le classement (extra-maigre ≠ mi-maigre).
      const leanLabel: Record<NonNullable<ItemClassification["beefLean"]>, string> = {
        extra_lean: "Frais · Extra-maigre",
        lean: "Frais · Maigre",
        medium: "Frais · Mi-maigre",
        regular: "Frais · Régulier",
        unspecified: "Frais · Gras non précisé",
      };
      shortTag = { emoji: "🥩", label: leanLabel[beefLean], tone: beefLean === "unspecified" ? "slate" : "emerald" };
    } else if (boneStyle === "boneless") {
      shortTag = {
        emoji: "✨",
        label: skinStyle === "skinless" ? "Frais · Désossée sans peau" : "Frais · Désossée",
        tone: "emerald",
      };
    } else if (boneStyle === "bone_in") {
      shortTag = { emoji: "🦴", label: "Frais · Avec os / dos", tone: "slate" };
    } else if (prepForm === "raw_fresh") {
      shortTag = { emoji: "🥩", label: "Viande fraîche", tone: "emerald" };
    }
  } else if (dairyStyle === "unsalted") {
    shortTag = { emoji: "🧈", label: "Non salé", tone: "emerald" };
  } else if (dairyStyle === "salted") {
    shortTag = { emoji: "🧂", label: "Salé", tone: "slate" };
  } else if (dairyStyle === "shredded") {
    shortTag = { emoji: "🧀", label: "Râpé", tone: "amber" };
  } else if (dairyStyle === "lactose_free") {
    shortTag = { emoji: "🥛", label: "Sans lactose", tone: "blue" };
  } else if (coffeeForm === "pods") {
    shortTag = { emoji: "☕", label: "Capsules / K-Cup", tone: "amber" };
  } else if (coffeeForm === "beans") {
    shortTag = { emoji: "🫘", label: "En grains", tone: "emerald" };
  } else if (coffeeForm === "ground") {
    shortTag = { emoji: "☕", label: "Moulu", tone: "slate" };
  }

  return {
    prepForm,
    boneStyle,
    skinStyle,
    pricingMode,
    dairyStyle,
    beefLean,
    coffeeForm,
    produceForm,
    shortTag,
    isMeatOrPoultry,
  };
}

export interface RefinementFacetOption {
  value: string;
  emoji: string;
  label: string;
  count: number;
}

export interface RefinementStep {
  key: "prepForm" | "boneStyle" | "skinStyle" | "pricingMode" | "dairyStyle" | "beefLean" | "coffeeForm" | "produceForm";
  question: string;
  options: RefinementFacetOption[];
}

export type RefinementSelections = Partial<Record<RefinementStep["key"], string>>;

export function filterItemsByRefinements(
  items: FlyerItem[],
  selections: RefinementSelections
): FlyerItem[] {
  const entries = Object.entries(selections).filter(([, v]) => Boolean(v));
  if (!entries.length) return items;

  return items.filter((item) => {
    const cls = classifyItemAttributes(item);
    for (const [k, val] of entries) {
      if (k === "prepForm" && cls.prepForm !== val) return false;
      if (k === "boneStyle" && cls.boneStyle !== val) return false;
      if (k === "skinStyle" && cls.skinStyle !== val) return false;
      if (k === "pricingMode" && cls.pricingMode !== val) return false;
      if (k === "dairyStyle" && cls.dairyStyle !== val) return false;
      if (k === "beefLean" && cls.beefLean !== val) return false;
      if (k === "coffeeForm" && cls.coffeeForm !== val) return false;
      if (k === "produceForm" && cls.produceForm !== val) return false;
    }
    return true;
  });
}

/**
 * Dynamically builds a contextual step-by-step Refinement Tree based on the CURRENT filtered results!
 * Each choice narrows the results and reveals the next meaningful question (e.g. Frais -> Désossée -> Sans peau).
 */
export function buildRefinementSteps(
  currentItems: FlyerItem[],
  selections: RefinementSelections
): RefinementStep[] {
  if (currentItems.length < 2) return [];
  const classified = currentItems.map((it) => classifyItemAttributes(it));
  const steps: RefinementStep[] = [];

  const countBy = <T extends string>(extractor: (c: ItemClassification) => T | null) => {
    const map = new Map<T, number>();
    for (const c of classified) {
      const v = extractor(c);
      if (v) map.set(v, (map.get(v) ?? 0) + 1);
    }
    return map;
  };

  // V3.5 (P1-8) : les questions viande (préparation, os, peau) ne s'affichent QUE si ≥ 60 % des
  // résultats sont des viandes/volailles (fini « Avec os ou désossée ? » sur une recherche « beurre »).
  const meatShare = classified.filter((c) => c.isMeatOrPoultry).length / classified.length;
  const meatQuestionsAllowed = meatShare >= 0.6;

  // Step 1: Meat / Poultry preparation type (Viande fraîche vs Charcuterie tranchée vs Pané/surgelé)
  // Audit 16 déc. 2026 (5.C1) : « other » a son seau « Non précisé » sélectionnable, comme le gras —
  // la somme des compteurs de la facette égale alors le nombre de cartes.
  if (!selections.prepForm && meatQuestionsAllowed) {
    const counts = countBy((c) => c.prepForm);
    if (counts.size >= 2) {
      const meta: Record<string, { emoji: string; label: string }> = {
        raw_fresh: { emoji: "🥩", label: "Viande fraîche / crue" },
        deli_sliced: { emoji: "🥪", label: "Charcuterie / tranché" },
        breaded_frozen: { emoji: "❄️", label: "Pané / surgelé" },
        marinated_cooked: { emoji: "🥘", label: "Mariné / cuit" },
        canned_pantry: { emoji: "🥫", label: "Conserve / bouillon" },
        other: { emoji: "❔", label: "Non précisé" },
      };
      const options = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([value, count]) => ({
          value,
          emoji: meta[value]?.emoji ?? "🍽️",
          label: meta[value]?.label ?? value,
          count,
        }));
      steps.push({
        key: "prepForm",
        question: "Quel type recherches-tu exactement ?",
        options,
      });
    }
  }

  // Step 2: Bone-in vs Boneless (whenever poultry/meat has both or explicit bone info)
  // Audit 16 déc. 2026 (5.C1) : les « unknown » ont leur seau « Non précisé » sélectionnable
  // (valeur « unknown », que `filterItemsByRefinements` sait filtrer) — avant, ils étaient hors
  // compteurs et disparaissaient en silence dès qu'une valeur était choisie.
  if (!selections.boneStyle && meatQuestionsAllowed) {
    const counts = countBy((c) => c.boneStyle);
    if (counts.size >= 2 || (counts.size === 1 && currentItems.length > (Array.from(counts.values())[0] ?? 0))) {
      const options: RefinementFacetOption[] = [];
      if (counts.get("boneless")) {
        options.push({
          value: "boneless",
          emoji: "✨",
          label: "Désossée (sans os)",
          count: counts.get("boneless")!,
        });
      }
      if (counts.get("bone_in")) {
        options.push({
          value: "bone_in",
          emoji: "🦴",
          label: "Avec os / avec dos",
          count: counts.get("bone_in")!,
        });
      }
      if (counts.get("unknown")) {
        options.push({
          value: "unknown",
          emoji: "❔",
          label: "Non précisé",
          count: counts.get("unknown")!,
        });
      }
      if (options.length >= 1) {
        steps.push({
          key: "boneStyle",
          question: "Avec os ou désossée ?",
          options,
        });
      }
    }
  }

  // Step 3: Skinless vs Skin-on
  // Audit 16 déc. 2026 (5.C1) : même seau « Non précisé » (« unknown ») que pour l'os.
  if (!selections.skinStyle && meatQuestionsAllowed) {
    const counts = countBy((c) => c.skinStyle);
    if (counts.size >= 2 || (counts.get("skinless") && counts.get("skinless")! < currentItems.length)) {
      const options: RefinementFacetOption[] = [];
      if (counts.get("skinless")) {
        options.push({ value: "skinless", emoji: "✨", label: "Sans peau", count: counts.get("skinless")! });
      }
      if (counts.get("skin_on")) {
        options.push({ value: "skin_on", emoji: "🍗", label: "Avec peau", count: counts.get("skin_on")! });
      }
      if (counts.get("unknown")) {
        options.push({ value: "unknown", emoji: "❔", label: "Non précisé", count: counts.get("unknown")! });
      }
      if (options.length >= 1) {
        steps.push({
          key: "skinStyle",
          question: "Peau ?",
          options,
        });
      }
    }
  }

  // Dairy styles (Salted/Unsalted, Block/Shredded/Lactose-free)
  if (!selections.dairyStyle) {
    const counts = countBy((c) => c.dairyStyle);
    if (counts.size >= 2) {
      const meta: Record<string, { emoji: string; label: string }> = {
        salted: { emoji: "🧂", label: "Salé" },
        unsalted: { emoji: "🧈", label: "Non salé" },
        block: { emoji: "🧀", label: "En bloc / brique" },
        shredded: { emoji: "🧀", label: "Râpé" },
        slices: { emoji: "🥪", label: "En tranches" },
        lactose_free: { emoji: "🥛", label: "Sans lactose" },
      };
      steps.push({
        key: "dairyStyle",
        question: "Quel format laitier / fromage ?",
        options: Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([value, count]) => ({
            value,
            emoji: meta[value]?.emoji ?? "🧀",
            label: meta[value]?.label ?? value,
            count,
          })),
      });
    }
  }

  // Beef lean level
  if (!selections.beefLean) {
    const counts = countBy((c) => c.beefLean);
    if (counts.size >= 2) {
      const meta: Record<string, { emoji: string; label: string }> = {
        extra_lean: { emoji: "🥩", label: "Extra-maigre" },
        lean: { emoji: "🥩", label: "Maigre" },
        medium: { emoji: "🥩", label: "Mi-maigre" },
        regular: { emoji: "🥩", label: "Régulier" },
        unspecified: { emoji: "❔", label: "Non précisé" },
      };
      steps.push({
        key: "beefLean",
        question: "Teneur en gras ?",
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          emoji: meta[value]?.emoji ?? "🥩",
          label: meta[value]?.label ?? value,
          count,
        })),
      });
    }
  }

  // Coffee form
  if (!selections.coffeeForm) {
    const counts = countBy((c) => c.coffeeForm);
    if (counts.size >= 2) {
      const meta: Record<string, { emoji: string; label: string }> = {
        beans: { emoji: "🫘", label: "En grains" },
        ground: { emoji: "☕", label: "Moulu" },
        pods: { emoji: "🧋", label: "Capsules / K-Cup" },
        instant: { emoji: "⚡", label: "Instantané" },
      };
      steps.push({
        key: "coffeeForm",
        question: "Type de café ?",
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          emoji: meta[value]?.emoji ?? "☕",
          label: meta[value]?.label ?? value,
          count,
        })),
      });
    }
  }

  // Produce form (Fresh vs Frozen vs Canned)
  if (!selections.produceForm) {
    const counts = countBy((c) => c.produceForm);
    if (counts.size >= 2) {
      const meta: Record<string, { emoji: string; label: string }> = {
        fresh: { emoji: "🌱", label: "Frais" },
        frozen: { emoji: "❄️", label: "Surgelé" },
        canned: { emoji: "🥫", label: "En conserve" },
      };
      steps.push({
        key: "produceForm",
        question: "Frais, surgelé ou en conserve ?",
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          emoji: meta[value]?.emoji ?? "🥦",
          label: meta[value]?.label ?? value,
          count,
        })),
      });
    }
  }

  // Pricing mode (Au poids vs Emballage fixe) — super helpful when comparing $/lb vs boxed items!
  if (!selections.pricingMode) {
    const counts = countBy((c) => c.pricingMode);
    if (counts.size >= 2) {
      steps.push({
        key: "pricingMode",
        question: "Mode de tarification ?",
        options: [
          {
            value: "per_weight",
            emoji: "⚖️",
            label: "Au poids ($/lb ou /kg)",
            count: counts.get("per_weight") ?? 0,
          },
          {
            value: "fixed_pack",
            emoji: "📦",
            label: "À l'emballage / unité",
            count: counts.get("fixed_pack") ?? 0,
          },
        ].filter((o) => o.count > 0),
      });
    }
  }

  return steps;
}

/**
 * Checks whether a search result truly matches the intent of the query
 * (e.g. searching "poitrine de poulet" shouldn't include dog treats, broth, or unrelated items).
 */
function startsAWord(hay: string, token: string): boolean {
  if (!token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // « Mc » colle à la marque : « McCafé » reste du café.
  return new RegExp(`(?:^|[^a-z0-9]|\\bmc)${escaped}`).test(hay);
}

export function isStrictlyRelevantToQuery(item: FlyerItem, query: string): boolean {
  const qNorm = normText(query).trim();
  if (!qNorm) return true;
  const hay = normText(`${item.name} ${item.description ?? ""}`);

  // Always exclude pet food unless the user explicitly searched for pet food
  const isPetQuery = /\b(chat|chien|litiere|croquettes pour|pet|cat|dog)\b/.test(qNorm);
  if (!isPetQuery && /\b(pour chats|pour chiens|nourriture pour chat|nourriture pour chien|friskies|whiskas|purina|cesar|pedigree)\b/.test(hay)) {
    return false;
  }

  // Extract meaningful words from query
  const qTokens = qNorm
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["les", "des", "pour", "avec", "sans"].includes(w));

  if (qTokens.length === 0) return true;
  // Audit déc. 2026 : le mot cherché doit COMMENCER un mot du nom (« eau » → « eau », « eaux »),
  // jamais se cacher au milieu (« couteaux », « escabeau », « gâteau », « bateau »).
  const matched = qTokens.filter((t) => startsAWord(hay, t) || startsAWord(hay, t.replace(/s$/, "")));
  // Require at least half (rounded up) of meaningful query words to appear
  return matched.length >= Math.ceil(qTokens.length * 0.6);
}
