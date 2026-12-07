import type {
  AnnotatedBarcodeOffer,
  BarcodeOfferMatchLevel,
  BarcodeOfferTimingStatus,
  BarcodePromoVerdict,
  BarcodePromoVerdictStatus,
  ScannedProductProfile,
} from "./barcode-matcher";
import { normalizeBarcodeForLookup, type BarcodeSymbology } from "./barcode-utils";
import type { FlyerItem } from "./types";

/**
 * V3.5 (P0-1) + V4.4 — Normalisation défensive de la réponse `/api/barcode/[code]`.
 * Garantit TOUJOURS un tableau `offers` et `annotatedOffers` (même sur `{ error }`, `null`,
 * HTML d'erreur ou JSON inattendu) afin que `BarcodeScannerModal` ne plante jamais.
 */
export interface BarcodeLookupResult {
  found: boolean;
  code: string;
  formattedCode: string;
  symbology: BarcodeSymbology;
  checkDigitValid: boolean;
  error?: string;
  searchQueryUsed?: string;
  queriesTried?: string[];
  product?: ScannedProductProfile;
  promoVerdict?: BarcodePromoVerdict;
  annotatedOffers: AnnotatedBarcodeOffer[];
  offers: FlyerItem[];
}

const VALID_MATCH_LEVELS = new Set<Exclude<BarcodeOfferMatchLevel, "mismatch">>([
  "exact",
  "variant",
  "equivalent",
]);

const VALID_TIMING_STATUSES = new Set<BarcodeOfferTimingStatus>(["active", "upcoming", "expired"]);

const VALID_VERDICT_STATUSES = new Set<BarcodePromoVerdictStatus>([
  "on_sale_now",
  "upcoming_sale",
  "variant_only",
  "equivalent_only",
  "not_on_sale",
]);

function isValidFlyerItem(v: unknown): v is FlyerItem {
  return !!v && typeof v === "object" && typeof (v as FlyerItem).name === "string";
}

export function normalizeBarcodeLookupResult(data: unknown, code: string): BarcodeLookupResult {
  const raw = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const resolvedCode = typeof raw.code === "string" && raw.code ? raw.code : code;
  const normBarcode = normalizeBarcodeForLookup(resolvedCode);

  const offers = Array.isArray(raw.offers)
    ? (raw.offers as unknown[]).filter(isValidFlyerItem)
    : [];

  const annotatedOffers: AnnotatedBarcodeOffer[] = Array.isArray(raw.annotatedOffers)
    ? (raw.annotatedOffers as unknown[])
        .map((entry): AnnotatedBarcodeOffer | null => {
          if (!entry || typeof entry !== "object") return null;
          const e = entry as Record<string, unknown>;
          if (!isValidFlyerItem(e.offer)) return null;
          const matchLevel = VALID_MATCH_LEVELS.has(
            e.matchLevel as Exclude<BarcodeOfferMatchLevel, "mismatch">
          )
            ? (e.matchLevel as Exclude<BarcodeOfferMatchLevel, "mismatch">)
            : "equivalent";
          const timingStatus = VALID_TIMING_STATUSES.has(e.timingStatus as BarcodeOfferTimingStatus)
            ? (e.timingStatus as BarcodeOfferTimingStatus)
            : "active";
          return {
            offer: e.offer,
            matchLevel,
            matchScore: typeof e.matchScore === "number" ? e.matchScore : 50,
            matchLabel: typeof e.matchLabel === "string" ? e.matchLabel : "Offre trouvée",
            matchReasons: Array.isArray(e.matchReasons)
              ? e.matchReasons.filter((r): r is string => typeof r === "string")
              : [],
            caution: typeof e.caution === "string" ? e.caution : null,
            timingStatus,
            timingLabel: typeof e.timingLabel === "string" ? e.timingLabel : "En cours",
          };
        })
        .filter((x): x is AnnotatedBarcodeOffer => x !== null)
    : offers.map((offer) => ({
        offer,
        matchLevel: "exact" as const,
        matchScore: 70,
        matchLabel: "Offre trouvée",
        matchReasons: [],
        caution: null,
        timingStatus: "active" as const,
        timingLabel: "En cours",
      }));

  const p = raw.product as Record<string, unknown> | undefined;
  const product: ScannedProductProfile | undefined =
    p && typeof p === "object" && typeof p.name === "string"
      ? {
          name: String(p.name),
          englishName: typeof p.englishName === "string" ? p.englishName : undefined,
          brand: typeof p.brand === "string" ? p.brand : "",
          quantity: typeof p.quantity === "string" ? p.quantity : "",
          categories: Array.isArray(p.categories)
            ? p.categories.filter((c): c is string => typeof c === "string")
            : undefined,
          imageUrl: typeof p.imageUrl === "string" ? p.imageUrl : null,
          isHalalLabeled: p.isHalalLabeled === true,
          nutriscoreGrade: typeof p.nutriscoreGrade === "string" ? p.nutriscoreGrade : null,
          allergens: Array.isArray(p.allergens)
            ? p.allergens.filter((a): a is string => typeof a === "string")
            : undefined,
          ingredientsPreview:
            typeof p.ingredientsPreview === "string" ? p.ingredientsPreview : null,
          source: typeof p.source === "string" ? p.source : undefined,
          isFood: typeof p.isFood === "boolean" ? p.isFood : undefined,
        }
      : undefined;

  const pv = raw.promoVerdict as Record<string, unknown> | undefined;
  const promoVerdict: BarcodePromoVerdict | undefined =
    pv &&
    typeof pv === "object" &&
    VALID_VERDICT_STATUSES.has(pv.status as BarcodePromoVerdictStatus) &&
    typeof pv.headline === "string"
      ? {
          status: pv.status as BarcodePromoVerdictStatus,
          headline: pv.headline,
          subtext: typeof pv.subtext === "string" ? pv.subtext : "",
          expiredFilteredCount:
            typeof pv.expiredFilteredCount === "number" ? pv.expiredFilteredCount : 0,
          exactActiveCount: typeof pv.exactActiveCount === "number" ? pv.exactActiveCount : 0,
          exactUpcomingCount: typeof pv.exactUpcomingCount === "number" ? pv.exactUpcomingCount : 0,
          variantCount: typeof pv.variantCount === "number" ? pv.variantCount : 0,
          equivalentCount: typeof pv.equivalentCount === "number" ? pv.equivalentCount : 0,
        }
      : undefined;

  const error =
    typeof raw.error === "string" && raw.error.trim()
      ? raw.error
      : !product && offers.length === 0
        ? "Produit introuvable pour ce code-barres."
        : undefined;

  return {
    found: raw.found === true && !!product,
    code: resolvedCode,
    formattedCode:
      typeof raw.formattedCode === "string" && raw.formattedCode
        ? raw.formattedCode
        : normBarcode.formattedDisplay,
    symbology:
      typeof raw.symbology === "string" && raw.symbology
        ? (raw.symbology as BarcodeSymbology)
        : normBarcode.symbology,
    checkDigitValid:
      typeof raw.checkDigitValid === "boolean" ? raw.checkDigitValid : normBarcode.checkDigitValid,
    error,
    searchQueryUsed: typeof raw.searchQueryUsed === "string" ? raw.searchQueryUsed : undefined,
    queriesTried: Array.isArray(raw.queriesTried)
      ? raw.queriesTried.filter((q): q is string => typeof q === "string")
      : undefined,
    product,
    promoVerdict,
    annotatedOffers,
    offers,
  };
}
