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
import type {
  FlyerItem,
  LoyaltyProgram,
  PlannerResponse,
  PlannerStapleResult,
  StapleItem,
  TripSimulationOption,
} from "@/lib/types";

export const dynamic = "force-dynamic";

function cheapestLineOffer(
  r: PlannerStapleResult,
  activeLoyalty: Set<LoyaltyProgram>
): PlannerStapleResult["alternativeOffers"][number] | null {
  const pool = r.alternativeOffers.length ? r.alternativeOffers : r.bestActive ? [r.bestActive] : [];
  let best: PlannerStapleResult["alternativeOffers"][number] | null = null;
  let bestCost = Infinity;
  for (const o of pool) {
    const cost = plannerLineCost(o, r.staple.quantity, activeLoyalty);
    if (cost < bestCost) {
      bestCost = cost;
      best = o;
    }
  }
  return best;
}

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
    const pricedStaples = results.filter((r) => r.alternativeOffers.length > 0);
    const totalItems = pricedStaples.length;

    // Collect candidate merchants present across results
    const merchantFrequency = new Map<string, number>();
    for (const r of pricedStaples) {
      const seen = new Set<string>();
      for (const off of r.alternativeOffers) {
        if (!seen.has(off.merchant)) {
          seen.add(off.merchant);
          merchantFrequency.set(off.merchant, (merchantFrequency.get(off.merchant) ?? 0) + 1);
        }
      }
    }

    const topMerchants = Array.from(merchantFrequency.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([m]) => m);

    const priceAtStore = (r: PlannerStapleResult, store: string): number => {
      const exact = r.alternativeOffers.find(
        (o) => o.merchant.toLowerCase() === store.toLowerCase()
      );
      if (exact) return plannerLineCost(exact, r.staple.quantity, activeLoyalty);
      // Fallback estimate if store doesn't have it on flyer this week (~18% above cheapest flyer)
      const cheapestOffer = cheapestLineOffer(r, activeLoyalty) ?? r.alternativeOffers[0];
      const cheapest = plannerLineCost(cheapestOffer, r.staple.quantity, activeLoyalty);
      return Math.round(cheapest * 1.18 * 100) / 100;
    };

    // Single-store simulations
    const singleStoreTotals = topMerchants.map((store) => {
      let sum = 0;
      let covered = 0;
      for (const r of pricedStaples) {
        if (r.alternativeOffers.some((o) => o.merchant === store)) covered += 1;
        sum += priceAtStore(r, store);
      }
      return { store, total: Math.round(sum * 100) / 100, covered };
    });

    const worstSingle = singleStoreTotals.length
      ? Math.max(...singleStoreTotals.map((s) => s.total))
      : 0;

    const bestSingle = [...singleStoreTotals].sort((a, b) => a.total - b.total)[0] ?? null;

    // Best 2-store combo
    let bestTwo: { stores: [string, string]; total: number; covered: number } | null = null;
    for (let i = 0; i < topMerchants.length; i++) {
      for (let j = i + 1; j < topMerchants.length; j++) {
        const s1 = topMerchants[i];
        const s2 = topMerchants[j];
        let sum = 0;
        let covered = 0;
        for (const r of pricedStaples) {
          const p1 = priceAtStore(r, s1);
          const p2 = priceAtStore(r, s2);
          sum += Math.min(p1, p2);
          if (r.alternativeOffers.some((o) => o.merchant === s1 || o.merchant === s2)) {
            covered += 1;
          }
        }
        const total = Math.round(sum * 100) / 100;
        if (!bestTwo || total < bestTwo.total) {
          bestTwo = { stores: [s1, s2], total, covered };
        }
      }
    }

    // 1-stop Imbattable at preferred priceMatchStore (gets best flyer price across all stores!)
    let optimalTotal = 0;
    let priceMatchCount = 0;
    let loyaltySavingsApplied = 0;
    for (const r of pricedStaples) {
      // Audit 11 déc. (I1) : on prend l'offre la moins chère pour la quantité voulue (même calcul
      // que les autres options), pas celle au meilleur prix unitaire, sinon 1 arrêt coûtait plus.
      const best = cheapestLineOffer(r, activeLoyalty);
      if (!best) continue;
      optimalTotal += plannerLineCost(best, r.staple.quantity, activeLoyalty);
      loyaltySavingsApplied +=
        plannerLineCost(best, r.staple.quantity, new Set()) -
        plannerLineCost(best, r.staple.quantity, activeLoyalty);
      if (best.merchant.toLowerCase() !== priceMatchStore.toLowerCase()) {
        priceMatchCount += 1;
      }
    }
    optimalTotal = Math.round(optimalTotal * 100) / 100;

    const simulations: TripSimulationOption[] = [];

    if (totalItems > 0) {
      simulations.push({
        mode: "price_match_one_stop",
        title: `1 seul arrêt chez ${priceMatchStore} + Imbattables`,
        stores: [priceMatchStore],
        estimatedTotal: optimalTotal,
        coveredItems: totalItems,
        totalItems,
        priceMatchCount,
        savingsVsWorst: Math.max(0, Math.round((worstSingle - optimalTotal) * 100) / 100),
      });

      if (bestTwo) {
        simulations.push({
          mode: "two_stores",
          title: `Tournée 2 arrêts (${bestTwo.stores[0]} + ${bestTwo.stores[1]})`,
          stores: bestTwo.stores,
          estimatedTotal: bestTwo.total,
          coveredItems: bestTwo.covered,
          totalItems,
          priceMatchCount: 0,
          savingsVsWorst: Math.max(0, Math.round((worstSingle - bestTwo.total) * 100) / 100),
        });
      }

      if (bestSingle) {
        simulations.push({
          mode: "single_store",
          title: `Tout acheter chez ${bestSingle.store} (sans Imbattable)`,
          stores: [bestSingle.store],
          estimatedTotal: bestSingle.total,
          coveredItems: bestSingle.covered,
          totalItems,
          priceMatchCount: 0,
          savingsVsWorst: Math.max(0, Math.round((worstSingle - bestSingle.total) * 100) / 100),
        });
      }
    }

    // Audit 11 déc. (I1) : « Meilleur choix » = vraiment le total le plus bas.
    simulations.sort((a, b) => a.estimatedTotal - b.estimatedTotal);

    const response: PlannerResponse = {
      postalCode,
      results,
      simulations,
      hasPreviewFlyers,
      estimatedOptimalTotal: optimalTotal,
      loyaltySavingsApplied: Math.max(0, Math.round(loyaltySavingsApplied * 100) / 100),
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
