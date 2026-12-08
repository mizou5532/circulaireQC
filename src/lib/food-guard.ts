import { normalizeSearchText } from "./pricing";

/**
 * V3.5 (P0-3) — Garde centrale « non alimentaire » de CirculaireQC.
 *
 * Problème corrigé : une recherche d'un seul mot (« beurre », « poulet », « pain », « lait », « café »)
 * laissait passer du rouge à lèvres Revlon, une guitare Gibson « crème au beurre », un plumeur de poulets,
 * du pain de suif pour oiseaux ou des gobelets en papier — qui polluaient ensuite le comparateur,
 * la fiche produit (médianes), le Planificateur et les alertes de prix.
 *
 * Ce module ne dépend QUE de `pricing.ts` (aucun cycle d'import) et sert de source unique à
 * `product-matcher.ts`, `pricing.ts` (inférence 454 g), `/api/planner`, `/api/deals`,
 * `FavoritesView`, `CompareView` et `ai-tools.ts`.
 */

/** Bannières dont les circulaires ne sont PAS des épiceries (quincaillerie, musique, électronique, restos…). */
const NON_FOOD_MERCHANT_PATTERNS: RegExp[] = [
  /\bhome hardware\b/,
  /\bprincess auto\b/,
  /\blong (?:&|and|et) mcquade\b/,
  /\brona\b/,
  /\bhome depot\b/,
  /\breno[\s-]?depot\b/,
  /\bbest buy\b/,
  /\bbureau en gros\b/,
  /\bstaples\b/,
  /\bcanadian tire\b/,
  /\bcanac\b/,
  /\bbmr\b/,
  /\bpatrick morin\b/,
  /\bsports? experts?\b/,
  /\bsail\b/,
  /\btoys\s*"?r"?\s*us\b/,
  /\bstructube\b/,
  /\blinen chest\b/,
  /\bbouclair\b/,
  /\bl'?equipeur\b/,
  /\bmark'?s\b/,
  /\bmichaels\b/,
  /\beb games\b/,
  /\bgamestop\b/,
  /\bpeavey mart\b/,
  /\bla source\b/,
  /\bthe source\b/,
  /\bvisions\b/,
  /\bbrault\b/,
  /\bleon'?s\b/,
  /\bthe brick\b/,
  /\bikea\b/,
  /\bpartsource\b/,
  /\bnapa\b/,
  /\bpet ?smart\b/,
  /\bmondou\b/,
  // Restauration rapide (circulaires de coupons resto, jamais des prix d'épicerie)
  /\bsubway\b/,
  /\bmcdonald'?s?\b/,
  /\btim hortons\b/,
  /\ba ?& ?w\b/,
  /\bpizza hut\b/,
  /\bdomino'?s\b/,
  /\bbenny\b/,
  /\bmary brown'?s\b/,
  /\bkfc\b/,
  /\bburger king\b/,
  /\bharvey'?s\b/,
  /\bdairy queen\b/,
];

