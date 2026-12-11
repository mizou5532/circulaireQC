import { isNonFoodProductOrStore, isNonFoodQuery } from "./food-guard";
import { normalizeSearchText } from "./pricing";
import { classifyProductIdentity, type ProductFamily, type ProductIdentity } from "./product-matcher";
import { isStrictlyRelevantToQuery as matchesQueryTokens } from "./search-taxonomy";
import type { FlyerItem } from "./types";

/**
 * V3.5 (P0-3) — Pertinence « intention de recherche » partagée par le Comparateur (Précision stricte),
 * le Planificateur, les alertes de Favoris et les outils IA.
 *
 * Une recherche d'un seul mot (« beurre », « poulet », « pain », « lait », « café ») ne se contente
 * plus d'une sous-chaîne : l'article doit appartenir à la bonne famille alimentaire
 * (`product-matcher.ts`), et jamais à un article non alimentaire (`food-guard.ts`).
 */

type RelevanceItem = Pick<FlyerItem, "name" | "price" | "unitInfo" | "aisle"> &
  Partial<Pick<FlyerItem, "description" | "merchant" | "brand" | "saleStory" | "postPriceText" | "isRebateOnly">>;

interface QueryIntent {
  id: string;
  test: RegExp;
  families: ProductFamily[];
  /** Mot obligatoire dans le titre (ex. « cheddar » : exclut « bocconcini OU gouda »). */
  requires?: RegExp;
  /** Mots interdits dans le titre / la description (ex. « lait de beurre » pour « lait »). */
  excludes?: RegExp;
  /** Accepte un article classé « other » s'il respecte ce garde-fou (ex. poulet BBQ rôti au rayon viandes). */
  allowOther?: (titleNorm: string, identity: ProductIdentity) => boolean;
  /**
   * Audit déc. 2026 (§5.2) : écarte tout produit qui contient du porc (« côtes levées OU ailes de poulet »,
   * « shao mai poulet/porc », « duo haché porc et bœuf ») des recherches de viande pure.
   */
  noPork?: boolean;
  /**
   * Audit déc. 2026 (§7.4) : recherches Flipp à faire EN PLUS de la requête. La recherche Flipp « lait »
   * ne renvoie pas les laits Natrel finement filtré ni PurFiltre (ils sortent avec « milk »).
   */
  extraSearches?: string[];
}

const CHICKEN_FAMILIES: ProductFamily[] = [
  "chicken_breaded_frozen",
  "chicken_wings",
  "chicken_breast_raw",
  "chicken_dark_raw",
  "chicken_whole_raw",
  "chicken_deli",
];

const CHEESE_FAMILIES: ProductFamily[] = [
  "block_cheese",
  "shredded_cheese",
  "cream_cheese",
  "sliced_cheese",
  // Audit déc. 2026 (§5.1) : Cheez Whiz et fromages fondus à tartiner ont leur propre famille.
  "processed_cheese",
];

