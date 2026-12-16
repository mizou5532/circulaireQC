import { matchesOfferTimingFilter, resolveOfferTiming } from "./offer-timing";
import { halalAttributeBaseQuery, isStrictlyRelevantToQuery, passesFoodGuard } from "./query-relevance";

/**
 * Audit 16 déc. 2026 (4.C2, volet client) : une recherche TAPÉE contenant « halal » est filtrée
 * côté serveur (recherche de base + prédicat 🌙). Remettre le régime à « Tous » ne peut donc pas
 * restaurer les offres non halal : l'écran doit le dire au lieu de laisser croire que le filtre
 * est retiré. Vrai quand la requête active force le halal par son texte même.
 */
export function queryForcesHalal(query: string): boolean {
  return halalAttributeBaseQuery(query) !== null;
}
import { filterItemsByRefinements, type RefinementSelections } from "./search-taxonomy";
import type { DietaryTag, FlyerItem, OfferTimingFilter } from "./types";

/**
 * Audit déc. 2026 (§3.2, §7.4) — Comparer : UN seul calcul pour les cartes et tous les compteurs.
 *
 * Avant, les pastilles de validité ignoraient les facettes (« 133 » pour 35 cartes), le bandeau du
 * régime comptait sur la liste brute (« 5 résultats » pour 2 cartes) et le menu des bannières
 * listait des enseignes sans aucune carte. Ici, chaque compteur applique TOUS les autres filtres
 * actifs ; seul le filtre qu'il décrit est retiré.
 */
export interface CompareFilterOptions {
  query: string;
  strictRelevance: boolean;
  /** Filtre de magasins actif (« Tous », favoris, filtre perso ou une bannière). */
  storeMatches: (merchant: string) => boolean;
  dietary: DietaryTag | "all";
  refinements: RefinementSelections;
  timingFilter: OfferTimingFilter;
  showExpired: boolean;
  now?: Date;
}

export interface CompareTimingCounts {
  active: number;
  upcoming: number;
  expired: number;
  /** « 📋 Tous » = en cours + semaine prochaine (les expirées ont leur propre compteur). */
  all: number;
}

export interface CompareFilterResult {
  /** Les cartes affichées (avant tri). */
  visible: FlyerItem[];
  timingCounts: CompareTimingCounts;
  /** Bannières ayant au moins une carte avec tous les autres filtres (menu « Par bannière »). */
  stores: string[];
  /** Nombre de cartes sans le filtre de régime (null quand aucun régime n'est choisi). */
  visibleWithoutDietary: number | null;
  /** Offres retirées par la « Précision stricte ». */
  excludedByRelevance: number;
}

export function filterCompareItems(raw: FlyerItem[], o: CompareFilterOptions): CompareFilterResult {
  const now = o.now ?? new Date();
  const refinedIds = new Set(filterItemsByRefinements(raw, o.refinements).map((i) => i.id));

  let excludedByRelevance = 0;
  const rows = raw
    .filter((i) => passesFoodGuard(i, o.query))
    .map((item) => {
      const relevant = !o.strictRelevance || isStrictlyRelevantToQuery(item, o.query);
      if (!relevant) excludedByRelevance += 1;
      const timing = resolveOfferTiming(
        {
          validFrom: item.validFrom,
          validTo: item.validTo,
          saleStory: item.saleStory,
          description: item.description,
          name: item.name,
        },
        now
      );
      return {
        item,
        relevant,
        store: o.storeMatches(item.merchant),
        diet: o.dietary === "all" || (item.dietaryTags ?? []).includes(o.dietary),
        refined: refinedIds.has(item.id),
        timing,
        timed: matchesOfferTimingFilter(timing, o.timingFilter, o.showExpired),
      };
    })
    .filter((r) => r.relevant);

  const timingCounts: CompareTimingCounts = { active: 0, upcoming: 0, expired: 0, all: 0 };
  const storeSet = new Set<string>();
  const visible: FlyerItem[] = [];
  let visibleWithoutDietary = 0;

  for (const r of rows) {
    if (r.store && r.diet && r.refined) {
      if (r.timing.isExpired) timingCounts.expired += 1;
      else if (r.timing.isUpcoming) timingCounts.upcoming += 1;
      else timingCounts.active += 1;
    }
    if (r.diet && r.refined && r.timed) storeSet.add(r.item.merchant);
    if (r.store && r.refined && r.timed) visibleWithoutDietary += 1;
    if (r.store && r.diet && r.refined && r.timed) visible.push(r.item);
  }
  // Les expirées ont leur propre compteur (bouton « expirées ») : elles ne gonflent aucune pastille,
  // donc « En cours » + « Semaine prochaine » = « Tous », toujours.
  timingCounts.all = timingCounts.active + timingCounts.upcoming;

  return {
    visible,
    timingCounts,
    stores: Array.from(storeSet).sort((a, b) => a.localeCompare(b, "fr-CA")),
    visibleWithoutDietary: o.dietary === "all" ? null : visibleWithoutDietary,
    excludedByRelevance,
  };
}

/**
 * Libellé de la pastille d'un filtre de précision actif (« bœuf haché → 🥩 Maigre »).
 * Chaque valeur que `buildRefinementSteps` peut proposer doit avoir le sien : sans lui, la pastille
 * affichait le code interne (« regular », « unspecified »).
 */
export const REFINEMENT_LABELS: Record<string, string> = {
  raw_fresh: "🥩 Viande fraîche",
  deli_sliced: "🥪 Charcuterie / tranché",
  breaded_frozen: "❄️ Pané / surgelé",
  marinated_cooked: "🥘 Mariné / cuit",
  canned_pantry: "🥫 Conserve / bouillon",
  boneless: "✨ Désossée (sans os)",
  bone_in: "🦴 Avec os / dos",
  skinless: "✨ Sans peau",
  skin_on: "🍗 Avec peau",
  per_weight: "⚖️ Au poids ($/lb)",
  fixed_pack: "📦 Emballage fixe",
  salted: "🧂 Salé",
  unsalted: "🧈 Non salé",
  block: "🧀 En bloc",
  shredded: "🧀 Râpé",
  slices: "🥪 En tranches",
  lactose_free: "🥛 Sans lactose",
  extra_lean: "🥩 Extra-maigre",
  lean: "🥩 Maigre",
  medium: "🥩 Mi-maigre",
  regular: "🥩 Régulier",
  unspecified: "❔ Gras non précisé",
  // Audit 16 déc. 2026 (5.C1) : seaux « Non précisé » des facettes os / peau / préparation.
  unknown: "❔ Non précisé",
  other: "❔ Non précisé",
  beans: "🫘 En grains",
  ground: "☕ Moulu",
  pods: "🧋 Capsules",
  instant: "⚡ Instantané",
  fresh: "🌱 Frais",
  frozen: "❄️ Surgelé",
  canned: "🥫 En conserve",
};
