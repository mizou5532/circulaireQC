import { classifyAisle, normalizeSearchText } from "./pricing";
import { isNonFoodMerchant, isNonFoodProductText } from "./food-guard";
import { classifyItemAttributes, type PrepForm } from "./search-taxonomy";
import type { FlyerItem, GroceryAisle, NormalizedUnitInfo } from "./types";

export interface DetectedBrand {
  key: string;
  label: string;
}

export type ProductFamily =
  | "dairy_butter"
  | "flavored_butter"
  | "vegan_butter"
  | "margarine"
  | "peanut_butter"
  | "nut_or_fruit_butter"
  | "chicken_breaded_frozen"
  | "chicken_wings"
  | "chicken_breast_raw"
  | "chicken_dark_raw"
  | "chicken_whole_raw"
  | "chicken_deli"
  | "ground_beef"
  | "beef_steak_roast"
  | "bacon"
  | "salmon_fresh"
  | "salmon_smoked"
  | "orange_juice"
  | "apple_juice"
  | "cranberry_juice"
  | "lemonade_drink"
  | "block_cheese"
  | "shredded_cheese"
  | "cream_cheese"
  | "sliced_cheese"
  | "eggs"
  | "milk_dairy"
  | "plant_milk"
  | "yogurt"
  | "olive_oil"
  | "vegetable_oil"
  | "coffee_ground_beans"
  | "coffee_pods"
  | "coffee_instant"
  | "dry_pasta"
  | "pasta_sauce"
  | "frozen_pizza"
  | "ice_cream"
  | "bread_sliced"
  | "crackers_buttery"
  | "crackers_wholegrain"
  | "crackers_other"
  | "toilet_paper"
  | "paper_towels"
  | "laundry_detergent"
  | "strawberries_fresh"
  | "blueberries_fresh"
  | "raspberries_fresh"
  | "apples_fresh"
  | "bananas_fresh"
  | "potatoes_fresh"
  | "tomatoes_fresh"
  | "avocados_fresh"
  | "energy_drink"
  | "soft_drink"
  | "sparkling_water"
  | "bottled_water"
  | "sports_drink"
  | "chips_snacks"
  | "chocolate_candy"
  | "cookies_biscuits"
  | "cereal_breakfast"
  | "pork_fresh"
  | "seafood_shrimp"
  | "deli_meats"
  | "condiments_sauces"
  | "canned_soup_beans"
  | "canned_fish"
  | "canned_legumes"
  | "flour"
  | "ice_cream_novelty"
  | "processed_cheese"
  | "ground_meat_mix"
  | "plant_based_protein"
  | "rice_grains"
  | "frozen_meals"
  | "jam_spreads"
  | "non_food"
  | "other";

export interface ProductIdentity {
  family: ProductFamily;
  familyLabel: string | null;
  prepForm: PrepForm;
  isOrganic: boolean;
  isFlavoredOrSpecialty: boolean;
  pricingBasis: "per_weight" | "fixed_pack";
  aisle: GroceryAisle;
  brand: DetectedBrand | null;
  /**
   * Audit déc. 2026 (§5.1) : offre « A OU B » dont les choix sont de natures différentes
   * (« œufs Burnbrae OU lait Neilson 1 L », « miel OU café »). `family` est alors celle du produit
   * vedette (le premier nommé) ; `lotFamilies` liste toutes les natures du lot.
   */
  isMixedLot: boolean;
  lotFamilies: ProductFamily[];
  /**
   * Audit déc. 2026 (§5.1) : sorte précise dans la famille (fromage : raclette, feta, ricotta… ;
   * farine : blé, maïs, manioc… ; fruits de mer : crevette, poisson…). Vide quand la famille n'en a pas.
   */
  kinds: string[];
  /** Audit déc. 2026 (§5.2) : le produit contient du porc (mélange haché, côtes levées, shao mai…). */
  containsPork: boolean;
}

export interface ProductMatchInput {
  name: string;
  brand?: string | null;
  description?: string | null;
  saleStory?: string | null;
  postPriceText?: string | null;
  price: number | null;
  unitInfo?: NormalizedUnitInfo | null;
  aisle?: GroceryAisle;
  isRebateOnly?: boolean;
  /** Bannière (facultatif) : une quincaillerie / un resto ne vend jamais un aliment comparable. */
  merchant?: string | null;
}

export interface ProductMatchResult {
  compatible: boolean;
  score: number;
  isSameBrand: boolean;
  isExactMatch: boolean;
  formatDiffers: boolean;
  reason: string;
}

const FAMILY_META: Record<ProductFamily, { label: string | null; queries: string[] }> = {
  dairy_butter: { label: "Beurre laitier", queries: ["beurre"] },
  flavored_butter: { label: "Beurre à l'ail / aromatisé", queries: ["beurre ail"] },
  vegan_butter: { label: "Beurre végétal", queries: ["beurre vegetal"] },
  margarine: { label: "Margarine", queries: ["margarine"] },
  peanut_butter: { label: "Beurre d'arachide", queries: ["beurre arachide"] },
  nut_or_fruit_butter: { label: "Beurre de noix / tartinade", queries: ["beurre amande"] },
  chicken_breaded_frozen: {
    label: "Poulet pané / pépites / lanières surgelées",
    queries: ["pepites poulet", "lanieres poulet pane"],
  },
  chicken_wings: { label: "Ailes de poulet", queries: ["ailes de poulet"] },
  chicken_breast_raw: { label: "Poitrine de poulet fraîche", queries: ["poitrine de poulet"] },
  chicken_dark_raw: { label: "Cuisses / pilons de poulet", queries: ["cuisses poulet"] },
  chicken_whole_raw: { label: "Poulet entier frais", queries: ["poulet entier"] },
  chicken_deli: { label: "Poulet charcuterie / tranché", queries: ["poitrine poulet tranche"] },
  ground_beef: { label: "Bœuf haché", queries: ["boeuf hache"] },
  beef_steak_roast: { label: "Bœuf (steak / rôti)", queries: ["bifteck boeuf"] },
  bacon: { label: "Bacon tranché", queries: ["bacon"] },
  salmon_fresh: { label: "Saumon frais / surgelé", queries: ["filet saumon"] },
  salmon_smoked: { label: "Saumon fumé", queries: ["saumon fume"] },
  orange_juice: { label: "Jus d'orange / réfrigéré", queries: ["jus orange", "jus refrigere"] },
  apple_juice: { label: "Jus de pomme", queries: ["jus pomme"] },
  cranberry_juice: { label: "Jus de canneberge", queries: ["jus canneberge"] },
  lemonade_drink: { label: "Limonade / boisson aux fruits", queries: ["limonade"] },
  block_cheese: { label: "Fromage en bloc", queries: ["fromage cheddar"] },
  shredded_cheese: { label: "Fromage râpé", queries: ["fromage rape"] },
  cream_cheese: { label: "Fromage à la crème", queries: ["fromage creme"] },
  sliced_cheese: { label: "Fromage en tranches", queries: ["tranches fromage"] },
  eggs: { label: "Œufs frais", queries: ["oeufs"] },
  milk_dairy: { label: "Lait frais", queries: ["lait"] },
  plant_milk: { label: "Boisson végétale", queries: ["boisson amande avoine"] },
  yogurt: { label: "Yogourt", queries: ["yogourt"] },
  olive_oil: { label: "Huile d'olive", queries: ["huile olive"] },
  vegetable_oil: { label: "Huile végétale / canola", queries: ["huile canola"] },
  coffee_ground_beans: { label: "Café moulu / en grains", queries: ["cafe moulu"] },
  coffee_pods: { label: "Capsules / dosettes de café", queries: ["capsules cafe"] },
  coffee_instant: { label: "Café instantané", queries: ["cafe instantane"] },
  dry_pasta: { label: "Pâtes alimentaires sèches", queries: ["pates alimentaires"] },
  pasta_sauce: { label: "Sauce pour pâtes", queries: ["sauce pates"] },
  frozen_pizza: { label: "Pizza surgelée", queries: ["pizza surgelee"] },
  ice_cream: { label: "Crème glacée", queries: ["creme glacee"] },
  bread_sliced: { label: "Pain tranché", queries: ["pain tranche"] },
  crackers_buttery: { label: "Craquelins au beurre (type Ritz)", queries: ["craquelins ritz"] },
  crackers_wholegrain: { label: "Craquelins de blé entier (type Triscuit)", queries: ["craquelins triscuit"] },
  crackers_other: { label: "Craquelins", queries: ["craquelins"] },
  toilet_paper: { label: "Papier hygiénique", queries: ["papier hygienique"] },
  paper_towels: { label: "Essuie-tout", queries: ["essuie tout"] },
  laundry_detergent: { label: "Détergent à lessive", queries: ["detergent lessive"] },
  strawberries_fresh: { label: "Fraises fraîches", queries: ["fraises"] },
  blueberries_fresh: { label: "Bleuets frais", queries: ["bleuets"] },
  raspberries_fresh: { label: "Framboises fraîches", queries: ["framboises"] },
  apples_fresh: { label: "Pommes fraîches", queries: ["pommes"] },
  bananas_fresh: { label: "Bananes", queries: ["bananes"] },
  potatoes_fresh: { label: "Pommes de terre", queries: ["pommes de terre"] },
  tomatoes_fresh: { label: "Tomates fraîches", queries: ["tomates"] },
  avocados_fresh: { label: "Avocats", queries: ["avocats"] },
  energy_drink: { label: "Boisson énergisante", queries: ["red bull", "boisson energisante"] },
  soft_drink: { label: "Boisson gazeuse", queries: ["boisson gazeuse", "coca cola", "pepsi"] },
  sparkling_water: { label: "Eau pétillante", queries: ["eau petillante", "bubly", "perrier"] },
  bottled_water: { label: "Eau de source", queries: ["eau de source"] },
  sports_drink: { label: "Boisson sportive", queries: ["gatorade", "powerade"] },
  chips_snacks: { label: "Croustilles & collations", queries: ["croustilles", "chips"] },
  chocolate_candy: { label: "Chocolat & confiseries", queries: ["chocolat"] },
  cookies_biscuits: { label: "Biscuits", queries: ["biscuits"] },
  cereal_breakfast: { label: "Céréales & déjeuner", queries: ["cereales"] },
  pork_fresh: { label: "Porc frais", queries: ["porc", "cotelettes porc"] },
  seafood_shrimp: { label: "Crevettes & fruits de mer", queries: ["crevettes"] },
  deli_meats: { label: "Charcuteries & viandes froides", queries: ["jambon", "charcuterie"] },
  condiments_sauces: { label: "Condiments & sauces", queries: ["mayonnaise", "ketchup"] },
  canned_soup_beans: { label: "Soupes & bouillons", queries: ["soupe", "conserves"] },
  // Familles fines (audit déc. 2026) : sans requête large quand un seul mot tromperait
  // (« thon » pour des sardines, « végétal » pour Beyond Beef) ; les mots du titre suffisent.
  canned_fish: { label: "Poisson en conserve", queries: [] },
  canned_legumes: { label: "Légumineuses", queries: [] },
  flour: { label: "Farine", queries: ["farine"] },
  ice_cream_novelty: { label: "Barres et friandises glacées", queries: ["friandises glacees", "barres creme glacee"] },
  processed_cheese: { label: "Fromage fondu / tartinade de fromage", queries: ["fromage fondu", "cheez whiz"] },
  ground_meat_mix: { label: "Mélange de viandes hachées", queries: [] },
  plant_based_protein: { label: "Simili-viande végétale", queries: [] },
  rice_grains: { label: "Riz & céréales sèches", queries: ["riz"] },
  frozen_meals: { label: "Repas surgelés", queries: ["repas surgele"] },
  jam_spreads: { label: "Tartinades & confitures", queries: ["nutella", "confiture"] },
  non_food: { label: "Article non alimentaire", queries: [] },
  other: { label: null, queries: [] },
};

