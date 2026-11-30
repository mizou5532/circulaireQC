"use client";

import { useMemo, useState } from "react";
import {
  PiggyBank,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { formatCAD } from "@/lib/pricing";
import type { BudgetEntry } from "@/lib/types";

interface BudgetViewProps {
  weeklyBudgetTarget: number;
  budgetHistory: BudgetEntry[];
  currentListEstimatedTotal: number;
  currentListSavings: number;
  currentPriceMatchCount: number;
  currentItemCount: number;
  onChangeBudgetTarget: (target: number) => void;
  onArchiveCurrentBasket: () => void;
  onDeleteEntry: (id: string) => void;
}

export function BudgetView({
  weeklyBudgetTarget,
  budgetHistory,
  currentListEstimatedTotal,
  currentListSavings,
  currentPriceMatchCount,
  currentItemCount,
  onChangeBudgetTarget,
  onArchiveCurrentBasket,
  onDeleteEntry,
}: BudgetViewProps) {
  const [targetInput, setTargetInput] = useState(String(weeklyBudgetTarget));

  const totals = useMemo(() => {
    const spent = budgetHistory.reduce((acc, e) => acc + e.totalSpent, 0);
    const saved = budgetHistory.reduce((acc, e) => acc + e.totalSavings, 0);
    const pms = budgetHistory.reduce((acc, e) => acc + e.priceMatchCount, 0);
    const avg = budgetHistory.length ? spent / budgetHistory.length : 0;
    return { spent, saved, pms, avg };
  }, [budgetHistory]);

  const maxBar = useMemo(() => {
    const vals = budgetHistory.map((b) => b.totalSpent);
    vals.push(weeklyBudgetTarget, currentListEstimatedTotal);
    return Math.max(50, ...vals);
  }, [budgetHistory, weeklyBudgetTarget, currentListEstimatedTotal]);

  const currentPct = Math.min(
    100,
    Math.round((currentListEstimatedTotal / Math.max(1, weeklyBudgetTarget)) * 100)
  );

  return (
    <div className="space-y-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="qc-card p-4 bg-white">
          <div className="text-xs font-semibold text-[#535C57] flex items-center gap-1.5">
            <PiggyBank className="h-4 w-4 text-[#114B3C]" />
            Économies cumulées
          </div>
          <div className="mt-1.5 font-mono text-2xl font-black text-[#114B3C] tabular-nums">
            {formatCAD(totals.saved + currentListSavings)}
          </div>
          <div className="text-[11px] text-[#7F8782] mt-0.5">
            Rabais circulaires & Imbattables
          </div>
        </div>

        <div className="qc-card p-4 bg-white">
          <div className="text-xs font-semibold text-[#535C57] flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-[#D94E28]" />
            Panier en cours
          </div>
          <div className="mt-1.5 font-mono text-2xl font-black text-[#D94E28] tabular-nums">
            {formatCAD(currentListEstimatedTotal)}
          </div>
          <div className="text-[11px] text-[#7F8782] mt-0.5">
            {currentPct} % de ton objectif ({formatCAD(weeklyBudgetTarget)})
          </div>
        </div>

        <div className="qc-card p-4 bg-white">
          <div className="text-xs font-semibold text-[#535C57] flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-[#114B3C]" />
            Moyenne / épicerie
          </div>
          <div className="mt-1.5 font-mono text-2xl font-black text-[#181C1A] tabular-nums">
            {budgetHistory.length ? formatCAD(totals.avg) : "—"}
          </div>
          <div className="text-[11px] text-[#7F8782] mt-0.5">
            Sur {budgetHistory.length} tournée{budgetHistory.length > 1 ? "s" : ""} archivée
            {budgetHistory.length > 1 ? "s" : ""}
          </div>
        </div>

        <div className="qc-card p-4 bg-white">
          <div className="text-xs font-semibold text-[#535C57] flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#114B3C]" />
            Imbattables utilisés
          </div>
          <div className="mt-1.5 font-mono text-2xl font-black text-[#181C1A] tabular-nums">
            {totals.pms + currentPriceMatchCount}
          </div>
          <div className="text-[11px] text-[#7F8782] mt-0.5">Preuves caisse cumulées</div>
        </div>
      </div>

      {/* Budget Target + Archive Current Basket */}
      <div className="qc-card p-4 sm:p-5 bg-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = Number.parseFloat(targetInput.replace(",", "."));
            if (Number.isFinite(val) && val >= 20) {
              onChangeBudgetTarget(Math.round(val));
            }
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-bold text-[#181C1A]">Objectif budget / semaine :</span>
          <div className="relative w-28">
            <input
              type="number"
              min="20"
              step="5"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-1.5 pr-6 font-mono text-sm font-bold"
            />
            <span className="absolute right-2.5 top-1.5 text-sm text-[#7F8782]">$</span>
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#181C1A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#114B3C] cursor-pointer"
          >
            Mettre à jour
          </button>
        </form>

        <button
          type="button"
          disabled={currentItemCount === 0}
          onClick={onArchiveCurrentBasket}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] disabled:opacity-40 cursor-pointer"
        >
          <ShoppingBag className="h-4 w-4" />
          Enregistrer mon panier actuel dans l&apos;historique ({formatCAD(currentListEstimatedTotal)})
        </button>
      </div>

      {/* Bar Chart & History List */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <h2 className="text-base font-extrabold text-[#181C1A]">
          Historique de mes épiceries & budget hebdomadaire
        </h2>

        {budgetHistory.length === 0 ? (
          <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-8 text-center text-xs text-[#535C57]">
            Aucune tournée archivée pour l&apos;instant. Quand tu termines ton épicerie, clique sur{" "}
            <strong>« Enregistrer mon panier actuel »</strong> pour suivre l&apos;évolution de ton
            budget et tes économies annuelles.
          </div>
        ) : (
          <>
            {/* Visual horizontal bar comparison */}
            <div className="space-y-2.5">
              {budgetHistory.slice(0, 10).map((entry) => {
                const widthPct = Math.max(8, Math.round((entry.totalSpent / maxBar) * 100));
                const overBudget = entry.totalSpent > weeklyBudgetTarget;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-[#181C1A]">{entry.label}</span>
                        <span className="text-[#7F8782]">
                          {new Date(entry.date).toLocaleDateString("fr-CA", {
                            day: "numeric",
                            month: "short",
                          })}{" "}
                          · {entry.itemCount} articles
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {entry.totalSavings > 0 && (
                          <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                            Économisé {formatCAD(entry.totalSavings)}
                          </span>
                        )}
                        <span className="font-mono font-extrabold text-sm text-[#181C1A] tabular-nums">
                          {formatCAD(entry.totalSpent)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry.id)}
                          className="rounded p-1 text-[#7F8782] hover:text-[#D94E28] cursor-pointer"
                          aria-label="Supprimer cette entrée"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-[#E5DFD3] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          overBudget ? "bg-[#D94E28]" : "bg-[#114B3C]"
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