/** Mots qui trahissent un article non alimentaire, même vendu en pharmacie ou en épicerie. */
const NON_FOOD_PRODUCT_RE = new RegExp(
  [
    // Cosmétiques & soins
    "revlon",
    "rimmel",
    "maybelline",
    "l'?oreal",
    "covergirl",
    "neutrogena",
    "nivea",
    "st\\.? ?ives",
    "aveeno",
    "olay",
    "garnier",
    "burt'?s bees",
    "vaseline",
    "jergens",
    "cetaphil",
    "a levres",
    "rouge a levres",
    "lipstick",
    "baume",
    "lotions?",
    "creme (?:pour les mains|hydratante|pour le corps|de jour|de nuit)",
    "karite",
    "savons?",
    "pains? de savon",
    "shampo?o?ings?",
    "shampoo",
    "revitalisant",
    "gel douche",
    "nettoyant (?:pour le visage|visage)",
    "deodorants?",
    "antisudorifique",
    "maquillage",
    "mascara",
    "vernis",
    "exfoliant",
    "dentifrice",
    "rince[\\s-]?bouche",
    "cosmetiques?",
    "corps et visage",
    // Musique, électronique, outils
    "guitares?",
    "les paul",
    "gibson",
    "fender",
    "ampli(?:ficateur)?s?",
    "ukulele",
    "televiseurs?",
    "ecouteurs",
    "perceuses?",
    "tournevis",
    "scies?",
    "chaines? zinguees?",
    "zinguee?s?",
    "cadenas",
    "rallonges?",
    "ampoules?",
    // Ferme, oiseaux, animaux
    "plumeurs?",
    "plumeuse",
    "suif",
    "pour oiseaux",
    "graines? (?:pour|d'?oiseaux)",
    "mangeoires?",
    "abreuvoirs?",
    "poulaillers?",
    "couveuses?",
    "moulee",
    "aliments? pour (?:poulets?|poules?|volailles?|betail|chevaux|lapins?|oiseaux)",
    "nourriture pour (?:chats?|chiens?|oiseaux|animaux|poissons|rongeurs)",
    "pour chats?",
    "pour chiens?",
    "litiere",
    // Vaisselle, appareils, jetables
    "gobelets?",
    "tasses? (?:en papier|jetables?|isothermes?)",
    "assiettes? (?:en papier|jetables?)",
    "ustensiles",
    // Audit déc. 2026 : vaisselle à vin ou à bière (Stokes « Verres à vin » comparé à du vin).
    "verres? a (?:vin|biere|eau|cocktails?|martini|whisky|scotch|cognac|champagne|gin)",
    "flutes? a champagne",
    "wine glass(?:es)?",
    "tire[\\s-]?bouchons?",
    "carafes? a (?:decanter|vin)",
    "decanteurs?",
    "cafetieres?",
    "moulins? a (?:cafe|epices|poivre)",
    "machines? a (?:cafe|espresso|pain|glacons)",
    "friteuses?",
    "poeles? (?:a frire|antiadhesives?|en fonte|en acier|de cuisson|de \\d+)",
    "chaudrons?",
    "mijoteuses?",
    "grille[\\s-]?pain",
    "robots? culinaires?",
    "melangeurs?",
    "bouilloires?",
    "batteries? de cuisine",
    "contenants? (?:alimentaires|hermetiques)",
    "sacs? a (?:ordures|dechets)",
    // Vêtements, jouets, déco
    "chaussettes",
    "pyjamas?",
    "t-shirts?",
    "chandails?",
    "manteaux?",
    "tuques?",
    "lego",
    "duplo",
    "play[\\s-]?doh",
    "pate a modeler",
    "jouets?",
    // Audit déc. 2026 (§7.4) : œufs-jouets (« œuf mystère Minions par Tubbz », œuf interactif Yoshi…)
    "oeufs? (?:mysteres?|surprises?|interactifs?)",
    "tubbz",
    // Audit déc. 2026 (hors rapport) : figurines « Pop! » de Walmart dans les Vedettes « alimentaire seulement »
    // (« figurines en chocolat » restent de la nourriture).
    "figurines?(?! (?:en|de|au) chocolat)",
    "funko",
    "jeux? de societe",
    "poupees?",
    "peluches?",
    "casse[\\s-]?tetes?",
    "hot wheels",
    "barbie",
    "nerf",
    "bougies?",
    "chandelles?",
    "terreau",
    "engrais",
  ]
    .map((w) => `\\b${w}\\b`)
    .join("|")
);

/** Requêtes qui visent explicitement un produit non alimentaire / maison (ne pas filtrer). */
const NON_FOOD_QUERY_RE =
  /\b(papier|essuie|detergent|lessive|savon|shampo|dentifrice|couches?|mouchoirs?|nettoyant|deodorant|lotion|creme pour|maquillage|litiere|chats?|chiens?|oiseaux|guitare|outil|gobelet|cafetiere|moulin|friteuse|poele|jouet|lego|vetement|pharmacie|vitamine|medicament|batterie|pile|verres? a|flutes?|tire[\s-]?bouchons?|carafes?|vaisselle)\b/;

export interface FoodGuardInput {
  name: string;
  description?: string | null;
  merchant?: string | null;
  saleStory?: string | null;
}

export function isNonFoodMerchant(merchant: string | null | undefined): boolean {
  if (!merchant) return false;
  const m = normalizeSearchText(merchant);
  return NON_FOOD_MERCHANT_PATTERNS.some((re) => re.test(m));
}

export function isNonFoodProductText(...parts: Array<string | null | undefined>): boolean {
  const t = normalizeSearchText(parts.filter(Boolean).join(" "));
  if (!t) return false;
  return NON_FOOD_PRODUCT_RE.test(t);
}

/** `true` si l'article OU sa bannière n'est clairement pas de l'alimentation. */
export function isNonFoodProductOrStore(item: FoodGuardInput): boolean {
  return isNonFoodMerchant(item.merchant) || isNonFoodProductText(item.name, item.description);
}

export function isNonFoodQuery(query: string): boolean {
  return NON_FOOD_QUERY_RE.test(normalizeSearchText(query));
}
