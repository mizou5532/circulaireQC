"use client";

/**
 * Le plan de la semaine, tenu à jour tout seul : on demande au serveur seulement les articles qu'on ne
 * connaît pas encore, puis les totaux se calculent ici. Retirer ou remettre un article est immédiat.
 */
import { useEffect, useState } from "react";
import { simulateTrips } from "@/lib/planner-trips";
import type { LoyaltyProgram, PlannerResponse, PlannerStapleResult, StapleItem, TripSimulationOption } from "@/lib/types";

export interface WeeklyPlanOptions {
  postalCode: string;
  /** Articles à calculer (sans ceux que la personne a mis de côté). */
  staples: StapleItem[];
  loyaltyCards: LoyaltyProgram[];
  priceMatchStore: string;
  halalPreference: boolean;
}

export interface WeeklyPlan {
  results: PlannerStapleResult[];
  simulations: TripSimulationOption[];
  loyaltySavings: number;
  loading: boolean;
  failed: boolean;
  retry: () => void;
}

/** Articles demandés à la fois : les premiers résultats arrivent plus vite avec un gros panier. */
const BATCH = 10;
/** Au retour sur le site après ce délai, les prix sont redemandés. */
const MAX_AGE_MS = 3 * 60 * 60 * 1000;

type PlanContext = Pick<WeeklyPlanOptions, "postalCode" | "loyaltyCards" | "halalPreference">;
type PlanRequest = PlanContext & { priceMatchStore: string; staples: StapleItem[] };

function answerKey(ctx: PlanContext, s: StapleItem): string {
  return JSON.stringify([ctx.postalCode, [...ctx.loyaltyCards].sort(), ctx.halalPreference || s.halalOnly, s.query.trim().toLowerCase(), s.quantity]);
}

export function useWeeklyPlan({ postalCode, staples, loyaltyCards, priceMatchStore, halalPreference }: WeeklyPlanOptions): WeeklyPlan {
  const [answers, setAnswers] = useState<Record<string, { result: PlannerStapleResult; at: number }>>({});
  const [failedRequest, setFailedRequest] = useState<string | null>(null);

  const ctx: PlanContext = { postalCode, loyaltyCards, halalPreference };
  const missing = staples.filter((s) => !answers[answerKey(ctx, s)]);
  const request = missing.length > 0 ? JSON.stringify({ ...ctx, priceMatchStore, staples: missing.slice(0, BATCH) } satisfies PlanRequest) : null;
  const failed = request !== null && failedRequest === request;

  useEffect(() => {
    if (request === null || failed) return;
    const abort = new AbortController();
    const asked = JSON.parse(request) as PlanRequest;
    // Petite attente : plusieurs changements de suite ne font qu'une demande.
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/planner", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: abort.signal,
        });
        if (!res.ok) throw new Error(`planner ${res.status}`);
        const data = (await res.json()) as PlannerResponse;
        if (!Array.isArray(data.results) || data.results.length !== asked.staples.length) throw new Error("planner incomplet");
        const at = Date.now();
        setAnswers((prev) => ({
          ...prev,
          ...Object.fromEntries(data.results.map((result, i) => [answerKey(asked, asked.staples[i]), { result, at }])),
        }));
      } catch {
        if (!abort.signal.aborted) setFailedRequest(request);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [request, failed]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const oldest = Date.now() - MAX_AGE_MS;
      setAnswers((prev) => (Object.values(prev).some((a) => a.at < oldest) ? Object.fromEntries(Object.entries(prev).filter(([, a]) => a.at >= oldest)) : prev));
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const results = staples.flatMap((staple) => {
    const answer = answers[answerKey(ctx, staple)];
    return answer ? [{ ...answer.result, staple }] : [];
  });
  const { simulations, loyaltySavings } = simulateTrips(results, new Set(loyaltyCards), priceMatchStore);
  return { results, simulations, loyaltySavings, loading: request !== null && !failed, failed, retry: () => setFailedRequest(null) };
}
