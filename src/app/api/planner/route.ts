import { NextRequest, NextResponse } from "next/server";
import { sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";
import { formatCAD } from "@/lib/pricing";
import type {
  FlyerItem,
  LoyaltyProgram,
  PlannerResponse,
  PlannerStapleResult,
  StapleItem,
  TripSimulationOption,
} from "@/lib/types";

export const dynamic = "force-dynamic";

function effectivePrice(item: FlyerItem, activeLoyalty: Set<LoyaltyProgram>): number | null {
  if (item.price === null) return null;
  if (
    item.loyaltyInfo &&
    item.loyaltyInfo.netPrice !== null &&
    activeLoyalty.has(item.loyaltyInfo.program)
  ) {
    return item.loyaltyInfo.netPrice;
  }
  return item.price;
}

const MEAT_PATTERN = /\b(poulet|boeuf|bœuf|agneau|veau|dinde|viande|haché|hache|steak|saucisse|merguez|escalope|bifteck)\b/i;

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
        const shouldPreferHalal =
          Boolean(staple.halalOnly) || (halalPreference && MEAT_PATTERN.test(staple.query));
        const searchQuery =
          shouldPreferHalal && !staple.query.toLowerCase().includes("halal")
            ? `${staple.query} halal`
            : staple.query;

        let rawOffers = await searchFlyerItems(searchQuery, postalCode).catch(() => []);
        // If halal-specific search had zero results, fall back to base query excluding pork/alcohol
        if (rawOffers.length === 0 && searchQuery !== staple.query) {
          rawOffers = await searchFlyerItems(staple.query, postalCode).catch(() => []);
        }

        const filtered = rawOffers.filter((it) => {
          if (it.price === null || it.price <= 0) return false;
          if (shouldPreferHalal || halalPreference) {
            const low = it.name.toLowerCase();
            if (/\b(porc|pork|bacon|jambon|ham|bière|biere|vin )\b/.test(low)) return false;
          }
          return true;
        });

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

        const sortByBest = (arr: FlyerItem[]) =>
          [...arr].sort((a, b) => {
            const pa = effectivePrice(a, activeLoyalty) ?? 999;
            const pb = effectivePrice(b, activeLoyalty) ?? 999;
            return pa - pb;
          });

        const sortedActive = sortByBest(activeOffers);
        const sortedPreview = sortByBest(previewOffers);

        const bestActive = sortedActive[0] ?? null;
        const bestPreview = sortedPreview[0] ?? null;

        let timingAdvice: PlannerStapleResult["timingAdvice"] = "neutral";
        let timingMessage = bestActive
          ? `Meilleur prix actuel chez ${bestActive.merchant} (${formatCAD(
              effectivePrice(bestActive, activeLoyalty)
            )}).`
          : "Aucun rabais en circulaire cette semaine.";

        if (bestActive && bestPreview) {
          const pAct = effectivePrice(bestActive, activeLoyalty) ?? 999;
          const pPre = effectivePrice(bestPreview, activeLoyalty) ?? 999;
          const diff = Math.round((pAct - pPre) * 100) / 100;
          if (diff >= 0.35) {
            timingAdvice = "wait_next_week";
            timingMessage = `Attends jeudi : baisse de ${formatCAD(diff)} prévue chez ${
              bestPreview.merchant
            } (${formatCAD(pPre)}) !`;
          } else if (diff <= -0.35) {
            timingAdvice = "buy_now";
            timingMessage = `Achète avant mercredi minuit : ${formatCAD(Math.abs(diff))} moins cher cette semaine (${bestActive.merchant}) !`;
          }
        } else if (!bestActive && bestPreview) {
          timingAdvice = "wait_next_week";
          timingMessage = `En spécial dès jeudi chez ${bestPreview.merchant} (${formatCAD(
            effectivePrice(bestPreview, activeLoyalty)
          )}).`;
        } else if (bestActive) {
          const vt = bestActive.validTo ? Date.parse(bestActive.validTo) : NaN;
          if (!Number.isNaN(vt) && vt - now <= 48 * 3600 * 1000 && vt > now) {
            timingAdvice = "buy_now";
            timingMessage = `Se termine bientôt chez ${bestActive.merchant} — à prendre avant mercredi soir !`;
          }
        }

        return {
          staple,
          bestActive,
          bestPreview,
          timingAdvice,
          timingMessage,
          alternativeOffers: sortedActive.slice(0, 6),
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
      if (exact) return (effectivePrice(exact, activeLoyalty) ?? 0) * r.staple.quantity;
      // Fallback estimate if store doesn't have it on flyer this week (~18% above cheapest flyer)
      const cheapest = effectivePrice(r.alternativeOffers[0], activeLoyalty) ?? 0;
      return Math.round(cheapest * 1.18 * r.staple.quantity * 100) / 100;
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
    for (const r of pricedStaples) {
      const best = r.bestActive ?? r.alternativeOffers[0];
      if (!best) continue;
      optimalTotal += (effectivePrice(best, activeLoyalty) ?? 0) * r.staple.quantity;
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

    const response: PlannerResponse = {
      postalCode,
      results,
      simulations,
      hasPreviewFlyers,
      estimatedOptimalTotal: optimalTotal,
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