/**
 * Canonicalizes English/duplicate Flipp banner aliases in Quebec so "Shoppers Drug Mart"
 * and "Pharmaprix" (or "Giant Tiger" and "Tigre Géant") never appear as duplicate rows.
 */
export function canonicalizeQuebecMerchant(merchant: string): string {
  const trimmed = merchant.trim();
  const norm = normalizeSearchText(trimmed);
  if (norm.includes("shoppers drug mart") || norm === "shoppers") return "Pharmaprix";
  if (norm.includes("giant tiger")) return "Tigre Géant";
  if (norm.includes("wholesale club")) return "Club Entrepôt";
  if (norm === "super c" || norm.startsWith("super c ")) return "Super C";
  if (norm === "marche adonis" || norm === "adonis") return "Adonis";
  if (norm === "iga extra" || norm === "iga") return "IGA";
  if (norm === "metro plus" || norm === "metro") return "Metro";
  // Audit 16 déc. 2026 (5.D7) : la source envoie certains noms sans accents (« Marche C&T »,
  // « Supermarche PA ») — on restaure l'orthographe connue de ces bannières précises seulement.
  if (norm === "marche c&t" || norm === "marche c & t") return "Marché C&T";
  if (norm === "supermarche pa") return "Supermarché PA";
  return trimmed;
}

export function merchantCanonicalKey(merchant: string): string {
  return normalizeSearchText(canonicalizeQuebecMerchant(merchant));
}

/**
 * Chaîne d'une bannière : Familiprix, Familiprix Extra, Clinique et Santé publient le même
 * circulaire et comptent pour une seule chaîne. Les autres bannières restent distinctes.
 */
export function merchantChainKey(merchant: string): string {
  const key = merchantCanonicalKey(merchant);
  if (/^familiprix\b/.test(key)) return "familiprix";
  return key;
}

