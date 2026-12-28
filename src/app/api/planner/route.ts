import { NextRequest, NextResponse } from "next/server";
import { enrichFlyerItemsWithDetails, sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";
import { formatCAD } from "@/lib/pricing";
import {
  describePlannerUnit,
  effectivePlannerPrice,
  filterPlannerOffers,
  choosePlannerDimension,
  plannerHalalNote,
  plannerHalalScope,
  plannerLineCost,
  plannerRankValue,
  sortPlannerOffers,
} from "@/lib/planner-engine";
import { simulateTrips } from "@/lib/planner-trips";
import type {
  FlyerItem,
  LoyaltyProgram,
  PlannerResponse,
  PlannerStapleResult,
  StapleItem,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      postalCode?: string;
      staples?: StapleItem[];
      loyaltyCards?: LoyaltyProgram[];
      priceMatchStore?: string;
      halalPreference?: boolean;
    };

    const postalCode = sanitizePostalCode(body.postalCode);
    const staples = (body.staples ?? []).slice(0, 20);
    const activeLoyalty = new Set<LoyaltyProgram>(body.loyaltyCards ?? []);
    const priceMatchStore = body.priceMatchStore || "Maxi";
    const halalPreference = Boolean(body.halalPreference);

    if (!staples.length) {
      const empty: PlannerResponse = {
        postalCode,
        results: [],
        simulations: [],
        hasPreviewFlyers: false,
        estimatedOptimalTotal: 0,
      };
      return NextResponse.json(empty);
    }

    const now = Date.now();
    let hasPreviewFlyers = false;

    const results: PlannerStapleResult[] = await Promise.all(
      staples.map(async (staple) => {
        // Audit déc. 2026 (§7.5) : en Mode Halal (ou incontournable « Halal »), une viande doit porter le
        // badge 🌙 Halal — on cherche « X » ET « X halal » (le bœuf haché Adonis est badgé sans « halal »
        // dans son nom), jamais de repli sur une viande ordinaire ; lait, œufs… : sans porc, alcool ni gélatine.
        const halal = Boolean(staple.halalOnly) || halalPreference;
        const certified = halal && plannerHalalScope(staple.query) === "certified";
        const queries = certified
          ? Array.from(new Set([staple.query, /halal/i.test(staple.query) ? staple.query.replace(/\s*halal\s*/gi, " ").trim() : `${staple.query} halal`])).filter(Boolean)
          : [staple.query];
        const batches = await Promise.all(queries.map((q) => searchFlyerItems(q, postalCode).catch(() => [] as FlyerItem[])));
        const seen = new Set<string>();
        const rawOffers = batches.flat().filter((o) => {
          const key = `${o.flyerId}:${o.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        // V3.5 (P0-5) : garde alimentaire + intention de famille + bannières d'épicerie seulement
        const prefiltered = sortPlannerOffers(
          filterPlannerOffers(staple.query, rawOffers, { halal }),
          activeLoyalty
        );
        // Enrichissement Flipp /items/{id} des 5 meilleures candidates (formats 454 g, 4 L…) puis
        // nouveau filtrage (la description peut révéler « aromatisé », « 125 g »…) — ~150 ms en parallèle.
        const enrichedTop = await enrichFlyerItemsWithDetails(prefiltered.slice(0, 5), postalCode, 5).catch(
          () => prefiltered.slice(0, 5)
        );
        const filtered = [
          ...filterPlannerOffers(staple.query, enrichedTop, { halal }),
          ...prefiltered.slice(5),
        ];

        const activeOffers: FlyerItem[] = [];
        const previewOffers: FlyerItem[] = [];

        for (const off of filtered) {
          const vf = off.validFrom ? Date.parse(off.validFrom) : NaN;
          if (!Number.isNaN(vf) && vf > now) {
            previewOffers.push(off);
            hasPreviewFlyers = true;
          } else {
            activeOffers.push(off);
          }
        }

        // V3.5 (P0-5) : classement au vrai $/lb pour le vendu au poids, sinon au prix net
        const sortByBest = (arr: FlyerItem[]) => sortPlannerOffers(arr, activeLoyalty);

        const sortedActive = sortByBest(activeOffers);
        const sortedPreview = sortByBest(previewOffers);

        const bestActive = sortedActive[0] ?? null;
        const bestPreview = sortedPreview[0] ?? null;

        // V3.5 (P0-5) : comparaison semaine courante vs avant-première sur la MÊME base
        // ($/lb pour le vendu au poids, prix net sinon) + prix toujours affiché avec son unité.
        const dimension = choosePlannerDimension(filtered);
        const weightMode = dimension === "weight";
        const unitSuffix = dimension === "weight" ? "/lb" : dimension === "volume" ? "/100 ml" : "";
        const shownPrice = (o: FlyerItem) => {
          const eff = effectivePlannerPrice(o, activeLoyalty);
          const base = eff !== null && eff !== o.price ? `${formatCAD(eff)} net` : o.priceDisplay;
          if (weightMode && o.unitInfo?.perLb && o.unitInfo.rawUnit !== "lb") {
            return `${base} = ${formatCAD(plannerRankValue(o, activeLoyalty, "weight"))}/lb`;
          }
          return base;
        };

        let timingAdvice: PlannerStapleResult["timingAdvice"] = "neutral";
        let timingMessage = bestActive
          ? `Meilleur prix actuel chez ${bestActive.merchant} (${shownPrice(bestActive)}).`
          : certified && !bestPreview
            ? "Aucune offre halal certifiée en circulaire cette semaine."
            : "Aucun rabais en circulaire cette semaine.";

        const pActRaw = bestActive ? plannerRankValue(bestActive, activeLoyalty, dimension) : null;
        const pPreRaw = bestPreview ? plannerRankValue(bestPreview, activeLoyalty, dimension) : null;
        if (bestActive && bestPreview && pActRaw !== null && pPreRaw !== null) {
          const pAct = pActRaw;
          const pPre = pPreRaw;
          const diff = Math.round((pAct - pPre) * 100) / 100;
          if (diff >= 0.35) {
            timingAdvice = "wait_next_week";
            timingMessage = `Attends jeudi : baisse de ${formatCAD(diff)}${unitSuffix} prévue chez ${
              bestPreview.merchant
            } (${shownPrice(bestPreview)}) !`;
          } else if (diff <= -0.35) {
            timingAdvice = "buy_now";
            timingMessage = `Achète avant mercredi minuit : ${formatCAD(Math.abs(diff))}${unitSuffix} moins cher cette semaine (${bestActive.merchant}) !`;
          }
        } else if (!bestActive && bestPreview) {
          timingAdvice = "wait_next_week";
          timingMessage = `En spécial dès jeudi chez ${bestPreview.merchant} (${shownPrice(bestPreview)}).`;
        } else if (bestActive) {
          const vt = bestActive.validTo ? Date.parse(bestActive.validTo) : NaN;
          if (!Number.isNaN(vt) && vt - now <= 48 * 3600 * 1000 && vt > now) {
            timingAdvice = "buy_now";
            timingMessage = `Se termine bientôt chez ${bestActive.merchant} — à prendre avant mercredi soir !`;
          }
        }

        const unitSource = bestActive ?? bestPreview;
        return {
          staple,
          bestActive,
          bestPreview,
          timingAdvice,
          timingMessage,
          alternativeOffers: sortedActive.slice(0, 6),
          unitNote: unitSource ? describePlannerUnit(unitSource, staple.quantity) : null,
          bestLineCost: bestActive ? plannerLineCost(bestActive, staple.quantity, activeLoyalty) : null,
          halalNote: plannerHalalNote(staple.query, halal, Boolean(bestActive ?? bestPreview)),
        };
      })
    );

    // --- Feature #3: Chiffré 1 arrêt vs 2 arrêts vs 1 arrêt Imbattable ---
    const { simulations, optimalTotal, loyaltySavings } = simulateTrips(results, activeLoyalty, priceMatchStore);

    const response: PlannerResponse = {
      postalCode,
      results,
      simulations,
      hasPreviewFlyers,
      estimatedOptimalTotal: optimalTotal,
      loyaltySavingsApplied: loyaltySavings,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[API /planner]", error);
    return NextResponse.json(
      { error: "Erreur lors du calcul du planificateur de la semaine." },
      { status: 500 }
    );
  }
}