const QUERY_INTENTS: QueryIntent[] = [
  { id: "butter", test: /^beurres?(?: laitiers?| sale| non sale| doux)?$/, families: ["dairy_butter"] },
  { id: "peanut_butter", test: /^beurres? d'?arachides?$/, families: ["peanut_butter"] },
  { id: "margarine", test: /^margarines?$/, families: ["margarine"] },
  {
    id: "milk",
    test: /^lait(?: (?:2 ?%?|1 ?%?|3[.,]25 ?%?|ecreme|entier|partiellement ecreme))?$/,
    families: ["milk_dairy"],
    // Audit 11 déc. 2026 (I9) : le lait glacé est un dessert, pas du lait.
    excludes: /\b(lait de beurre|babeurre|buttermilk|lait's go|lait glace|laits glaces|creme glacee|ice milk)\b/,
    extraSearches: ["milk", "lait finement filtre", "lait purfiltre"],
  },
  {
    id: "bread",
    test: /^pains?(?: tranches?| blanc| ble entier| de mie)?$/,
    families: ["bread_sliced"],
    allowOther: (t, id) =>
      id.aisle === "Boulangerie" && /\bpains?\b/.test(t) && !/\b(viande|savon|suif|chapelure)\b/.test(t),
  },
  {
    id: "coffee",
    test: /^cafes?(?: moulu| en grains| instantane)?$/,
    families: ["coffee_ground_beans", "coffee_pods", "coffee_instant"],
    // Audit 11 déc. 2026 (I8) : « café instantané 3 en 1 Nescafé OU gruau » n'est pas du café à comparer.
    excludes: /\b(gruau|oatmeal|avoine|3 en 1|3-en-1|3 in 1|3-in-1)\b/,
    // Audit déc. 2026 : les boissons au café prêtes à boire ne sont plus du « café moulu » pour les
    // comparaisons, mais restent trouvables avec la recherche « café ».
    allowOther: (t) => /\bcafes?\b/.test(t) && /\b(boissons?|drinks?|frappuccinos?|lattes?|iced coffee)\b/.test(t),
  },
  {
    id: "chicken",
    test: /^poulets?$/,
    families: CHICKEN_FAMILIES,
    noPork: true,
    allowOther: (t, id) =>
      id.aisle === "Viandes & poissons" &&
      /\b(poulets?|chicken)\b/.test(t) &&
      !/\b(soupe|bouillon|sandwich|sous-marin|sauce|assaisonnement|plumeur|pizza|repas)\b/.test(t),
  },
  {
    id: "chicken_breast",
    test: /^poitrines? de poulet$/,
    families: ["chicken_breast_raw", "chicken_breaded_frozen", "chicken_deli"],
    noPork: true,
  },
  {
    id: "chicken_breaded",
    test: /^(?:pepites?|croquettes?|languettes?|lanieres?|popcorn)(?: (?:ou (?:pepites?|croquettes?|languettes?|lanieres?|burgers?) )*(?:de )?poulet(?: pane| panee| panes| panees| surgele| surgelee| surgeles)?)?$/,
    families: ["chicken_breaded_frozen"],
    noPork: true,
  },
  { id: "chicken_wings", test: /^ailes? de poulet$/, families: ["chicken_wings"], noPork: true },
  { id: "eggs", test: /^oeufs?$/, families: ["eggs"] },
  {
    id: "cheese",
    test: /^fromages?$/,
    families: CHEESE_FAMILIES,
    allowOther: (t, id) => id.aisle === "Produits laitiers & œufs" && /\bfromages?\b/.test(t),
  },
  // « fromage cheddar » vise le cheddar en bloc / râpé (pas les « produits de fromage fondu » tranchés)
  { id: "cheddar", test: /^(?:fromage )?cheddar(?: fort| doux| mi-fort| marbre)?$/, families: ["block_cheese", "shredded_cheese"], requires: /\bcheddar\b/ },
  { id: "ground_beef", test: /^boeuf hache$/, families: ["ground_beef"], noPork: true },
  { id: "bacon", test: /^bacon$/, families: ["bacon"] },
  { id: "salmon", test: /^saumons?$/, families: ["salmon_fresh", "salmon_smoked"] },
  { id: "yogurt", test: /^yog(?:ou|h)?urts?$/, families: ["yogurt"] },
  { id: "orange_juice", test: /^jus d'?oranges?$/, families: ["orange_juice"] },
  { id: "olive_oil", test: /^huile d'?olive$/, families: ["olive_oil"] },
  { id: "pasta", test: /^pates(?: alimentaires)?$/, families: ["dry_pasta"] },
  { id: "crackers", test: /^craquelins?$/, families: ["crackers_buttery", "crackers_wholegrain", "crackers_other"] },
  { id: "strawberries", test: /^fraises?$/, families: ["strawberries_fresh"] },
  { id: "toilet_paper", test: /^papier hygienique$/, families: ["toilet_paper"] },
  { id: "red_bull", test: /^red\s*bull$/, families: ["energy_drink"], requires: /\bred\s*bull\b/ },
  {
    id: "monster",
    test: /^monster(?:\s+energy)?$/,
    families: ["energy_drink"],
    requires: /\bmonster\b/,
    excludes: /\b(monster\s+jam|monster\s+high|vehicules?|echelle|tubbz|figurines?)\b/,
  },
  { id: "guru", test: /^guru$/, families: ["energy_drink"], requires: /\bguru\b/ },
  { id: "celsius", test: /^celsius$/, families: ["energy_drink"], requires: /\bcelsius\b/ },
  { id: "pepsi", test: /^pepsi$/, families: ["soft_drink"], requires: /\bpepsi\b/ },
  { id: "coca_cola", test: /^coca[\s-]*cola$|^coke$/, families: ["soft_drink"], requires: /\b(coca|coke)\b/ },
  { id: "energy_drink", test: /^boissons? energisantes?$/, families: ["energy_drink"] },
  { id: "sparkling_water", test: /^eau petillante$/, families: ["sparkling_water"] },
  { id: "soft_drink", test: /^boissons? gazeuses?$/, families: ["soft_drink"] },
];

/** Recherches Flipp complémentaires d'une requête à intention connue (vide sinon). */
export function intentExtraSearches(query: string): string[] {
  return detectQueryIntent(query)?.extraSearches ?? [];
}

export function detectQueryIntent(query: string): QueryIntent | null {
  const q = normalizeSearchText(query).replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  if (!q) return null;
  return QUERY_INTENTS.find((intent) => intent.test.test(q)) ?? null;
}

/**
 * Détection « souple » pour les incontournables du Planificateur et les alertes de prix :
 * « poulet halal » → poulet, « Beurre 454 g » → beurre, « fromage cheddar » → fromage,
 * « Lait 2 L / 4 L » → lait. Retire formats, quantités et qualificatifs avant de chercher l'intention.
 */
export function detectQueryIntentLoose(query: string): QueryIntent | null {
  const exact = detectQueryIntent(query);
  if (exact) return exact;
  const stripped = normalizeSearchText(query)
    .replace(/[’]/g, "'")
    .replace(/\(.*?\)/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:%|kg|g|ml|l|lb|lbs|un\.?|oz)?(?=\s|$|\/)/g, " ")
    .replace(/\b(halal|frais|fraiche|fraiches|bio|biologique|format|familial|paquet|sac|de la semaine|ou)\b/g, " ")
    .replace(/[/,+]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return null;
  const byStripped = detectQueryIntent(stripped);
  if (byStripped) return byStripped;
  const firstWord = stripped.split(" ")[0];
  return firstWord ? detectQueryIntent(firstWord) : null;
}

function identityOf(item: RelevanceItem): ProductIdentity {
  return classifyProductIdentity({
    name: item.name,
    brand: item.brand ?? null,
    description: item.description ?? null,
    saleStory: item.saleStory ?? null,
    postPriceText: item.postPriceText ?? null,
    price: item.price,
    unitInfo: item.unitInfo ?? null,
    aisle: item.aisle,
    isRebateOnly: item.isRebateOnly,
    merchant: item.merchant ?? null,
  });
}

/**
 * Garde par défaut (toujours active) : écarte les articles non alimentaires et les bannières
 * non alimentaires, SAUF si l'utilisateur cherche lui-même un article non alimentaire.
 */
export function passesFoodGuard(item: RelevanceItem, query: string): boolean {
  if (isNonFoodQuery(query)) return true;
  return !isNonFoodProductOrStore({
    name: item.name,
    description: item.description ?? null,
    merchant: item.merchant ?? null,
  });
}

/** Correspondance à l'intention alimentaire de la requête (famille stricte). */
export function matchesQueryIntent(
  item: RelevanceItem,
  query: string,
  options: { loose?: boolean } = {}
): boolean {
  const intent = options.loose ? detectQueryIntentLoose(query) : detectQueryIntent(query);
  if (!intent) return true;
  if (intent.requires && !intent.requires.test(normalizeSearchText(item.name))) return false;
  if (intent.excludes && intent.excludes.test(normalizeSearchText(`${item.name} ${item.description ?? ""}`))) {
    return false;
  }
  const identity = identityOf(item);
  if (intent.noPork && identity.containsPork) return false;
  // Un lot « A OU B » reste trouvable par une recherche sur A comme sur B (`lotFamilies` = [family]
  // pour un produit simple) ; c'est la fiche qui refuse de le comparer à un produit simple.
  if (intent.families.some((f) => identity.lotFamilies.includes(f))) return true;
  if (identity.family === "other" && intent.allowOther) {
    return intent.allowOther(normalizeSearchText(item.name), identity);
  }
  return false;
}

/**
 * Mode « Précision stricte ON » : mots-clés + garde non alimentaire + intention de famille.
 * (« beurre » → beurre laitier seulement : ni babeurre, ni beurre à l'ail, ni Revlon, ni guitare.)
 */
export function isStrictlyRelevantToQuery(item: RelevanceItem, query: string): boolean {
  if (!passesFoodGuard(item, query)) return false;
  // Audit déc. 2026 (§7.1) : « agneau halal » = « agneau » + badge 🌙 Halal (le mot n'est pas
  // toujours dans le nom : « Gigot d'agneau » Adonis est badgé Halal).
  const halalBase = halalAttributeBaseQuery(query);
  if (halalBase) {
    return ((item as { dietaryTags?: string[] | null }).dietaryTags ?? []).includes("halal") && isStrictlyRelevantToQuery(item, halalBase);
  }
  // Requête à intention connue : la famille suffit (titres Flipp anglais « Fresh chicken drumstick »).
  if (detectQueryIntent(query)) return matchesQueryIntent(item, query);
  return matchesQueryTokens(item as FlyerItem, query);
}

/**
 * Audit déc. 2026 (§7.1) — « halal » tapé dans une recherche = le filtre 🌙 Halal. Flipp ne trouve que
 * les offres dont le NOM contient « halal » ; le bœuf haché Adonis porte le badge sans le mot.
 * Renvoie la recherche sans « halal » (à faire en plus de la recherche telle quelle), ou `null`.
 */
export function halalAttributeBaseQuery(query: string): string | null {
  if (!/\bhalal\b/i.test(query)) return null;
  const base = query.replace(/\bhalal\b/gi, " ").replace(/\s+/g, " ").trim();
  return base.length >= 2 ? base : null;
}

/** Résultats d'une recherche « … halal » : seulement les offres badgées 🌙 Halal, sans doublon. */
export function keepHalalBadged<T extends { id: number; flyerId: number; dietaryTags?: string[] | null }>(
  batches: T[][]
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of batches.flat()) {
    const key = `${it.flyerId}:${it.id}`;
    if (seen.has(key) || !(it.dietaryTags ?? []).includes("halal")) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}
