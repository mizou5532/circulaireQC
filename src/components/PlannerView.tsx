"use client";

import { useState } from "react";
import { useResettableState } from "@/lib/use-resettable-state";
import {
  ArrowRight,
  Award,
  CalendarClock,
  Check,
  Clock,
  CreditCard,
  Loader2,
  Plus,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { adaptWeightTextInSentence, formatCAD, formatUnitBadge } from "@/lib/pricing";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { planForRemainingStaples } from "@/lib/planner-engine";
import type {
  FlyerItem,
  LoyaltyProgram,
  PlannerResponse,
  StapleItem,
  WeightDisplayUnit,
} from "@/lib/types";

interface PlannerViewProps {
  postalCode: string;
  priceMatchStore: string;
  weightUnit?: WeightDisplayUnit;
  staples: StapleItem[];
  loyaltyCards: LoyaltyProgram[];
  halalPreference: boolean;
  onUpdateStaples: (next: StapleItem[]) => void;
  onToggleLoyaltyCard: (card: LoyaltyProgram) => void;
  onToggleHalalPreference: () => void;
  onAddAllBestToList: (items: Array<{ item: FlyerItem; isPriceMatch: boolean }>) => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
}

const LOYALTY_OPTIONS: Array<{ id: LoyaltyProgram; label: string; stores: string }> = [
  { id: "pc_optimum", label: "PC Optimum", stores: "Maxi · Provigo · Pharmaprix" },
  { id: "scene_plus", label: "Scène+", stores: "IGA · Tradition · Bonichoix" },
  { id: "moi", label: "Programme Moi", stores: "Metro · Super C · Adonis · Jean Coutu" },
];

const HALAL_STARTER_STAPLES: Array<{ query: string; label: string; halalOnly?: boolean }> = [
  { query: "poulet halal", label: "Poulet halal (poitrines / cuisses)", halalOnly: true },
  { query: "boeuf hache halal", label: "Bœuf haché halal", halalOnly: true },
  { query: "beurre", label: "Beurre 454 g" },
  { query: "lait", label: "Lait 2 L / 4 L" },
  { query: "oeufs", label: "Œufs (12 un.)" },
  { query: "fromage cheddar", label: "Fromage cheddar / mozzarella" },
  { query: "pain", label: "Pain tranché / pita" },
  { query: "riz basmati", label: "Riz basmati" },
  { query: "fraises", label: "Fraises ou fruits frais" },
  { query: "huile d'olive", label: "Huile d'olive / cuisson" },
];

const CLASSIC_STARTER_STAPLES: Array<{ query: string; label: string }> = [
  { query: "poitrine de poulet", label: "Poitrine de poulet" },
  { query: "boeuf hache", label: "Bœuf haché" },
  { query: "beurre", label: "Beurre 454 g" },
  { query: "lait", label: "Lait" },
  { query: "oeufs", label: "Œufs (12 un.)" },
  { query: "fromage cheddar", label: "Fromage cheddar" },
  { query: "pain", label: "Pain" },
  { query: "cafe", label: "Café" },
  { query: "fraises", label: "Fraises" },
  { query: "papier hygienique", label: "Papier hygiénique" },
];

export function PlannerView({
  postalCode,
  priceMatchStore,
  weightUnit = "100g",
  staples,
  loyaltyCards,
  halalPreference,
  onUpdateStaples,
  onToggleLoyaltyCard,
  onToggleHalalPreference,
  onAddAllBestToList,
  onSelectItem,
  onAddToList,
}: PlannerViewProps) {
  const [newStaple, setNewStaple] = useState("");
  const [newStapleHalal, setNewStapleHalal] = useResettableState(halalPreference);
  const [plan, setPlan] = useState<PlannerResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // V3.5 (P0-5) : aperçu avant « Tout envoyer dans Ma Liste » (décocher un article possible)
  const [reviewOpen, setReviewOpen] = useState(false);
  const [excludedFromSend, setExcludedFromSend] = useState<Set<string>>(() => new Set());
  // V3.6 (QA 1) : l'envoi groupé ne marque PLUS d'office chaque article comme Imbattable
  // (le Budget comptait 10 « Imbattables utilisés » alors qu'un seul avait été choisi).
  const [markPriceMatchOnSend, setMarkPriceMatchOnSend] = useState(false);

  const runPlanner = async (overrideStaples?: StapleItem[], halalOverride?: boolean) => {
    const list = overrideStaples ?? staples;
    if (!list.length) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postalCode,
          staples: list,
          loyaltyCards,
          priceMatchStore,
          halalPreference: halalOverride ?? halalPreference,
        }),
      });
      if (!res.ok) throw new Error("Erreur");
      const data = (await res.json()) as PlannerResponse;
      setPlan(data);
      setReviewOpen(false);
      setExcludedFromSend(new Set());
    } catch {
      setError("Impossible de calculer la tournée optimale pour le moment.");
    } finally {
      setRunning(false);
    }
  };

  // Audit 16 déc. 2026 (5.D5) : retirer le DERNIER incontournable efface le plan — simulation,
  // détail et bouton « Envoyer dans Ma Liste » ne restent plus affichés pour une liste vide.
  const handleRemoveStaple = (id: string) => {
    const next = staples.filter((x) => x.id !== id);
    onUpdateStaples(next);
    setPlan((current) => planForRemainingStaples(current, next.length));
    if (next.length === 0) setReviewOpen(false);
  };

  const applyStarterPack = (kind: "halal" | "classic") => {
    const src = kind === "halal" ? HALAL_STARTER_STAPLES : CLASSIC_STARTER_STAPLES;
    const next: StapleItem[] = src.map((s, idx) => ({
      id: `st-${Date.now()}-${idx}`,
      query: s.query,
      label: s.label,
      halalOnly: "halalOnly" in s ? Boolean(s.halalOnly) : false,
      quantity: 1,
    }));
    onUpdateStaples(next);
    void runPlanner(next);
  };

  return (
    <div className="space-y-5">
      {/* Header + Loyalty Cards + Halal Mode */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#114B3C]" />
              Planificateur « Panier de la semaine »
            </h1>
            <p className="text-xs sm:text-sm text-[#535C57] mt-1">
              Simule en dollars <strong>1 arrêt vs 2 arrêts vs Imbattable ({priceMatchStore})</strong>,
              compare <strong>cette semaine vs semaine prochaine</strong> (dès que les avant-premières
              sont publiées) et intègre tes cartes fidélité QC.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              // Audit déc. 2026 (§7.5) : une tournée déjà calculée est recalculée tout de suite avec
              // le nouveau mode (avant, l'écran gardait l'ancien résultat sans le dire).
              const next = !halalPreference;
              onToggleHalalPreference();
              if (plan) void runPlanner(undefined, next);
            }}
            aria-pressed={halalPreference}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition cursor-pointer shrink-0 ${
              halalPreference
                ? "border-[#114B3C] bg-[#114B3C] text-white"
                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#114B3C]"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-[#A7E5CE]" />
            Mode Halal : {halalPreference ? "ACTIVÉ" : "Désactivé"}
          </button>
        </div>

        {/* Quebec Loyalty Cards */}
        <div className="pt-3 border-t border-[#EFEAE0] space-y-2">
          <div className="text-xs font-bold text-[#535C57] flex items-center gap-1.5">
            <CreditCard className="h-3.5 w-3.5 text-[#114B3C]" />
            Tes cartes de fidélité QC (pour le calcul du prix net après points) :
          </div>
          <p className="text-[11px] text-[#7F8782]">
            Coche seulement les cartes que tu possèdes. Les points déduits sont ceux annoncés dans
            les circulaires de la semaine (ex. « 1 000 pts PC Optimum » = 1,00 $) ; aucune carte cochée
            = totaux au prix affiché.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {LOYALTY_OPTIONS.map((opt) => {
              const active = loyaltyCards.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onToggleLoyaltyCard(opt.id)}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                    active
                      ? "border-[#114B3C] bg-[#F3FAF7]"
                      : "border-[#E5DFD3] bg-[#FAF8F4] opacity-75 hover:opacity-100"
                  }`}
                >
                  <div>
                    <div className="whitespace-nowrap text-xs font-extrabold text-[#181C1A]">{opt.label}</div>
                    <div className="text-[10px] text-[#535C57]">{opt.stores}</div>
                  </div>
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-md ${
                      active ? "bg-[#114B3C] text-white" : "border border-[#CFC6B5] bg-white"
                    }`}
                  >
                    {active && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Staples Editor */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#181C1A]">
              Mes incontournables ({staples.length})
            </h2>
            <p className="text-xs text-[#535C57]">
              Enregistre tes produits de base une fois, puis lance l&apos;optimisation chaque semaine en 1 clic.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyStarterPack("halal")}
              className="rounded-xl bg-[#E6F2EE] border border-[#114B3C]/25 px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
            >
              Pack QC Halal (10)
            </button>
            <button
              type="button"
              onClick={() => applyStarterPack("classic")}
              className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
            >
              Pack QC Classique (10)
            </button>
          </div>
        </div>

        {/* Add staple form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newStaple.trim()) return;
            const entry: StapleItem = {
              id: `st-${Date.now()}`,
              query: newStaple.trim(),
              label: newStaple.trim(),
              halalOnly: newStapleHalal,
              quantity: 1,
            };
            onUpdateStaples([...staples, entry]);
            setNewStaple("");
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={newStaple}
            onChange={(e) => setNewStaple(e.target.value)}
            placeholder="Ajouter un incontournable (ex. Poulet halal, Yogourt grec, Bananes)…"
            className="flex-1 min-w-[200px] rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
          />
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-xs font-bold text-[#114B3C] cursor-pointer">
            <input
              type="checkbox"
              checked={newStapleHalal}
              onChange={(e) => setNewStapleHalal(e.target.checked)}
              className="accent-[#114B3C]"
            />
            Halal
          </label>
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[#181C1A] px-4 py-2 text-xs font-bold text-white hover:bg-[#114B3C] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Ajouter
          </button>
        </form>

        {/* Staples chips */}
        {staples.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {staples.map((s) => (
              <div
                key={s.id}
                className="inline-flex items-center gap-2 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] pl-3 pr-1.5 py-1 text-xs font-semibold text-[#181C1A]"
              >
                <span>{s.label}</span>
                {s.halalOnly && (
                  <span className="rounded-full bg-[#114B3C] px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                    Halal
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleRemoveStaple(s.id)}
                  className="rounded-full p-0.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                  aria-label={`Retirer ${s.label}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFEAE0]">
          <button
            type="button"
            disabled={running || staples.length === 0}
            onClick={() => void runPlanner()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#114B3C] px-5 py-2.5 text-sm font-extrabold text-white hover:bg-[#0C392D] disabled:opacity-50 transition cursor-pointer"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {running
              ? "Scan de tous les circulaires QC en cours…"
              : "Générer ma tournée optimale de la semaine"}
          </button>

          {plan && plan.results.some((r) => r.bestActive) && (
            <button
              type="button"
              onClick={() => setReviewOpen((v) => !v)}
              aria-expanded={reviewOpen}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D94E28] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#B83B19] transition cursor-pointer"
            >
              <ShoppingBasket className="h-4 w-4" />
              Envoyer dans Ma Liste… ({plan.results.filter((r) => r.bestActive).length} articles)
            </button>
          )}
        </div>

        {/* V3.5 (P0-5) : aperçu + confirmation avant l'envoi groupé */}
        {plan && reviewOpen && (
          <div className="rounded-2xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-2">
            <div className="text-xs font-extrabold text-[#181C1A]">
              Vérifie les articles avant de les ajouter (décoche ceux que tu ne veux pas) :
            </div>
            <ul className="space-y-1">
              {plan.results
                .filter((r): r is typeof r & { bestActive: FlyerItem } => Boolean(r.bestActive))
                .map((r) => {
                  const checked = !excludedFromSend.has(r.staple.id);
                  return (
                    <li key={r.staple.id}>
                      <label className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setExcludedFromSend((prev) => {
                              const next = new Set(prev);
                              if (next.has(r.staple.id)) next.delete(r.staple.id);
                              else next.add(r.staple.id);
                              return next;
                            })
                          }
                          className="accent-[#114B3C]"
                        />
                        <span className="font-semibold text-[#181C1A]">{r.staple.label}</span>
                        <span className="text-[#535C57] truncate">
                          → {r.bestActive.merchant} : {r.bestActive.name} ({r.bestActive.priceDisplay})
                        </span>
                      </label>
                    </li>
                  );
                })}
            </ul>
            {(() => {
              const eligible = plan.results.filter(
                (r) =>
                  r.bestActive &&
                  !excludedFromSend.has(r.staple.id) &&
                  isPriceMatchEligible(r.bestActive, priceMatchStore)
              ).length;
              if (eligible === 0) return null;
              return (
                <label className="flex items-start gap-2 text-xs text-[#535C57] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markPriceMatchOnSend}
                    onChange={(e) => setMarkPriceMatchOnSend(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#114B3C]"
                  />
                  <span>
                    Marquer aussi comme <strong>Imbattable chez {priceMatchStore}</strong> les{" "}
                    {eligible} article{eligible > 1 ? "s" : ""} pris ailleurs (sinon tu pourras le
                    faire un par un dans ta liste).
                  </span>
                </label>
              );
            })()}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const picks = plan.results
                    .filter((r): r is typeof r & { bestActive: FlyerItem } => Boolean(r.bestActive))
                    .filter((r) => !excludedFromSend.has(r.staple.id))
                    .map((r) => ({
                      item: r.bestActive,
                      isPriceMatch:
                        markPriceMatchOnSend && isPriceMatchEligible(r.bestActive, priceMatchStore),
                    }));
                  if (picks.length > 0) onAddAllBestToList(picks);
                  setReviewOpen(false);
                }}
                className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
              >
                Confirmer l&apos;ajout (
                {plan.results.filter((r) => r.bestActive && !excludedFromSend.has(r.staple.id)).length})
              </button>
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-2 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {error && <p className="text-xs font-semibold text-[#D94E28]">{error}</p>}
      </div>

      {/* Simulation Results (#3: 1 stop vs 2 stops vs 1-stop Imbattable) */}
      {plan && plan.simulations.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2 px-1">
            <Award className="h-5 w-5 text-[#114B3C]" />
            Simulateur chiffré : 1 arrêt vs 2 arrêts vs Imbattable
          </h2>
          <p className="px-1 text-[11px] text-[#535C57]">
            {loyaltyCards.length === 0
              ? "Aucune carte fidélité cochée : totaux au prix affiché en circulaire."
              : (plan.loyaltySavingsApplied ?? 0) > 0
                ? `Points fidélité déduits dans le total 1 arrêt : ${formatCAD(plan.loyaltySavingsApplied ?? 0)} (cartes cochées seulement).`
                : "0,00 $ de points fidélité applicables cette semaine sur ces articles (cartes cochées)."}
            {" "}Viandes et vrac : estimés à 1 lb par incontournable.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {plan.simulations.map((sim, idx) => {
              const isWinner = idx === 0;
              return (
                <div
                  key={sim.mode}
                  className={`qc-card p-4 flex flex-col justify-between gap-3 ${
                    isWinner ? "border-[#114B3C] bg-[#F3FAF7]" : "bg-white"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                          isWinner
                            ? "bg-[#114B3C] text-white"
                            : "bg-[#EFEAE0] text-[#535C57]"
                        }`}
                      >
                        {/* Audit 11 déc. (I1) : « Meilleur choix » suit le total le plus bas. */}
                        {`${isWinner ? "Meilleur choix · " : ""}${
                          sim.mode === "price_match_one_stop"
                            ? "1 arrêt + Imbattables"
                            : sim.mode === "two_stores"
                              ? "2 arrêts"
                              : "1 arrêt sans Imbattable"
                        }`}
                      </span>
                      {sim.savingsVsWorst > 0 && (
                        <span
                          className="font-mono text-xs font-extrabold text-[#114B3C] whitespace-nowrap"
                          title="Économie par rapport au magasin le plus cher de la simulation"
                        >
                          Économie : +{formatCAD(sim.savingsVsWorst)}
                        </span>
                      )}
                    </div>
                    <h3 className="font-extrabold text-sm text-[#181C1A] leading-snug">
                      {sim.title}
                    </h3>
                  </div>

                  <div>
                    <div className="font-mono text-2xl font-black text-[#D94E28] tabular-nums">
                      {formatCAD(sim.estimatedTotal)}
                    </div>
                    <div className="text-[11px] text-[#535C57] mt-0.5">
                      {sim.mode === "price_match_one_stop"
                        ? `${sim.priceMatchCount} preuve${
                            sim.priceMatchCount > 1 ? "s" : ""
                          } Imbattable à montrer chez ${priceMatchStore}`
                        : `${sim.coveredItems}/${sim.totalItems} produits en circulaire`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Per-staple results with Current vs Next Week Advisor (#2) */}
      {plan && plan.results.length > 0 && (
        <section className="qc-card overflow-hidden bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#FAF8F4] px-4 py-3">
            <h2 className="text-sm font-extrabold text-[#181C1A] flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#114B3C]" />
              Détail du panier & Conseiller Cette semaine vs Semaine prochaine
            </h2>
            <span className="text-[11px] font-semibold text-[#535C57]">
              {plan.hasPreviewFlyers
                ? "Circulaires en avant-première détectés !"
                : "Circulaires actifs de la semaine"}
            </span>
          </div>
          {!plan.hasPreviewFlyers && (
            <div className="border-b border-[#EFEAE0] bg-[#FBF5E6] px-4 py-2 text-[11px] text-[#6B4E12]">
              {/* Audit 16 déc. 2026 (4.D3) : la portée est celle des produits cherchés, pas un
                  fait global — le libellé le dit. */}
              🗓️ Pour les produits de ta liste, aucun circulaire de la semaine prochaine n&apos;est
              encore publié : la comparaison « semaine prochaine » apparaîtra dès les
              avant-premières (mardi soir / mercredi).
            </div>
          )}

          <div className="divide-y divide-[#EFEAE0]">
            {plan.results.map((r) => {
              const best = r.bestActive;
              const isPm = best ? isPriceMatchEligible(best, priceMatchStore) : false;
              return (
                <div
                  key={r.staple.id}
                  className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-sm text-[#181C1A]">
                        {r.staple.label}
                      </span>
                      {r.staple.halalOnly && (
                        <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                          Halal
                        </span>
                      )}
                      {r.timingAdvice === "wait_next_week" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-2.5 py-0.5 text-[11px] font-bold text-[#8F5D0B]">
                          <Clock className="h-3 w-3" />
                          Attendre jeudi
                        </span>
                      )}
                      {r.timingAdvice === "buy_now" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FCECE7] px-2.5 py-0.5 text-[11px] font-bold text-[#D94E28]">
                          <Clock className="h-3 w-3" />
                          Prendre avant mercredi
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#535C57]">
                      {adaptWeightTextInSentence(r.timingMessage, weightUnit)}
                    </p>
                    {r.halalNote && (
                      <p className="text-[11px] font-semibold text-[#114B3C]">{r.halalNote}</p>
                    )}

                    {/* V3.6 (QA 7) : comparaison explicite « Cette semaine » vs « Semaine prochaine » */}
                    <div className="grid grid-cols-2 gap-1.5 max-w-md text-[11px]">
                      <div className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-1">
                        <div className="font-bold text-[#535C57]">Cette semaine</div>
                        {best ? (
                          <div className="truncate">
                            <span className="font-mono font-extrabold text-[#181C1A] whitespace-nowrap">
                              {best.priceDisplay}
                            </span>{" "}
                            <span className="text-[#7F8782]">{best.merchant}</span>
                          </div>
                        ) : (
                          <div className="text-[#7F8782]">Aucune offre</div>
                        )}
                      </div>
                      <div
                        className={`rounded-lg border px-2 py-1 ${
                          r.timingAdvice === "wait_next_week"
                            ? "border-[#ECD5A6] bg-[#FDF4E3]"
                            : "border-[#E5DFD3] bg-[#FAF8F4]"
                        }`}
                      >
                        <div className="font-bold text-[#535C57]">Semaine prochaine</div>
                        {r.bestPreview ? (
                          <div className="truncate">
                            <span className="font-mono font-extrabold text-[#181C1A] whitespace-nowrap">
                              {r.bestPreview.priceDisplay}
                            </span>{" "}
                            <span className="text-[#7F8782]">{r.bestPreview.merchant}</span>
                          </div>
                        ) : (
                          <div className="text-[#7F8782]">
                            {plan.hasPreviewFlyers ? "Pas en spécial" : "Pas encore publiée"}
                          </div>
                        )}
                      </div>
                    </div>

                    {best && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => onSelectItem(best)}
                          className="inline-flex items-center gap-1 font-bold text-[#114B3C] hover:underline cursor-pointer"
                        >
                          <Store className="h-3.5 w-3.5" />
                          {best.merchant} : {best.name}
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        {best.loyaltyInfo && loyaltyCards.includes(best.loyaltyInfo.program) && (
                          <span className="whitespace-nowrap rounded bg-[#E6F2EE] px-2 py-0.5 font-mono text-[10px] font-bold text-[#114B3C]">
                            Net {best.loyaltyInfo.programLabel} :{" "}
                            {formatCAD(best.loyaltyInfo.netPrice)} (-
                            {formatCAD(best.loyaltyInfo.dollarValue)} pts)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {best && (
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-lg font-extrabold text-[#D94E28] tabular-nums">
                          {best.priceDisplay}
                        </div>
                        {(() => {
                          const badge = formatUnitBadge(best.unitInfo, weightUnit);
                          return badge ? (
                            <div className="font-mono text-[10px] text-[#114B3C]">{badge}</div>
                          ) : null;
                        })()}
                        {r.unitNote && (
                          <div className="text-[10px] text-[#7F8782] max-w-[200px]">
                            {adaptWeightTextInSentence(r.unitNote, weightUnit)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddToList(best, { isPriceMatch: Boolean(isPm) })}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                      >
                        {isPm ? (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        {isPm ? "Imbattable" : "+ Liste"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
