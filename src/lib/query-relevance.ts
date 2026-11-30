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
  /** Accepte un article classé « other » s'il respecte ce garde-fou (ex. poulet BBQ rôti au rayon viandes). */
  allowOther?: (titleNorm: string, identity: ProductIdentity) => boolean;
}

const CHICKEN_FAMILIES: ProductFamily[] = [
  "chicken_breaded_frozen",
  "chicken_wings",
  "chicken_breast_raw",
  "chicken_dark_raw",
  "chicken_whole_raw",
  "chicken_deli",
];

const CHEESE_FAMILIES: ProductFamily[] = ["block_cheese", "shredded_cheese", "cream_cheese", "sliced_cheese"];

const QUERY_INTENTS: QueryIntent[] = [
  { id: "butter", test: /^beurres?(?: laitiers?| sale| non sale| doux)?$/, families: ["dairy_butter"] },
  { id: "peanut_butter", test: /^beurres? d'?arachides?$/, families: ["peanut_butter"] },
  { id: "margarine", test: /^margarines?$/, families: ["margarine"] },
  {
    id: "milk",
    test: /^lait(?: (?:2 ?%?|1 ?%?|3[.,]25 ?%?|ecreme|entier|partiellement ecreme))?$/,
    families: ["milk_dairy"],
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
  },
  {
    id: "chicken",
    test: /^poulets?$/,
    families: CHICKEN_FAMILIES,
    allowOther: (t, id) =>
      id.aisle === "Viandes & poissons" &&
      /\bpoulets?\b/.test(t) &&
      !/\b(soupe|bouillon|sandwich|sous-marin|sauce|assaisonnement|plumeur|pizza|repas)\b/.test(t),
  },
  { id: "chicken_breast", test: /^poitrines? de poulet$/, families: ["chicken_breast_raw", "chicken_breaded_frozen", "chicken_deli"] },
  { id: "chicken_wings", test: /^ailes? de poulet$/, families: ["chicken_wings"] },
  { id: "eggs", test: /^oeufs?$/, families: ["eggs"] },
  {
    id: "cheese",
    test: /^fromages?$/,
    families: CHEESE_FAMILIES,
    allowOther: (t, id) => id.aisle === "Produits laitiers & œufs" && /\bfromages?\b/.test(t),
  },
  { id: "ground_beef", test: /^boeuf hache$/, families: ["ground_beef"] },
  { id: "bacon", test: /^bacon$/, families: ["bacon"] },
  { id: "salmon", test: /^saumons?$/, families: ["salmon_fresh", "salmon_smoked"] },
  { id: "yogurt", test: /^yog(?:ou|h)?urts?$/, families: ["yogurt"] },
  { id: "orange_juice", test: /^jus d'?oranges?$/, families: ["orange_juice"] },
  { id: "olive_oil", test: /^huile d'?olive$/, families: ["olive_oil"] },
  { id: "pasta", test: /^pates(?: alimentaires)?$/, families: ["dry_pasta"] },
  { id: "crackers", test: /^craquelins?$/, families: ["crackers_buttery", "crackers_wholegrain", "crackers_other"] },
  { id: "strawberries", test: /^fraises?$/, families: ["strawberries_fresh"] },
  { id: "toilet_paper", test: /^papier hygienique$/, families: ["toilet_paper"] },
];

export function detectQueryIntent(query: string): QueryIntent | null {
  const q = normalizeSearchText(query).replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  if (!q) return null;
  return QUERY_INTENTS.find((intent) => intent.test.test(q)) ?? null;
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
export function matchesQueryIntent(item: RelevanceItem, query: string): boolean {
  const intent = detectQueryIntent(query);
  if (!intent) return true;
  const identity = identityOf(item);
  if (intent.families.includes(identity.family)) return true;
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
  if (!matchesQueryTokens(item as FlyerItem, query)) return false;
  return matchesQueryIntent(item, query);
}