const QC_BRAND_DEFINITIONS: Array<{ key: string; label: string; patterns: RegExp[] }> = [
  { key: "la cage", label: "La Cage", patterns: [/\bla cage\b/] },
  { key: "gay lea", label: "Gay Lea", patterns: [/\bgay lea\b/] },
  { key: "compliments", label: "Compliments", patterns: [/\bcompliments\b/] },
  { key: "lactantia", label: "Lactantia", patterns: [/\blactantia\b/] },
  { key: "natrel", label: "Natrel", patterns: [/\bnatrel\b/] },
  { key: "saputo", label: "Saputo", patterns: [/\bsaputo\b/] },
  { key: "irresistibles", label: "Irrésistibles", patterns: [/\birresistibles?\b/] },
  { key: "sans nom", label: "Sans nom", patterns: [/\bsans nom\b/, /\bno name\b/] },
  { key: "great value", label: "Great Value", patterns: [/\bgreat value\b/] },
  {
    key: "pc",
    label: "Le Choix du Président",
    patterns: [/\bchoix du president\b/, /\bpresident'?s choice\b/, /\bpc\b(?!\s*optimum)/],
  },
  { key: "kirkland", label: "Kirkland Signature", patterns: [/\bkirkland\b/] },
  { key: "flamingo", label: "Flamingo", patterns: [/\bflamingo\b/] },
  { key: "st-hubert", label: "St-Hubert", patterns: [/\bst[\s-]*hubert\b/] },
  { key: "janes", label: "Janes", patterns: [/\bjanes\b/] },
  { key: "pintys", label: "Pinty's", patterns: [/\bpinty'?s\b/] },
  { key: "tropicana", label: "Tropicana", patterns: [/\btropicana\b/] },
  { key: "oasis", label: "Oasis", patterns: [/\boasis\b/] },
  { key: "simply", label: "Simply", patterns: [/\bsimply\b/] },
  { key: "minute maid", label: "Minute Maid", patterns: [/\bminute maid\b/] },
  { key: "rougemont", label: "Rougemont", patterns: [/\brougemont\b/] },
  { key: "olymel", label: "Olymel", patterns: [/\bolymel\b/] },
  { key: "lafleur", label: "Lafleur", patterns: [/\blafleur\b/] },
  { key: "schneiders", label: "Schneiders", patterns: [/\bschneiders?\b/] },
  { key: "maple leaf", label: "Maple Leaf", patterns: [/\bmaple leaf\b/] },
  { key: "exceldor", label: "Exceldor", patterns: [/\bexceldor\b/] },
  { key: "voltigeurs", label: "Ferme des Voltigeurs", patterns: [/\bvoltigeurs\b/] },
  { key: "zabiha", label: "Zabiha Halal", patterns: [/\bzabiha\b/] },
  { key: "mina", label: "Mina Halal", patterns: [/\bmina\b/] },
  { key: "al-safa", label: "Al-Safa", patterns: [/\bal[\s-]*safa\b/] },
  { key: "quebon", label: "Québon", patterns: [/\bquebon\b/] },
  { key: "sealtest", label: "Sealtest", patterns: [/\bsealtest\b/] },
  { key: "fairlife", label: "Fairlife", patterns: [/\bfairlife\b/] },
  { key: "silk", label: "Silk", patterns: [/\bsilk\b/] },
  { key: "earths own", label: "Earth's Own", patterns: [/\bearth'?s own\b/] },
  { key: "becel", label: "Becel", patterns: [/\bbecel\b/] },
  { key: "imperial", label: "Impérial", patterns: [/\bimperial\b/] },
  { key: "ptit quebec", label: "P'tit Québec", patterns: [/\bp'?tit quebec\b/] },
  { key: "black diamond", label: "Black Diamond", patterns: [/\bblack diamond\b/] },
  { key: "armstrong", label: "Armstrong", patterns: [/\barmstrong\b/] },
  { key: "cracker barrel", label: "Cracker Barrel", patterns: [/\bcracker barrel\b/] },
  { key: "kraft", label: "Kraft", patterns: [/\bkraft\b/] },
  { key: "philadelphia", label: "Philadelphia", patterns: [/\bphiladelphia\b/] },
  { key: "balderson", label: "Balderson", patterns: [/\bbalderson\b/] },
  { key: "oka", label: "Oka", patterns: [/\boka\b/] },
  { key: "agropur", label: "Agropur", patterns: [/\bagropur\b/] },
  { key: "liberte", label: "Liberté", patterns: [/\bliberte\b/] },
  { key: "oikos", label: "Oikos", patterns: [/\boikos\b/] },
  { key: "activia", label: "Activia", patterns: [/\bactivia\b/] },
  { key: "danone", label: "Danone", patterns: [/\bdanone\b/] },
  { key: "yoplait", label: "Yoplait", patterns: [/\byoplait\b/] },
  { key: "iogo", label: "iögo", patterns: [/\biogo\b/] },
  { key: "astro", label: "Astro", patterns: [/\bastro\b/] },
  { key: "catelli", label: "Catelli", patterns: [/\bcatelli\b/] },
  { key: "barilla", label: "Barilla", patterns: [/\bbarilla\b/] },
  { key: "primo", label: "Primo", patterns: [/\bprimo\b/] },
  { key: "de cecco", label: "De Cecco", patterns: [/\bde cecco\b/] },
  { key: "garofalo", label: "Garofalo", patterns: [/\bgarofalo\b/] },
  { key: "heinz", label: "Heinz", patterns: [/\bheinz\b/] },
  { key: "hellmanns", label: "Hellmann's", patterns: [/\bhellmann'?s?\b/] },
  { key: "classico", label: "Classico", patterns: [/\bclassico\b/] },
  { key: "stefano", label: "Stefano", patterns: [/\bstefano\b/] },
  { key: "dr oetker", label: "Dr. Oetker", patterns: [/\bdr\.?\s*oetker\b/, /\bristorante\b/] },
  { key: "delissio", label: "Delissio", patterns: [/\bdelissio\b/] },
  { key: "cavendish", label: "Cavendish", patterns: [/\bcavendish\b/] },
  { key: "mccain", label: "McCain", patterns: [/\bmccain\b/] },
  { key: "kelloggs", label: "Kellogg's", patterns: [/\bkellogg'?s?\b/] },
  { key: "general mills", label: "General Mills", patterns: [/\bgeneral mills\b/] },
  { key: "quaker", label: "Quaker", patterns: [/\bquaker\b/] },
  { key: "pom", label: "POM", patterns: [/\bpom\b/] },
  { key: "gadoua", label: "Gadoua", patterns: [/\bgadoua\b/] },
  { key: "bon matin", label: "Bon Matin", patterns: [/\bbon matin\b/] },
  { key: "st-methode", label: "St-Méthode", patterns: [/\bst[\s-]*methode\b/] },
  { key: "villaggio", label: "Villaggio", patterns: [/\bvillaggio\b/] },
  { key: "dempsters", label: "Dempster's", patterns: [/\bdempster'?s?\b/] },
  { key: "nescafe", label: "Nescafé", patterns: [/\bnescafe\b/] },
  { key: "van houtte", label: "Van Houtte", patterns: [/\bvan houtte\b/] },
  { key: "tim hortons", label: "Tim Hortons", patterns: [/\btim hortons\b/] },
  { key: "lavazza", label: "Lavazza", patterns: [/\blavazza\b/] },
  { key: "kicking horse", label: "Kicking Horse", patterns: [/\bkicking horse\b/] },
  { key: "maxwell house", label: "Maxwell House", patterns: [/\bmaxwell\b/] },
  { key: "folgers", label: "Folgers", patterns: [/\bfolgers\b/] },
  { key: "nabob", label: "Nabob", patterns: [/\bnabob\b/] },
  { key: "starbucks", label: "Starbucks", patterns: [/\bstarbucks\b/] },
  { key: "pepsi", label: "Pepsi", patterns: [/\bpepsi\b/] },
  { key: "coca-cola", label: "Coca-Cola", patterns: [/\bcoca[\s-]*cola\b/, /\bcoke\b/] },
  { key: "cashmere", label: "Cashmere", patterns: [/\bcashmere\b/] },
  { key: "royale", label: "Royale", patterns: [/\broyale\b/] },
  { key: "charmin", label: "Charmin", patterns: [/\bcharmin\b/] },
  { key: "scott", label: "Scott", patterns: [/\bscott\b/] },
  { key: "bounty", label: "Bounty", patterns: [/\bbounty\b/] },
  { key: "spongetowels", label: "SpongeTowels", patterns: [/\bsponge\s*towels?\b/] },
  { key: "tide", label: "Tide", patterns: [/\btide\b/] },
  { key: "gain", label: "Gain", patterns: [/\bgain\b/] },
  { key: "downy", label: "Downy", patterns: [/\bdowny\b/] },
  { key: "persil", label: "Persil", patterns: [/\bpersil\b/] },
  { key: "cascade", label: "Cascade", patterns: [/\bcascade\b/] },
  { key: "coaticook", label: "Coaticook", patterns: [/\bcoaticook\b/] },
  { key: "chapmans", label: "Chapman's", patterns: [/\bchapman'?s?\b/] },
  { key: "haagen-dazs", label: "Häagen-Dazs", patterns: [/\bhaagen[\s-]*dazs\b/] },
  { key: "breyers", label: "Breyers", patterns: [/\bbreyers\b/] },
  { key: "nutella", label: "Nutella", patterns: [/\bnutella\b/] },
  { key: "watson ridge", label: "Watson Ridge", patterns: [/\bwatson ridge\b/] },
  { key: "gallo", label: "Gallo", patterns: [/\bgallo\b/] },
  { key: "bertolli", label: "Bertolli", patterns: [/\bbertolli\b/] },
  { key: "terra delyssa", label: "Terra Delyssa", patterns: [/\bterra delyssa\b/] },
  { key: "burnbrae", label: "Fermes Burnbrae", patterns: [/\bburnbrae\b/] },
  { key: "nutri", label: "Nutri", patterns: [/\bnutri\b/] },
  { key: "boustan", label: "Boustan", patterns: [/\bboustan\b/] },
  { key: "cedar", label: "Cedar", patterns: [/\bcedar\b/] },
  // V4 : Boissons énergisantes, eaux pétillantes, boissons gazeuses, collations & marques QC populaires
  { key: "red bull", label: "Red Bull", patterns: [/\bred\s*bull\b/] },
  { key: "monster", label: "Monster Energy", patterns: [/\bmonster\b/] },
  { key: "guru", label: "Guru", patterns: [/\bguru\b/] },
  { key: "celsius", label: "Celsius", patterns: [/\bcelsius\b/] },
  { key: "rockstar", label: "Rockstar", patterns: [/\brockstar\b/] },
  { key: "alani nu", label: "Alani Nu", patterns: [/\balani\s*nu\b/] },
  { key: "reign", label: "Reign", patterns: [/\breign\b/] },
  { key: "prime", label: "Prime", patterns: [/\bprime\b(?=\s+(?:hydration|energy|boisson|drink|500|355))/] },
  { key: "gatorade", label: "Gatorade", patterns: [/\bgatorade\b/] },
  { key: "powerade", label: "Powerade", patterns: [/\bpowerade\b/] },
  { key: "biosteel", label: "BioSteel", patterns: [/\bbiosteel\b/] },
  { key: "bubly", label: "Bubly", patterns: [/\bbubly\b/] },
  { key: "perrier", label: "Perrier", patterns: [/\bperrier\b/] },
  { key: "montellier", label: "Montellier", patterns: [/\bmontellier\b/] },
  { key: "san pellegrino", label: "San Pellegrino", patterns: [/\bsan\s*pellegrino\b/, /\bs\.?\s*pellegrino\b/] },
  { key: "eska", label: "Eska", patterns: [/\beska\b/] },
  { key: "labrador", label: "Labrador", patterns: [/\blabrador\b/] },
  { key: "naya", label: "Naya", patterns: [/\bnaya\b/] },
  { key: "7up", label: "7UP", patterns: [/\b7[\s-]*up\b/] },
  { key: "sprite", label: "Sprite", patterns: [/\bsprite\b/] },
  { key: "canada dry", label: "Canada Dry", patterns: [/\bcanada dry\b/] },
  { key: "dr pepper", label: "Dr Pepper", patterns: [/\bdr\.?\s*pepper\b/] },
  { key: "crush", label: "Crush", patterns: [/\bcrush\b/] },
  { key: "schweppes", label: "Schweppes", patterns: [/\bschweppes\b/] },
  { key: "brisk", label: "Brisk", patterns: [/\bbrisk\b/] },
  { key: "nestea", label: "Nestea", patterns: [/\bnestea\b/] },
  { key: "arizona", label: "AriZona", patterns: [/\barizona\b/] },
  { key: "lays", label: "Lay's", patterns: [/\blay'?s\b/] },
  { key: "ruffles", label: "Ruffles", patterns: [/\bruffles\b/] },
  { key: "doritos", label: "Doritos", patterns: [/\bdoritos\b/] },
  { key: "tostitos", label: "Tostitos", patterns: [/\btostitos\b/] },
  { key: "miss vickies", label: "Miss Vickie's", patterns: [/\bmiss vickie'?s?\b/] },
  { key: "pringles", label: "Pringles", patterns: [/\bpringles\b/] },
  { key: "yum yum", label: "Yum Yum", patterns: [/\byum\s*yum\b/] },
  { key: "cheetos", label: "Cheetos", patterns: [/\bcheetos\b/] },
  { key: "smartfood", label: "Smartfood", patterns: [/\bsmartfood\b/] },
  { key: "oreo", label: "Oreo", patterns: [/\boreo\b/] },
  { key: "christie", label: "Christie", patterns: [/\bchristie\b/] },
  { key: "leclerc", label: "Leclerc", patterns: [/\bleclerc\b/, /\bcelebration\b/] },
  { key: "dare", label: "Dare", patterns: [/\bdare\b/] },
  { key: "lindt", label: "Lindt", patterns: [/\blindt\b/] },
  { key: "ferrero", label: "Ferrero", patterns: [/\bferrero\b/] },
  { key: "cadbury", label: "Cadbury", patterns: [/\bcadbury\b/] },
  { key: "hersheys", label: "Hershey's", patterns: [/\bhershey'?s?\b/] },
  { key: "reese", label: "Reese", patterns: [/\breese'?s?\b/] },
  { key: "kitkat", label: "KitKat", patterns: [/\bkit\s*kat\b/] },
  { key: "nature valley", label: "Nature Valley", patterns: [/\bnature valley\b/, /\bval nature\b/] },
  { key: "post", label: "Post", patterns: [/\bpost\b(?=\s+(?:cereales|shreddies|honey|bran))/] },
  { key: "cheerios", label: "Cheerios", patterns: [/\bcheerios\b/] },
  { key: "vector", label: "Vector", patterns: [/\bvector\b/] },
  { key: "frenchs", label: "French's", patterns: [/\bfrench'?s\b/] },
  { key: "maille", label: "Maille", patterns: [/\bmaille\b/] },
  { key: "franks", label: "Frank's RedHot", patterns: [/\bfrank'?s\b/] },
  { key: "campbells", label: "Campbell's", patterns: [/\bcampbell'?s?\b/] },
  { key: "habitant", label: "Habitant", patterns: [/\bhabitant\b/] },
  { key: "bens original", label: "Ben's Original", patterns: [/\bben'?s original\b/, /\buncle ben'?s\b/] },
  { key: "minute rice", label: "Minute Rice", patterns: [/\bminute rice\b/] },
  { key: "fontaine sante", label: "Fontaine Santé", patterns: [/\bfontaine sante\b/] },
  { key: "old el paso", label: "Old El Paso", patterns: [/\bold el paso\b/] },
  { key: "bonne maman", label: "Bonne Maman", patterns: [/\bbonne maman\b/] },
  { key: "smuckers", label: "Smucker's", patterns: [/\bsmucker'?s?\b/] },
  { key: "skippy", label: "Skippy", patterns: [/\bskippy\b/] },
  { key: "jif", label: "Jif", patterns: [/\bjif\b/] },
  { key: "kraft dinner", label: "Kraft Dinner", patterns: [/\bkraft dinner\b/, /\bkd\b/] },
  // Metro / Super C house brand "Selection" — strictly avoid matching "variétés sélectionnées" or "notre sélection"
  {
    key: "selection",
    label: "Selection",
    patterns: [/\bselection\b(?!\s+(?:de|du|des|d'))/],
  },
];

const GENERIC_EXPLICIT_BRANDS = new Set([
  "aucun",
  "none",
  "sans marque",
  "generic",
  "unbranded",
  "n/a",
  "autre",
]);

export function extractBrand(name: string, explicitBrand?: string | null): DetectedBrand | null {
  const combinedNorm = normalizeSearchText(`${explicitBrand ?? ""} ${name}`);

  for (const def of QC_BRAND_DEFINITIONS) {
    if (def.key === "selection") {
      // Avoid false positives when "selection" appears only in "varietes selectionnees" / "coupe selection"
      const cleaned = combinedNorm
        .replace(/\bvarietes?\s+selectionnees?\b/g, " ")
        .replace(/\bnotre\s+selection\b/g, " ")
        .replace(/\bselection\s+du\s+chef\b/g, " ");
      if (def.patterns.some((p) => p.test(cleaned))) {
        return { key: def.key, label: def.label };
      }
      continue;
    }
    if (def.patterns.some((p) => p.test(combinedNorm))) {
      return { key: def.key, label: def.label };
    }
  }

  if (explicitBrand) {
    const cleanExplicit = explicitBrand.trim();
    const normExplicit = normalizeSearchText(cleanExplicit);
    if (normExplicit.length >= 2 && !GENERIC_EXPLICIT_BRANDS.has(normExplicit)) {
      return { key: normExplicit, label: cleanExplicit };
    }
  }

  return null;
}

function makeMinimalFlyerItem(input: ProductMatchInput): FlyerItem {
  const aisle = input.aisle ?? classifyAisle(input.name, input.description);
  return {
    id: 0,
    flyerId: 0,
    merchant: "",
    name: input.name,
    brand: input.brand ?? null,
    description: input.description ?? null,
    saleStory: input.saleStory ?? null,
    price: input.price,
    originalPrice: null,
    priceDisplay: "",
    prePriceText: null,
    postPriceText: input.postPriceText ?? null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle,
    normalizedKey: "",
    unitInfo: input.unitInfo ?? null,
    discountPercent: null,
  };
}

// ---------------------------------------------------------------------------
// Audit déc. 2026 (§5.1 à §5.3) : « le même produit ailleurs » exige la même NATURE de produit.
// ---------------------------------------------------------------------------

/** Mots d'un produit transformé ou aromatisé : un fruit frais n'est jamais un muffin aux bleuets. */
const PRODUCE_PREPARED_TITLE_RE =
  /\b(muffins?|eaux?|petillantes?|boissons?|jus|confitures?|gelees?|sirops?|tartes?|tartelettes?|gateaux?|chaussons?|croustades?|strudels?|danoises?|croissants?|fourree?s?|beignes?|beignets?|biscuits?|barres?|cereales?|compotes?|purees?|chocolats?|crepes?|gaufres?|pains?|crumbles?|poudings?|yogourts?|yogurts?|yaourts?|cremes?|glacee?s?|sorbets?|smoothies?|kombuchas?|cidres?|vinaigres?|vinaigrettes?|sauces?|thes?(?= (?:glaces?|verts?|noirs?|blancs?|chai|matcha|rooibos|earl|infusion|aux?|a la|de)\b)|tisanes?|sechee?s?|seches?|deshydratee?s?|lyophilisee?s?|bonbons?|gommes?|jujubes?|patisseries?|feuilletes?|bouchees?|trempettes?|salsas?|limonades?|cocktails?|kefirs?|liqueurs?|saveurs?|aromes?|aromatisee?s?|parfums?|galettes?|rondelles?|frites?|croquettes?)\b/;
/** « aux pommes », « à la framboise » : le fruit parfume un autre produit. */
const PRODUCE_FLAVOUR_PREP_RE =
  /\b(?:aux?|a la|a l['’ ]?)\s*(?:fraises?|bleuets?|framboises?|pommes?|bananes?|avocats?|tomates?)\b/;

/** Viande végétale (simili-bœuf « à base de plantes », Beyond, tofu…), à distinguer des viandes. */
const PLANT_BASED_RE =
  /\b(a base de plantes?|vegetal(?:e|es|ien|ienne|iens|iennes)?|vegan(?:e|es|s)?|vegetarien(?:ne|nes|s)?|plant[\s-]*based|sans viande|meatless|beyond(?: meat| beef| burger)?|impossible burger|tofu|seitan|tempeh|gardein|lightlife)\b/;
const MEAT_WORD_RE =
  /\b(poulet|chicken|boeuf|beef|porc|pork|saucisses?|burgers?|hachee?s?|viandes?|steaks?|bacon|pepites?|nuggets?|croquettes?|dinde|turkey)\b/;
const MEAT_SPECIES_RE = /\b(boeuf|porc|veau|agneau|poulet|dinde|beef|pork|veal|lamb)\b/g;

/** Audit déc. 2026 (§5.2) : le produit contient-il du porc ? */
export function textContainsPork(text: string): boolean {
  const t = normalizeSearchText(text);
  if (/\b(porc|pork|porcelet|prosciutto|pancetta|chorizo|mortadelle|capicollo|coppa|guanciale)\b/.test(t)) {
    return true;
  }
  const withoutOtherMeats = t
    .replace(/\b(bacon|jambon|cretons?|lardons?)\s+(?:de\s+|d['’])?(?:dinde|poulet|boeuf|turkey|chicken|beef|vegetal\w*)\b/g, " ")
    .replace(/\b(?:turkey|chicken|dinde|poulet)\s+(?:bacon|ham)\b/g, " ")
    .replace(/\bcotes?\s+levees?\s+(?:de\s+)?(?:boeuf|beef)\b/g, " ");
  return /\b(bacon|jambon|ham|cretons?|lardons?|cotes?\s+levees?|spare\s*ribs?|back\s*ribs?)\b/.test(withoutOtherMeats);
}

/** Mélange haché de plusieurs viandes (« porc, bœuf et veau », « duo porc et bœuf ») — pas « bœuf OU veau ». */
function isGroundMeatMix(title: string): boolean {
  return title
    .split(/\s+(?:ou|or)\s+/)
    .some((part) => new Set(part.match(MEAT_SPECIES_RE) ?? []).size >= 2);
}

/** Partie française d'un titre bilingue Flipp (« FR | EN »). */
function frenchTitle(name: string): string {
  return normalizeSearchText(name).split("|")[0].trim();
}

interface FamilyCore {
  family: ProductFamily;
  isFlavoredOrSpecialty: boolean;
  attrs: ReturnType<typeof classifyItemAttributes>;
  minimal: FlyerItem;
  full: string;
  title: string;
}

const CHICKEN_WORD_RE =
  /\b(poulet|chicken|pilon|pilons|cuisse|cuisses|poitrine|poitrines|aile|ailes|pepite|pepites|croquette|croquettes|languette|languettes|nugget|nuggets)\b/;
const CHICKEN_NOT_RAW_RE =
  /\b(bouillon|soupe|broth|soup|ramen|nouilles|sauce|chat|chien|cat|dog|epice|assaisonnement|tourtiere|pate au poulet|pizza|poutine|lasagne|salade|burrito|wrap|empanada|dumpling|gyoza|samosa)\b/;

/**
 * Texte d'une offre de lait où l'option « au chocolat » d'un lot est retirée : « lait ou lait au
 * chocolat » et « Lait sans lactose écrémé, 1 %, 2 % … ou au chocolat Natrel » restent du lait
 * (audit déc. 2026, §7.4 : le lait Natrel sans lactose était classé « autre »).
 */
function milkLotText(full: string, title: string): string {
  let t = full.replace(/\blait\s+ou\s+lait\s+au\s+chocolat\b/g, "lait");
  if (/^\s*lait\b/.test(title)) t = t.replace(/\bou\s+(?:lait\s+)?au\s+chocolat\b/g, " ");
  return t;
}

function classifyFamilyCore(input: ProductMatchInput): FamilyCore {
  const minimal = makeMinimalFlyerItem(input);
  const attrs = classifyItemAttributes(minimal);
  const full = normalizeSearchText(
    `${input.name} ${input.description ?? ""} ${input.saleStory ?? ""} ${input.postPriceText ?? ""}`
  );
  const title = normalizeSearchText(input.name);
  const titleFr = frenchTitle(input.name);

  let family: ProductFamily = "other";
  let isFlavoredOrSpecialty = false;

  // --- 0. V3.5 (P0-3) GARDE NON ALIMENTAIRE (Revlon « beurre », guitare « crème au beurre »,
  // plumeur de poulets, pain de suif pour oiseaux, gobelets…) ---
  if (isNonFoodProductText(input.name, input.description) || isNonFoodMerchant(input.merchant)) {
    family = "non_food";
  }

  // --- 1. BUTTERS & MARGARINE ---
  else if (/\bmargarine\b/.test(full)) {
    family = "margarine";
  } else if (
    /\b(lait de beurre|babeurre|buttermilk)\b/.test(full)
  ) {
    family = "milk_dairy";
  } else if (
    // Hors rapport (audit déc. 2026) : « purée … au bon goût de beurre » (Provigo) n'est pas du beurre.
    /\bbeurre\b/.test(full) &&
    input.unitInfo?.rawUnit !== "ml" &&
    !/\b(biscuits?|biscuiteries?|croissants?|brioches?|tartes?|tartelettes?|gateaux?|buches?|pralinee?s?|creme au beurre|caramel|poulet au beurre|butter chicken|sauces?|mais|popcorn|croustilles?|craquelins?|sables?|haricots?|courges?|pates?\s+brisees?|feuilletes?|lait de beurre|babeurre|buttermilk|purees?|gout de beurre)\b/.test(
      full
    )
  ) {
    if (/\b(arachide|arachides|peanut)\b/.test(full)) {
      family = "peanut_butter";
    } else if (
      /\b(amande|noisette|noix|cajou|tournesol|sesame|tahini|erable|pomme|citrouille|karite|cacao|corps|body)\b/.test(
        full
      )
    ) {
      family = "nut_or_fruit_butter";
    } else if (
      /\b(vegetal|vegetalien|vegan|plantes|plant[\s-]*based|avoine|sans produits laitiers|non laitier)\b/.test(
        full
      )
    ) {
      family = "vegan_butter";
      isFlavoredOrSpecialty = true;
    } else if (/\b(ail|herbes|fines herbes|compose|aromatise|garlic|herb|ciboulette|truffe)\b/.test(full)) {
      family = "flavored_butter";
      isFlavoredOrSpecialty = true;
    } else {
      family = "dairy_butter";
    }
  }

  // --- 1b. Audit déc. 2026 (§5.2) : simili-viande végétale, jamais rangée avec les viandes ---
  else if (MEAT_WORD_RE.test(title) && PLANT_BASED_RE.test(full)) {
    family = "plant_based_protein";
  }

  // --- 2. CHICKEN & POULTRY ---
  else if (
    // Audit déc. 2026 (§5.1) : le titre d'abord. « AILES DE POULET ST-HUBERT », dont la description cite
    // les autres produits de l'annonce (« bâtonnets de fromage », « bouchées de poutine »), reste du poulet.
    // Un « plateau d'ailes de poulet » (traiteur) n'est pas du poulet à cuire.
    ((CHICKEN_WORD_RE.test(title) && !CHICKEN_NOT_RAW_RE.test(title) && !/\bplateaux?\b/.test(title)) ||
      (CHICKEN_WORD_RE.test(full) && !CHICKEN_NOT_RAW_RE.test(full))) &&
    !/\b(boeuf|porc|dinde|dindon|saumon|thon|pork|beef)\b/.test(title) &&
    // Audit déc. 2026 (§5.2) : shao mai, dim sum, simili-poulet (pain de viande) ne sont pas du poulet.
    !/\b(shao mai|siu mai|shu mai|siumai|dim sum|har gow|wontons?|dumplings|gyozas|egg rolls?|simili)\b/.test(title) &&
    // « pépites de chocolat » (brisures) : le mot « pépites » ne suffit pas à faire du poulet.
    !/\b(pepites? (?:de |au |aux )?(?:chocolat|caramel|beurre|butterscotch)|chocolate chips?)\b/.test(title) &&
    // Audit 11 déc. 2026 (I2) : le poulet en conserve (Kirkland 6 × 354 g) n'est pas de la poitrine fraîche.
    !/\b(conserves?|en boites?|en canne|canned|tinned)\b/.test(full)
  ) {
    if (attrs.prepForm === "deli_sliced") {
      family = "chicken_deli";
    } else if (
      attrs.prepForm === "breaded_frozen" &&
      /\b(pepite|pepites|croquette|croquettes|languette|languettes|nugget|nuggets|popcorn|laniere|lanieres)\b/.test(
        title
      )
    ) {
      family = "chicken_breaded_frozen";
    } else if (/\b(aile|ailes|wings)\b/.test(full)) {
      family = "chicken_wings";
    } else if (attrs.prepForm === "breaded_frozen") {
      family = "chicken_breaded_frozen";
    } else if (/\b(poitrine|poitrines|escalope|escalopes|filet|filets|laniere|lanieres|breasts?)\b/.test(full)) {
      family = "chicken_breast_raw";
    } else if (/\b(cuisse|cuisses|pilon|pilons|hauts? de cuisse|drumsticks?|thighs?|legs?)\b/.test(full)) {
      family = "chicken_dark_raw";
    } else if (/\b(entier|entiere|entiers|whole)\b/.test(full)) {
      family = "chicken_whole_raw";
    }
  }

  // --- 3. BEEF / BACON / SALMON ---
  else if (
    /\bboeuf\b/.test(full) &&
    /\bhachee?s?\b/.test(full) &&
    !/\b(burgers?|hamburgers?|boulettes?|lasagnes?|sauces?|pates?|tourtieres?|repas|galettes?)\b/.test(full)
  ) {
    // Audit déc. 2026 (§5.2) : un mélange porc-bœuf-veau n'est pas du bœuf haché.
    family = isGroundMeatMix(titleFr) || /\b(porc|pork)\b/.test(titleFr) ? "ground_meat_mix" : "ground_beef";
  } else if (
    /\bbacon\b/.test(full) &&
    !/\b(chips|croustille|craquelin|sauce|soupe|trempette|pizza|salade|saveur|aromatise|mayo|fromage|burger)\b/.test(
      full
    )
  ) {
    family = "bacon";
  } else if (
    /\bsaumon\b/.test(full) &&
    !/\b(chat|chien|conserve|en boite|sauce|pate|sushi|poke)\b/.test(full)
  ) {
    family = /\b(fume|fumes|smoked|gravlax)\b/.test(full) ? "salmon_smoked" : "salmon_fresh";
  }

  // --- 4. JUICES & DRINKS ---
  else if (
    (/\bjus\b/.test(full) || /\b(tropicana|oasis|simply|minute maid)\b/.test(full)) &&
    !/\b(viande|citron presse|sauce|confiture|bonbon|gelee|gomme)\b/.test(full)
  ) {
    if (/\b(limonade|lemonade|the glace|iced tea|punch|cocktail|boisson aux fruits)\b/.test(full) && !/\borange\b/.test(full)) {
      family = "lemonade_drink";
    } else if (/\bpomme\b/.test(title) && !/\borange\b/.test(title)) {
      family = "apple_juice";
    } else if (/\b(canneberge|cranberry)\b/.test(title)) {
      family = "cranberry_juice";
    } else if (
      /\borange\b/.test(full) ||
      (/\b(tropicana|simply|oasis)\b/.test(full) && /\b(refrigere|pur|pulpe|jus)\b/.test(full))
    ) {
      family = "orange_juice";
    }
  }

  // --- 5. DAIRY & EGGS ---
  else if (
    /\boeufs?\b/.test(full) &&
    !/\b(chocolat|nouilles|pates|salade|liquide|paques|kinder|cadbury|rouleaux|egg roll)\b/.test(
      full
    ) &&
    // Audit déc. 2026 (§5.1) : ni œufs de caille, ni blancs d'œufs liquides, ni œufs de poisson.
    !/\b(cailles?|quail|liquides?|liquid|blancs? d['’ ]?oeufs?|egg whites?|oeufs? de (?:poisson|lompe|saumon|truite|capelan)|caviar|tobiko|masago|a l['’ ]?eau)\b/.test(
      full
    ) &&
    // Jouets (« œuf surprise », « à faire éclore »), œufs de cane salés et plats où l'œuf n'est qu'un
    // ingrédient (« tartelettes aux œufs », « raviolis enveloppés d'œuf »).
    !/\b(surprises?|eclore|jeux?|coffrets?|jouets?|yoshi|canard|cane|duck|sales?|centenaires?)\b/.test(title) &&
    !/\b(?:aux?\s|(?:enveloppee?s?|creme|jaunes?) d['’ ]\s?)oeufs?\b/.test(title)
  ) {
    family = "eggs";
  } else if (
    /\b(fromages?|cheddar|mozzarella|marbre|monterey|gouda|havarti|suisse|parmigiano|parmesan|reggiano|pecorino|brie(?!-)|camembert|cheez whiz|velveeta)\b/.test(full) &&
    !/\b(pizza|croustille|craquelin|sauce|macaroni|lasagne|burger|bagel|pain|bouch|batonnet|biscuit|soupe|gateau|cheesecake)\b/.test(
      full
    ) &&
    // Le titre d'abord : « YOGOURT MÉDITERRANÉE » dont la description cite « fromages frais » reste un yogourt,
    // et « barres de chocolat suisse » reste du chocolat.
    !(/\b(yogourts?|yaourts?|yogurts?|chocolats?|bonbons?|saucisses?|saucissons?|hors-d'?oeuvres?|livres?)\b/.test(title) && !/\bfromages?\b/.test(title)) &&
    // Annonces de comptoir (« Fromages fins et charcuteries », « Découvrez notre offre de fromages »).
    !/\b(charcuteries?|decouvrez|notre offre)\b/.test(title) &&
    // Audit déc. 2026 (§5.1) : trempette au cottage, fondue, collation effilochable… ne sont pas un fromage à comparer.
    !/\b(pizzas|croustilles|craquelins|sauces|lasagnes|burgers|bagels|pains|batonnets|biscuits|soupes|gateaux|trempettes?|fondues?|collations?|effilochables?|ficelles?|quiches?|raviolis?|tortellinis?|gnocchis?|pates|salades?|sandwichs?|croquettes?|feuilletes?|nachos|dips?|focaccias?|portions?|bouchees?|croissants?|saucisses?|couteaux?)\b/.test(
      title
    )
  ) {
    if (
      /\b(cheez whiz|velveeta|tartinade de fromage|fromage fondu a tartiner|fromage tartinable|cheese spread)\b/.test(full) &&
      !/\b(a la creme|cream cheese)\b/.test(title)
    ) {
      family = "processed_cheese";
    } else if (/\b(a la creme|cream cheese|philadelphia)\b/.test(full)) {
      family = "cream_cheese";
    } else if (/\b(rape|rapee|rapes|shredded)\b/.test(full)) {
      family = "shredded_cheese";
    } else if (/\b(tranche|tranches|slices|single|singles)\b/.test(full)) {
      family = "sliced_cheese";
    } else if (/\bfondu\b/.test(full)) {
      // « Produit de fromage fondu » sans tranches : un fromage fondu, pas des tranches.
      family = "processed_cheese";
    } else {
      family = "block_cheese";
    }
  } else if (
    /\b(yogourt|yaourt|yogurt)\b/.test(full) &&
    !/\b(barre|glace|biscuit|enrobe|raisin|bretzel|granola)\b/.test(full)
  ) {
    family = "yogurt";
  } else if (
    /\b(boisson|lait)\b/.test(full) &&
    /\b(amande|avoine|soya|soja|coco|cajou|vegetal)\b/.test(full) &&
    !/\b(chocolat|biscuit|yogourt|creme glacee)\b/.test(full) &&
    !/^\s*lait\b.*\bou\s+(?:silk|boissons?\s+vegetales?)\b/.test(title)
  ) {
    family = "plant_milk";
  } else if (
    /\blait\b/.test(title) &&
    !/\b(nutella|tartinades?|noisettes?|cacao|lait de poule|eggnog|parmigiano|parmesan|reggiano|pecorino|au lait de (?:vache|brebis|chevre)|chocolat au lait|condense|evapore|poudre|coco|amande|avoine|soya|soja|creme|beurre|fromage|yogourt|pain|biscuits?|savon|lotion|corps|frappe|frappes|aromatise|aromatises|fouette|milkshake|cafe|latte|fraise|vanille|bebe|maternise|preparation pour nourrissons)\b/.test(
      milkLotText(full, title)
    ) &&
    (!/\bchocolat\b/.test(milkLotText(full, title)))
  ) {
    family = "milk_dairy";
  }

  // --- 6. PANTRY / COFFEE / FROZEN / HOUSEHOLD ---
  else if (/\bhuile\b/.test(full) && /\bolive\b/.test(full) && !/\b(thon|sardine|maquereau|vinaigrette|croustille|craquelin|savon)\b/.test(full)) {
    family = "olive_oil";
  } else if (/\bhuile\b/.test(full) && /\b(vegetale|canola|tournesol|mais)\b/.test(full) && !/\b(thon|sardine)\b/.test(full)) {
    family = "vegetable_oil";
  } else if (
    /\bcafe\b/.test(full) &&
    !/\b(creme|cremier|cremiers|colorants?|rehausseurs?|blanchisseurs?|creamers?|international delight|coffee mate|biscuit|gateau|glace|glaces|yogourt|filtre|filtres|tasse|cafetiere|liqueur|gobelets?|lait|latte frappe)\b/.test(full) &&
    // Audit déc. 2026 : « bûche pralinée au café », « chocolat au café » ne sont pas du café ; ni les
    // boissons protéinées ou infusées à froid, ni les « champignons café ».
    !/\b(proteines?|proteinee?s?|boissons?|infusee?s? a froid|champignons?|buches?|pralinee?s?|chocolats?|gateaux|muffins?|biscottis?|barres?|bonbons?|truffes?|tiramisu)\b/.test(title) &&
    !/\b(?:au|aux|a la|saveurs?(?: de)?|aromes?(?: de)?)\s+cafe\b/.test(title)
  ) {
    if (attrs.coffeeForm === "pods") family = "coffee_pods";
    else if (attrs.coffeeForm === "instant") family = "coffee_instant";
    else family = "coffee_ground_beans";
  } else if (
    /\bfarines?\b/.test(titleFr) &&
    !/\b(melanges?|tortillas?|chapelure|panure|enrobage|galettes?|crepes?|gateaux?|biscuits?|pates? a)\b/.test(titleFr)
  ) {
    // Audit déc. 2026 (§5.1) : farine de blé, de maïs, de manioc… (sorte dans `kinds`).
    family = "flour";
  } else if (
    /\b(pates|spaghetti|macaroni|penne|fusilli|rigatoni|linguine|fettuccine|rotini)\b/.test(title) &&
    // « courge spaghetti » est un légume (audit déc. 2026 §5.4).
    !/\bcourges?\b/.test(title) &&
    !/\b(sauce|salade|repas|surgele|lasagne|ravioli|tortellini|frais|fraiches|soupe)\b/.test(full)
  ) {
    family = "dry_pasta";
  } else if (/\bsauce\b/.test(title) && /\b(pates|tomate|marinara|spaghetti|alfredo|rose|bolognaise)\b/.test(full)) {
    family = "pasta_sauce";
  } else if (/\bpizza\b/.test(title) && !/\b(sauce|pate a|fromage|pepperoni|craquelin|croustille|pochette)\b/.test(full)) {
    family = "frozen_pizza";
  } else if (
    /\b(creme glacee|ice cream|dessert glace)\b/.test(full) ||
    /\b(friandises? glacees?|sucettes? glacees?|popsicles?|fudgsicles?|revello|drumstick|klondike)\b/.test(title)
  ) {
    // Audit déc. 2026 (§5.1) : un bac de crème glacée n'est pas une boîte de barres ou de cornets.
    family = /\b(barres?|bars?|batonnets?|cornets?|cones?|sandwichs?|friandises?|sucettes?|bouchees?|bites?|mochis?|pops?|sticks?|popsicles?|fudgsicles?|revello|drumstick|klondike|magnum)\b/.test(
      title
    )
      ? "ice_cream_novelty"
      : "ice_cream";
  } else if (/\bpapier hygienique\b/.test(full) || (/\b(cashmere|royale|charmin)\b/.test(full) && /\b(roul|rouleaux|papier)\b/.test(full))) {
    family = "toilet_paper";
  } else if (/\b(essuie[\s-]*tout|paper towel|bounty|spongetowels?)\b/.test(full)) {
    family = "paper_towels";
  } else if (/\b(detergent|lessive)\b/.test(full) && !/\b(vaisselle|lave-vaisselle)\b/.test(full)) {
    family = "laundry_detergent";
  } else if (/\b(craquelins?|crackers?(?!\s+barrel)|ritz|triscuit|(?<!du )breton|premium plus|wheat thins|stoned wheat)\b/.test(full)) {
    if (/\b(ritz|club house crackers|beurre|buttery)\b/.test(full)) family = "crackers_buttery";
    else if (/\b(triscuit|ble entier|whole ?grain|wheat thins|stoned wheat|(?<!du )breton)\b/.test(full)) family = "crackers_wholegrain";
    else family = "crackers_other";
  } else if (
    /\bpains?\b/.test(title) &&
    !/\b(pains? de viande|pain de savon|pain de suif|pain dore|chapelure|croutons?|pain perdu|pain d'epice|pains? a hot[\s-]?dog|pains? a hamburger|pains? hamburger|pains? hot[\s-]?dog|pita|naan|bagel|croissant|brioche|muffin|tortilla|baguette)\b/.test(full)
  ) {
    family = "bread_sliced";
  }

  // --- 7. FRESH PRODUCE ---
  // Audit déc. 2026 (§5.1) : « muffins aux bleuets », « eau pétillante framboise », « fines fleurs
  // aux pommes » nomment un fruit sans être ce fruit frais.
  else if (
    attrs.produceForm !== "frozen" &&
    attrs.produceForm !== "canned" &&
    !PRODUCE_PREPARED_TITLE_RE.test(title) &&
    !PRODUCE_FLAVOUR_PREP_RE.test(title)
  ) {
    if (/\bfraises?\b/.test(title) && !/\b(yogourt|confiture|sirop|cereal|biscuit|gateau|boisson|jus|limonade|creme|chocolat|tarte|compote)\b/.test(full)) {
      family = "strawberries_fresh";
    } else if (/\bbleuets?\b/.test(title) && !/\b(yogourt|confiture|muffin|cereal|biscuit|gateau|boisson|jus|creme|tarte)\b/.test(full)) {
      family = "blueberries_fresh";
    } else if (/\bframboises?\b/.test(title) && !/\b(yogourt|confiture|sirop|biscuit|gateau|boisson|jus|creme|tarte)\b/.test(full)) {
      family = "raspberries_fresh";
    } else if (/\bpommes?\b/.test(title) && !/\b(pommes? de terre|jus|compote|tarte|cidre|vinaigre|croustille|biscuit|gateau|sauce|beurre)\b/.test(full)) {
      family = "apples_fresh";
    } else if (/\bbananes?\b/.test(title) && !/\b(pain|muffin|yogourt|croustille|chips|gateau|creme)\b/.test(full)) {
      family = "bananas_fresh";
    } else if (/\b(pommes? de terre|patates?)\b/.test(title) && !/\b(croustille|chips|frites?|puree|salade|surgele|poutine)\b/.test(full)) {
      family = "potatoes_fresh";
    } else if (/\btomates?\b/.test(title) && !/\b(sauce|pate|soupe|jus|conserve|des|broye|ketchup|salsa|sechee)\b/.test(full)) {
      family = "tomatoes_fresh";
    } else if (/\bavocats?\b/.test(title) && !/\b(huile|guacamole|mayo|sauce|chips)\b/.test(full)) {
      family = "avocados_fresh";
    }
  }

  // --- 8. V4 EXPANDED BEVERAGES, SNACKS, MEATS & PANTRY FAMILIES ---
  if (family === "other") {
    if (
      /\b(red\s*bull|monster|guru|celsius|rockstar|alani\s*nu|reign|boisson\s+energisante|energy\s+drink)\b/.test(
        full
      ) &&
      !/\b(monster\s+jam|monster\s+high|vehicules?|echelle|jouets?|figurines?|tubbz|camions?|peluches?|lego|jeux?)\b/.test(
        full
      )
    ) {
      family = "energy_drink";
    } else if (
      /\b(gatorade|powerade|biosteel|boisson\s+sportive|electrolyte)\b/.test(full)
    ) {
      family = "sports_drink";
    } else if (
      /\b(bubly|perrier|montellier|san\s*pellegrino|s\.?\s*pellegrino|eau\s+petillante|eau\s+gazeifiee|sparkling\s+water)\b/.test(
        full
      )
    ) {
      family = "sparkling_water";
    } else if (
      /\b(coca[\s-]*cola|coke|pepsi|7[\s-]*up|sprite|canada\s*dry|dr\.?\s*pepper|crush|schweppes|boisson\s+gazeuse|liqueur\s+douce|soda)\b/.test(
        full
      )
    ) {
      family = "soft_drink";
    } else if (
      /\b(eska|labrador|naya|eau\s+de\s+source|spring\s+water)\b/.test(full) &&
      !/\b(petillante|gazeifiee|sparkling)\b/.test(full)
    ) {
      family = "bottled_water";
    } else if (
      /\b(croustilles?|chips|doritos|tostitos|ruffles|lay'?s|miss vickie|pringles|yum\s*yum|cheetos|smartfood|popcorn|mais\s+souffle|bretzels?)\b/.test(
        full
      ) &&
      // « pépites de chocolat | chocolate chips » : des brisures à cuisson, pas des croustilles.
      !/\b(chocolate chips?|pepites?|brisures?)\b/.test(full)
    ) {
      family = "chips_snacks";
    } else if (
      /\b(chocolat|lindt|ferrero|cadbury|reese|kit\s*kat|hershey|bonbons?|confiserie|tablette\s+de\s+chocolat)\b/.test(
        full
      ) &&
      !/\b(lait|yogourt|creme\s+glacee|biscuit|gateau|cereale|nutella|tartinade)\b/.test(title)
    ) {
      family = "chocolate_candy";
    } else if (
      /\b(biscuits?|cookies|oreo|leclerc|celebration|christie|dare)\b/.test(full) &&
      !/\b(chien|chat|dog|cat)\b/.test(full)
    ) {
      family = "cookies_biscuits";
    } else if (
      /\b(cereales?|cheerios|vector|kellogg'?s|quaker|gruau|avoine|granola|barres?\s+tendres?|nature\s*valley|val\s*nature)\b/.test(
        full
      )
    ) {
      family = "cereal_breakfast";
    } else if (
      (/\b(nutella|confiture|tartinade|sirop\s+d'?erable|bonne\s+maman|smucker)\b/.test(full) ||
        // Audit déc. 2026 (§5.1) : le miel nommé dans le titre, pas une saveur (« thé vert au miel »,
        // « arachides glacées au miel », « mandarine de miel ») ni un miel cité dans la description d'un lot.
        (/\bmiel\b/.test(title) && !/\b(?:au|aux|et|de) miel\b/.test(title))) &&
      // Audit déc. 2026 (§5.4) : « mini sandwichs Reuben (… tartinade à l'ail) », « beignes au miel ».
      !/\b(sandwichs?|beignes?|beignets?|muffins?|gateaux?|biscuits?|croissants?|crepes?|gaufres?|salades?|plateaux?|portions?|pains?|lactantia|becel|olivina|margarines?|fromages?|houmous|hummus|melons?|cantaloups?|boissons?|tartes?|tartelettes?|miracle whip)\b/.test(title)
    ) {
      family = "jam_spreads";
    } else if (
      /\b(crevettes?|shrimp|homard|crabe|petoncles?|moules?|calmar|tilapia|morue|aiglefin|truite)\b/.test(
        full
      ) &&
      // Audit déc. 2026 (§5.1) : rouleaux de printemps, crevettes séchées, simili-crabe… ne sont pas des fruits de mer à comparer.
      !/\b(rouleaux?|printemps|imperiaux|egg rolls?|dumplings?|gyozas?|wontons?|har gow|shao mai|siu mai|nouilles?|ramens?|soupes?|chips|croustilles?|craquelins?|crackers?|sauces?|pates?|sushis?|salades?|riz|pad thai|pizzas?|sandwichs?|tartinades?|trempettes?|bouillons?|saveurs?|aromatisee?s?|sechee?s?|seches?|dried|simili|goberge|surimi|imitation|chaudree|chowder|bisque|beignets?|burgers?|quiches?|raviolis?|bouchees?)\b/.test(
        title
      )
    ) {
      family = "seafood_shrimp";
    } else if (
      /\b(porc|cotelettes?\s+de\s+porc|filet\s+de\s+porc|epaule\s+de\s+porc|roti\s+de\s+porc|cotes?\s+levees?)\b/.test(
        full
      ) &&
      !/\b(haricots?|feves?\s+au\s+lard|soupe)\b/.test(full) &&
      !(/\b(boeuf|beef|poulet|chicken|veau|veal|agneau|lamb|dinde|turkey)\b/.test(title) && !/\b(porc|pork|cotes?\s+levees?)\b/.test(title))
    ) {
      family = "pork_fresh";
    } else if (
      /\b(jambon|salami|pepperoni|mortadelle|bologne|saucisson|charcuterie|viande\s+froide|dinde\s+tranchee|viande\s+fumee|smoked\s+meat)\b/.test(
        full
      ) &&
      !/\b(pizza|sandwich|soupe)\b/.test(title)
    ) {
      family = "deli_meats";
    } else if (
      /\b(mayonnaise|miracle whip|ketchup|moutarde|vinaigrette|sauce\s+bbq|sauce\s+piquante|sriracha|salsa|relish|cornichons?|hellmann|heinz|french'?s|maille)\b/.test(
        full
      )
    ) {
      family = "condiments_sauces";
    } else if (
      // Audit déc. 2026 (§5.1) : le thon en conserve n'est pas une soupe.
      // « Clover Leaf tuna » : certains magasins n'écrivent que le nom anglais.
      (/\b(thon|tuna)\b/.test(title) ||
        (/\b(sardines?|maquereaux?|anchois|kippers?|saumon)\b/.test(title) &&
          /\b(conserve|en boite|boite|dans l'?huile|a l'?huile|dans l'?eau|sauce tomate|a la tomate|ligo|brunswick|clover leaf|gold seal|rio mare|cedar|ocean'?s|connors|king oscar|millionaire|filets? d'?anchois)\b/.test(full))) &&
      !/\b(steaks?|longes?|sushis?|sashimis?|pokes?|salades?|sandwichs?|chat|chien|cat|dog|soupes?|pizzas?|pates?|frais|fraiches?|fresh|tel quel|vivants?|portions?)\b/.test(title)
    ) {
      family = "canned_fish";
    } else if (/\b(soupe|bouillon|campbell|habitant)\b/.test(full) && !/\bthon\s+en\s+conserve\b/.test(title)) {
      family = "canned_soup_beans";
    } else if (
      /\b(haricots?\s+en\s+conserve|pois\s+chiches?|lentilles?)\b/.test(full) &&
      !/\b(trempettes?|houmous|hummus|tourtieres?|salades?|soupes?|pates?|burgers?|galettes?|chips|croustilles?|farines?|craquelins?|crackers?|repas|plats?|cari|curry|dahl?)\b/.test(title)
    ) {
      family = "canned_legumes";
    } else if (
      /\b(riz|basmati|jasmin|quinoa|couscous|ben'?s\s+original|minute\s+rice)\b/.test(title) &&
      // Audit déc. 2026 (§5.1) : pouding au riz, riz frit aux crevettes, cuiseur à riz, vermicelles de riz
      // et assiettes « servies avec riz » ne sont pas du riz à cuire.
      !/\b(poudings?|puddings?|tapioca|frits?|cuiseurs?|autocuiseurs?|vermicelles?|nouilles?|batonnets?|assiettes?|brochettes?|servie?s?|legumes|croutes?|galettes?|craquelins?|crackers?|chips|poulet|boeuf|porc|crevettes?|lait|boissons?|vinaigre|farines?)\b/.test(title)
    ) {
      family = "rice_grains";
    } else if (
      /\b(repas\s+surgele|lasagne\s+surgelee|pate\s+chinois|tourtiere|dumplings?|gyoza|samosas?|frites?\s+surgelees?|mccain|cavendish)\b/.test(
        full
      )
    ) {
      family = "frozen_meals";
    }
  }

  return { family, isFlavoredOrSpecialty, attrs, minimal, full, title };
}

/**
 * Audit déc. 2026 (§5.1) : les choix d'une offre « A, B OU C » (titre seulement, sans les
 * parenthèses : « (300 ou 320 g) » n'est pas un choix de produit).
 */
function splitLotOptions(name: string): string[] {
  const fr = frenchTitle(name)
    .replace(/\([^)]*\)/g, " ")
    .replace(/[«»"“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/\s(?:ou|or)\s/.test(fr)) return [fr];
  return fr
    .split(/\s+(?:ou\/or|ou|or)\s+|,\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

const CHEESE_KIND_RULES: Array<[string, RegExp]> = [
  ["feta", /\bfeta\b/],
  ["raclette", /\braclette\b/],
  ["brie", /\b(brie|camembert)\b/],
  ["bleu", /\b(?<!menu )(bleu|blue|gorgonzola|roquefort|stilton)\b/],
  ["chevre", /\b(chevre|goat)\b/],
  ["halloumi", /\bhalloumi\b/],
  ["paneer", /\bpaneer\b/],
  ["ricotta", /\bricotta\b/],
  ["cottage", /\bcottage\b/],
  ["mascarpone", /\bmascarpone\b/],
  ["bocconcini", /\b(bocconcini|burrata|fior di latte)\b/],
  ["grana", /\b(parmesan|parmigiano|reggiano|grana padano|pecorino|romano|asiago)\b/],
  ["suisse", /\b(suisse|emmental|emmenthal|gruyere|jarlsberg|swiss)\b/],
  ["gouda", /\b(gouda|edam)\b/],
  ["havarti", /\bhavarti\b/],
  ["provolone", /\bprovolone\b/],
  ["oka", /\boka\b/],
  ["grains", /\b(en grains|en crottes|curds?)\b/],
  ["fromage_frais", /\b(fromage frais|quark|labneh)\b/],
];
/** Cheddar, mozzarella, marbré, P'tit Québec… : les fromages de tous les jours, comparables entre eux. */
const CHEESE_EVERYDAY_RE = /\b(cheddar|marbre|mozzarella|brick|colby|monterey|jack|doux|mild|p'?tit quebec)\b/;

const FLOUR_KIND_RULES: Array<[string, RegExp]> = [
  ["mais", /\b(mais|masa|masarica|harina|cornmeal|polenta)\b/],
  ["manioc", /\b(manioc|cassava|tapioca|gari|attieke)\b/],
  ["riz", /\briz\b/],
  ["amande", /\bamandes?\b/],
  ["pois_chiches", /\b(pois chiches?|besan)\b/],
  ["coco", /\b(coco|noix de coco)\b/],
  ["sarrasin", /\bsarrasin\b/],
  ["seigle", /\bseigle\b/],
  ["epeautre", /\bepeautre\b/],
  ["avoine", /\bavoine\b/],
  ["sans_gluten", /\bsans gluten\b/],
  ["ble_entier", /\b(ble entier|whole wheat|integrale?)\b/],
];

const SEAFOOD_KIND_RULES: Array<[string, RegExp]> = [
  ["crevette", /\b(crevettes?|shrimps?|prawns?)\b/],
  ["homard", /\b(homards?|lobsters?)\b/],
  ["crabe", /\b(crabes?|crabs?)\b/],
  ["petoncle", /\b(petoncles?|scallops?)\b/],
  ["moule", /\b(moules?|mussels?)\b/],
  ["calmar", /\b(calmars?|calamars?|squid)\b/],
  ["poisson", /\b(poissons?|fish|tilapia|morue|aiglefin|truite|sole|goberge|pangasius|basa|fletan|dore|perchaude|merlu|turbot|vivaneau)\b/],
];

/** Sortes nommées dans le titre (français) ; la sorte « par défaut » quand rien n'est précisé. */
function productKinds(family: ProductFamily, name: string): string[] {
  const t = frenchTitle(name);
  const pick = (rules: Array<[string, RegExp]>) => rules.filter(([, re]) => re.test(t)).map(([k]) => k);
  if (family === "block_cheese" || family === "shredded_cheese" || family === "sliced_cheese") {
    const kinds = pick(CHEESE_KIND_RULES);
    if (CHEESE_EVERYDAY_RE.test(t) || kinds.length === 0) kinds.push("everyday");
    return Array.from(new Set(kinds));
  }
  if (family === "flour") {
    const kinds = pick(FLOUR_KIND_RULES);
    return kinds.length ? kinds : ["ble"];
  }
  if (family === "seafood_shrimp") {
    return pick(SEAFOOD_KIND_RULES);
  }
  return [];
}

export function classifyProductIdentity(input: ProductMatchInput): ProductIdentity {
  const core = classifyFamilyCore(input);
  const { attrs, full, minimal } = core;
  const brand = extractBrand(input.name, input.brand);
  const isOrganic = /\b(bio|biologique|biologiques|organic)\b/.test(full);
  const pricingBasis: "per_weight" | "fixed_pack" =
    attrs.pricingMode === "per_weight" || input.unitInfo?.rawUnit === "lb"
      ? "per_weight"
      : "fixed_pack";

  // Audit déc. 2026 (§5.1) : un lot « A OU B » de natures différentes garde la famille de son
  // produit vedette (le premier nommé) et le dit (`isMixedLot`).
  const lotFamilies: ProductFamily[] = [];
  const options = splitLotOptions(input.name);
  let headlineKnown = false;
  if (options.length >= 2) {
    for (const [index, option] of options.entries()) {
      // « … OU AU BROCOLI ET AU FROMAGE », « classique OU AU CHOCOLAT » : une saveur du même produit,
      // pas un deuxième produit.
      if (index > 0 && /^(?:a|au|aux|a la|a l['’ ]?|de|du|des|d['’]|en|avec|sans|saveurs?)\b/.test(option)) continue;
      const f = classifyFamilyCore({ name: option, price: input.price, merchant: input.merchant }).family;
      const known = f !== "other" && f !== "non_food";
      // Le produit vedette (premier nommé) doit être reconnu : sinon (« assiette de brochettes … servies
      // avec patates ou riz »), on garde la famille du titre entier.
      if (index === 0) headlineKnown = known;
      if (known && !lotFamilies.includes(f)) lotFamilies.push(f);
    }
  }
  const isMixedLot = lotFamilies.length >= 2 && headlineKnown && core.family !== "non_food";
  const family: ProductFamily = isMixedLot ? lotFamilies[0] : core.family;

  return {
    family,
    familyLabel: FAMILY_META[family].label,
    prepForm: attrs.prepForm,
    isOrganic,
    isFlavoredOrSpecialty: core.isFlavoredOrSpecialty,
    pricingBasis,
    aisle: minimal.aisle,
    brand,
    isMixedLot,
    lotFamilies: isMixedLot ? lotFamilies : [family],
    kinds: productKinds(family, input.name),
    containsPork: textContainsPork(`${input.name} ${input.description ?? ""}`),
  };
}

const GENERIC_STOPWORDS = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "ou",
  "et",
  "au",
  "aux",
  "en",
  "avec",
  "sans",
  "pour",
  "sur",
  "par",
  "chac",
  "chacun",
  "format",
  "familial",
  "varietes",
  "variete",
  "selectionnees",
  "selectionnes",
  "choisis",
  "emballage",
  "paquet",
  "produit",
  "produits",
  "original",
  "originale",
  "classique",
  "regular",
  "regulier",
  "reguliere",
  "qualite",
  "quebec",
  "canada",
  "frais",
  "fraiche",
  "fraiches",
  "surgele",
  "surgelee",
  "surgeles",
  "surgelees",
  "refrigere",
  "refrigeree",
  "refrigeres",
  "refrigerees",
  "sale",
  "salee",
  "non",
  "doux",
  "pur",
  "pure",
  "purs",
  "100",
]);

function stripBrandFromTokens(tokens: string[], brand: DetectedBrand | null): string[] {
  if (!brand) return tokens;
  const brandWords = new Set(
    normalizeSearchText(brand.label)
      .split(/[^a-z0-9]+/)
      .concat(brand.key.split(/[^a-z0-9]+/))
      .filter((w) => w.length >= 2)
  );
  return tokens.filter((t) => !brandWords.has(t));
}

function tokenizeFoodCore(text: string): string[] {
  return normalizeSearchText(text)
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|lb|lbs|oz|un|pk|pack)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 3 && !GENERIC_STOPWORDS.has(w));
}

function detectFormatDiffers(
  targetUnit?: NormalizedUnitInfo | null,
  candUnit?: NormalizedUnitInfo | null
): boolean {
  if (!targetUnit || !candUnit) return false;
  if (targetUnit.rawUnit !== candUnit.rawUnit) return false;
  if (targetUnit.rawUnit === "lb") return false;
  if (targetUnit.quantity <= 0 || candUnit.quantity <= 0) return false;
  const ratio =
    Math.max(targetUnit.quantity, candUnit.quantity) /
    Math.min(targetUnit.quantity, candUnit.quantity);
  return ratio >= 1.35;
}

function passesComparablePriceOrUnitFence(
  target: ProductMatchInput,
  candidate: ProductMatchInput
): boolean {
  if (candidate.price === null || !Number.isFinite(candidate.price) || candidate.price <= 0) {
    return false;
  }
  if (target.price === null || !Number.isFinite(target.price) || target.price <= 0) {
    return true;
  }

  // Prefer unit-price comparison when BOTH share g or ml scale (handles Tropicana 325ml @ $2 vs 1.36L @ $3.97 vs 2.63L @ $7.97!)
  const t100g = target.unitInfo?.per100g ?? null;
  const c100g = candidate.unitInfo?.per100g ?? null;
  if (t100g && c100g && t100g > 0 && c100g > 0) {
    const unitRatio = c100g / t100g;
    return unitRatio >= 0.32 && unitRatio <= 2.9;
  }

  const t100ml = target.unitInfo?.per100ml ?? null;
  const c100ml = candidate.unitInfo?.per100ml ?? null;
  if (t100ml && c100ml && t100ml > 0 && c100ml > 0) {
    const unitRatio = c100ml / t100ml;
    return unitRatio >= 0.3 && unitRatio <= 3.1;
  }

  const tPerU = target.unitInfo?.perUnit ?? null;
  const cPerU = candidate.unitInfo?.perUnit ?? null;
  if (tPerU && cPerU && tPerU > 0 && cPerU > 0) {
    const unitRatio = cPerU / tPerU;
    return unitRatio >= 0.35 && unitRatio <= 2.8;
  }

  // Fallback to total price ratio fence when unit sizes are unavailable
  const priceRatio = candidate.price / target.price;
  return priceRatio >= 0.42 && priceRatio <= 2.35;
}

/**
 * Evaluates whether a candidate flyer item is truly comparable to the target product.
 * Supports BOTH cross-brand comparison (default) AND same-brand filtering (`isSameBrand`).
 */
export function evaluateProductMatch(
  target: ProductMatchInput,
  candidate: ProductMatchInput
): ProductMatchResult {
  if (candidate.isRebateOnly || candidate.price === null || candidate.price <= 0) {
    return {
      compatible: false,
      score: 0,
      isSameBrand: false,
      isExactMatch: false,
      formatDiffers: false,
      reason: "rebate_only_or_unpriced",
    };
  }

  const tId = classifyProductIdentity(target);
  const cId = classifyProductIdentity(candidate);

  const isSameBrand = Boolean(tId.brand && cId.brand && tId.brand.key === cId.brand.key);
  const formatDiffers = detectFormatDiffers(target.unitInfo, candidate.unitInfo);

  // 0. V3.5 (P0-3) : un article non alimentaire n'est JAMAIS comparable à un aliment (et inversement).
  if ((tId.family === "non_food") !== (cId.family === "non_food")) {
    return {
      compatible: false,
      score: 0,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: "non_food_mismatch",
    };
  }

  // 0b. Audit déc. 2026 (§5.1) : un lot de natures différentes (« œufs OU lait 1 L », « miel OU café »)
  // n'est jamais présenté comme le même produit qu'un article simple.
  if (cId.isMixedLot && !tId.isMixedLot) {
    return {
      compatible: false,
      score: 0.05,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: `mixed_lot_candidate:${cId.lotFamilies.join("+")}`,
    };
  }

  // 0c. Audit déc. 2026 (§5.2) : jamais de porc parmi les équivalents d'un produit qui n'en contient pas.
  if (cId.containsPork && !tId.containsPork) {
    return {
      compatible: false,
      score: 0,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: "contains_pork",
    };
  }

  // 1. Hard family mismatch (e.g. dairy_butter vs flavored_butter/vegan_butter; chicken_breaded_frozen vs chicken_breast_raw!)
  if (tId.family !== "other" && cId.family !== "other" && tId.family !== cId.family) {
    return {
      compatible: false,
      score: 0,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: `family_mismatch:${tId.family}!=${cId.family}`,
    };
  }

  // 2. If target has a strict known family, reject unrelated "other" candidates (e.g. chicken soup or croissant vs butter)
  if (tId.family !== "other" && cId.family === "other") {
    return {
      compatible: false,
      score: 0.05,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: `candidate_outside_family:${tId.family}`,
    };
  }

  // 2b. Audit déc. 2026 (§5.1) : même famille, mais pas la même sorte (raclette ≠ feta, farine de blé ≠
  // farine de maïs, crevettes ≠ lot « poisson OU crevettes »). Les sortes du candidat doivent toutes
  // être offertes par le produit de départ.
  if (
    tId.family === cId.family &&
    tId.kinds.length > 0 &&
    cId.kinds.length > 0 &&
    !cId.kinds.every((k) => tId.kinds.includes(k))
  ) {
    return {
      compatible: false,
      score: 0.1,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: `kind_mismatch:${tId.kinds.join("+")}!=${cId.kinds.join("+")}`,
    };
  }

  // 2c. Audit déc. 2026 (§5.3) : bœuf haché extra-maigre, maigre, mi-maigre et régulier ne sont pas
  // comparés entre eux quand les deux offres précisent leur teneur en gras.
  if (tId.family === "ground_beef" && cId.family === "ground_beef") {
    const tLean = classifyItemAttributes(makeMinimalFlyerItem(target)).beefLean;
    const cLean = classifyItemAttributes(makeMinimalFlyerItem(candidate)).beefLean;
    const explicit = (v: typeof tLean) => v !== null && v !== "unspecified";
    if (explicit(tLean) && explicit(cLean) && tLean !== cLean) {
      return {
        compatible: false,
        score: 0.2,
        isSameBrand,
        isExactMatch: false,
        formatDiffers,
        reason: `fat_level_mismatch:${tLean}!=${cLean}`,
      };
    }
  }

  // 3. Hard meat/poultry prepForm mismatch (raw_fresh vs breaded_frozen vs deli_sliced vs canned_pantry)
  if (
    (tId.prepForm !== "other" || cId.prepForm !== "other") &&
    tId.prepForm !== cId.prepForm
  ) {
    return {
      compatible: false,
      score: 0,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: `prep_mismatch:${tId.prepForm}!=${cId.prepForm}`,
    };
  }

  // 4. Separate Organic vs Conventional when comparing known grocery staples (e.g. Natrel Bio 250g vs regular 454g butter)
  if (tId.family !== "other" && tId.isOrganic !== cId.isOrganic) {
    return {
      compatible: false,
      score: 0.15,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: "organic_mismatch",
    };
  }

  // 5. Never compare a fixed-pack item (e.g. boxed breaded chicken nuggets) against a raw per-lb weight item
  if (
    tId.pricingBasis === "fixed_pack" &&
    cId.pricingBasis === "per_weight" &&
    tId.family !== "chicken_breast_raw" &&
    tId.family !== "ground_beef" &&
    tId.family !== "salmon_fresh"
  ) {
    return {
      compatible: false,
      score: 0.1,
      isSameBrand,
      isExactMatch: false,
      formatDiffers: true,
      reason: "pricing_basis_mismatch",
    };
  }

  // 6. Price / unit-price fence (protects against huge bulk boxes or unrelated mini items)
  if (!passesComparablePriceOrUnitFence(target, candidate)) {
    return {
      compatible: false,
      score: 0.2,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: "outside_price_or_unit_fence",
    };
  }

  // 7. Same known grocery family! Both cross-brand AND same-brand are genuinely comparable!
  if (tId.family !== "other" && tId.family === cId.family) {
    // Sub-check for raw chicken breast: keep boneless vs bone-in aligned when both explicitly specify bone style
    if (tId.family === "chicken_breast_raw") {
      const tAttrs = classifyItemAttributes(makeMinimalFlyerItem(target));
      const cAttrs = classifyItemAttributes(makeMinimalFlyerItem(candidate));
      if (
        tAttrs.boneStyle !== "unknown" &&
        cAttrs.boneStyle !== "unknown" &&
        tAttrs.boneStyle !== cAttrs.boneStyle
      ) {
        return {
          compatible: false,
          score: 0.2,
          isSameBrand,
          isExactMatch: false,
          formatDiffers,
          reason: "bone_style_mismatch",
        };
      }
    }

    const score = isSameBrand ? (formatDiffers ? 0.88 : 0.98) : formatDiffers ? 0.76 : 0.86;
    return {
      compatible: true,
      score,
      isSameBrand,
      isExactMatch: isSameBrand || !formatDiffers,
      formatDiffers,
      reason: `same_family:${tId.family}`,
    };
  }

  // 8. Generic product fallback (family === "other"): match on brand-stripped food core words
  const tCore = new Set(stripBrandFromTokens(tokenizeFoodCore(target.name), tId.brand));
  const cCore = new Set(stripBrandFromTokens(tokenizeFoodCore(candidate.name), cId.brand));

  if (tCore.size === 0 || cCore.size === 0) {
    // Fallback to raw tokens if brand was the entire name
    if (isSameBrand) {
      return {
        compatible: true,
        score: 0.75,
        isSameBrand: true,
        isExactMatch: true,
        formatDiffers,
        reason: "same_brand_only_fallback",
      };
    }
    return {
      compatible: false,
      score: 0,
      isSameBrand: false,
      isExactMatch: false,
      formatDiffers,
      reason: "empty_core_tokens",
    };
  }

  let shared = 0;
  for (const w of tCore) {
    if (cCore.has(w)) shared += 1;
  }

  const minLen = Math.min(tCore.size, cCore.size);
  const unionLen = new Set([...tCore, ...cCore]).size;
  const coverage = shared / Math.max(1, minLen);
  const jaccard = shared / Math.max(1, unionLen);

  // Require meaningful food-word agreement
  const passesCore =
    (minLen === 1 && shared === 1) ||
    (minLen >= 2 && shared >= 2) ||
    (isSameBrand && shared >= 1 && coverage >= 0.5);

  if (!passesCore) {
    return {
      compatible: false,
      score: jaccard * 0.4,
      isSameBrand,
      isExactMatch: false,
      formatDiffers,
      reason: "insufficient_core_overlap",
    };
  }

  const score = Math.min(
    0.98,
    jaccard * 0.45 + coverage * 0.45 + (isSameBrand ? 0.15 : 0) - (formatDiffers ? 0.08 : 0)
  );
  return {
    compatible: score >= 0.42,
    score,
    isSameBrand,
    isExactMatch: isSameBrand || score >= 0.72,
    formatDiffers,
    reason: "generic_core_match",
  };
}

/**
 * Builds optimal multi-query Flipp search terms that ALWAYS find:
 *  1) Generic equivalent products across ALL Quebec brands (e.g. "Beurre Gay Lea" -> "beurre")
 *  2) Same-brand offers across banners (e.g. "beurre gay lea" or "tropicana jus")
 */
export function buildComparisonSearchQueries(
  name: string,
  explicitBrand?: string | null,
  description?: string | null
): string[] {
  const identity = classifyProductIdentity({
    name,
    brand: explicitBrand,
    description,
    price: null,
  });

  const queries: string[] = [];

  // 1. Canonical family queries (guarantees ALL brands of butter / breaded chicken / orange juice are fetched!)
  if (identity.family !== "other") {
    for (const q of FAMILY_META[identity.family].queries) {
      queries.push(q);
    }
  }

  // 2. Clean non-brand core words (handles "Beurre Gay Lea" -> "beurre", "Lanières ou pépites..." -> "pepites poulet")
  const primarySegment = name.replace(/\bou\s+[^,|/]+?(?=\s+(?:de|du|des|d'|au|aux)\b)/i, " ");
  const coreWords = stripBrandFromTokens(tokenizeFoodCore(primarySegment), identity.brand);
  if (coreWords.length >= 2) {
    queries.push(coreWords.slice(0, 2).join(" "));
  } else if (coreWords.length === 1 && coreWords[0].length >= 4) {
    queries.push(coreWords[0]);
  }

  // 3. Brand + core product query (guarantees exact same-brand offers across Quebec banners!)
  if (identity.brand) {
    const brandQueryToken = identity.brand.key === "pc" ? "choix du president" : identity.brand.key;
    const brandCore = coreWords.slice(0, 2);
    const brandQ = [brandQueryToken, ...brandCore].join(" ").trim();
    if (brandQ.length >= 3) {
      queries.push(brandQ);
    }
  }

  // Fallback if everything was stripped
  if (queries.length === 0) {
    const fallback = normalizeSearchText(name)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
      .slice(0, 2)
      .join(" ");
    if (fallback) queries.push(fallback);
  }

  return Array.from(new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 3))).slice(0, 3);
}
