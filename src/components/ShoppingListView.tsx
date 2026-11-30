"use client";

import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ListChecks,
  Minus,
  PiggyBank,
  Plus,
  ScanBarcode,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { classifyAisle, formatCAD } from "@/lib/pricing";
import type { GroceryAisle, ShoppingListItem } from "@/lib/types";
import type { PriceMatchProofData } from "./PriceMatchSheet";

interface ShoppingListViewProps {
  items: ShoppingListItem[];
  priceMatchStore: string;
  compact?: boolean;
  onToggleChecked: (id: string) => void;
  onChangeQty: (id: string, delta: number) => void;
  onTogglePriceMatch: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onClearChecked: () => void;
  onAddManualItem: (name: string, aisle: GroceryAisle) => void;
  onOpenPriceMatch: (proof: PriceMatchProofData) => void;
  onOpenScanner?: () => void;
  onArchiveBasket?: () => void;
}

export function ShoppingListView({
  items,
  priceMatchStore,
  compact = false,
  onToggleChecked,
  onChangeQty,
  onTogglePriceMatch,
  onRemoveItem,
  onClearChecked,
  onAddManualItem,
  onOpenPriceMatch,
  onOpenScanner,
  onArchiveBasket,
}: ShoppingListViewProps) {
  const [groupBy, setGroupBy] = useState<"store" | "aisle" | "pricematch">("store");
  const [manualText, setManualText] = useState("");

  const stats = useMemo(() => {
    let total = 0;
    let savings = 0;
    let checkedCount = 0;
    let priceMatchCount = 0;
    const byStore = new Map<string, { count: number; subtotal: number }>();

    for (const it of items) {
      if (it.checked) checkedCount += 1;
      if (it.isPriceMatch) priceMatchCount += 1;
      const lineTotal = (it.price ?? 0) * it.quantity;
      total += lineTotal;
      if (it.originalPrice && it.price && it.originalPrice > it.price) {
        savings += (it.originalPrice - it.price) * it.quantity;
      }
      const key = it.isPriceMatch ? `${priceMatchStore} (Imbattable)` : it.merchant;
      const curr = byStore.get(key) ?? { count: 0, subtotal: 0 };
      byStore.set(key, { count: curr.count + 1, subtotal: curr.subtotal + lineTotal });
    }

    const storeBreakdown = Array.from(byStore.entries())
      .map(([store, info]) => ({ store, ...info }))
      .sort((a, b) => b.count - a.count);

    const distinctOriginalStores = new Set(items.map((i) => i.merchant)).size;

    return {
      total,
      savings,
      checkedCount,
      priceMatchCount,
      storeBreakdown,
      distinctOriginalStores,
    };
  }, [items, priceMatchStore]);

  const grouped = useMemo(() => {
    const filtered =
      groupBy === "pricematch" ? items.filter((i) => i.isPriceMatch) : items;

    const map = new Map<string, ShoppingListItem[]>();
    for (const it of filtered) {
      const key =
        groupBy === "aisle"
          ? it.aisle
          : groupBy === "pricematch"
            ? `Circulaire ${it.merchant}`
            : it.merchant;
      const list = map.get(key) ?? [];
      list.push(it);
      map.set(key, list);
    }

    return Array.from(map.entries())
      .map(([group, list]) => ({
        group,
        items: [...list].sort((a, b) => Number(a.checked) - Number(b.checked)),
      }))
      .sort((a, b) => a.group.localeCompare(b.group, "fr-CA"));
  }, [items, groupBy]);

  const progressPct = items.length ? Math.round((stats.checkedCount / items.length) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Header & Progress (optimized for fast mobile in-store glances) */}
      <div className="qc-card p-4 bg-white space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2
              className={`${
                compact ? "text-base" : "text-xl sm:text-2xl"
              } font-extrabold text-[#181C1A] flex items-center gap-2`}
            >
              <ShoppingBasket className="h-5 w-5 text-[#114B3C]" />
              {compact ? "Ma liste d'achats" : "Ma liste — Mode En magasin"}
            </h2>
            <p className="text-xs text-[#535C57] mt-0.5">
              {items.length === 0
                ? "Ajoute des rabais depuis les circulaires sur ton ordi, puis coche-les ici au magasin."
                : `${stats.checkedCount} / ${items.length} dans le panier · Estimé ${formatCAD(
                    stats.total
                  )}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenScanner && !compact && (
              <button
                type="button"
                onClick={onOpenScanner}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
              >
                <ScanBarcode className="h-4 w-4" />
                Scanner un produit
              </button>
            )}
            {onArchiveBasket && !compact && items.length > 0 && (
              <button
                type="button"
                onClick={onArchiveBasket}
                className="inline-flex items-center gap-1 rounded-xl border border-[#114B3C]/30 bg-[#F3FAF7] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                title="Enregistrer cette tournée dans le suivi Budget"
              >
                <PiggyBank className="h-3.5 w-3.5" />
                Clôturer
              </button>
            )}
            {stats.checkedCount > 0 && (
              <button
                onClick={onClearChecked}
                className="rounded-lg border border-[#E5DFD3] px-2.5 py-1.5 text-[11px] font-semibold text-[#535C57] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
              >
                Retirer cochés
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        {items.length > 0 && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE0]">
              <div
                className="h-full rounded-full bg-[#114B3C] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold text-[#114B3C] tabular-nums">
                Total estimé : {formatCAD(stats.total)}
              </span>
              {stats.savings > 0 && (
                <span className="font-semibold text-[#D94E28]">
                  Économies circulaires : -{formatCAD(stats.savings)}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Quick manual add */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = manualText.trim();
            if (!trimmed) return;
            onAddManualItem(trimmed, classifyAisle(trimmed));
            setManualText("");
          }}
          className="flex gap-1.5"
        >
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="Ajouter un article libre (ex. Oignons verts)…"
            className="flex-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-xs sm:text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {compact ? "" : "Ajouter"}
          </button>
        </form>

        {/* Grouping tabs */}
        {items.length > 0 && (
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
            <button
              onClick={() => setGroupBy("store")}
              className={`rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                groupBy === "store"
                  ? "bg-white text-[#114B3C] shadow-xs"
                  : "text-[#535C57] hover:text-[#181C1A]"
              }`}
            >
              Par magasin
            </button>
            <button
              onClick={() => setGroupBy("aisle")}
              className={`rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                groupBy === "aisle"
                  ? "bg-white text-[#114B3C] shadow-xs"
                  : "text-[#535C57] hover:text-[#181C1A]"
              }`}
            >
              Par rayon
            </button>
            <button
              onClick={() => setGroupBy("pricematch")}
              className={`rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                groupBy === "pricematch"
                  ? "bg-white text-[#114B3C] shadow-xs"
                  : "text-[#535C57] hover:text-[#181C1A]"
              }`}
            >
              Imbattables ({stats.priceMatchCount})
            </button>
          </div>
        )}
      </div>

      {/* Trip Optimizer Banner (full view only) */}
      {!compact && items.length > 0 && stats.distinctOriginalStores >= 2 && (
        <div className="qc-card p-4 bg-[#F3FAF7] border-[#B6DDD0] space-y-2">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#114B3C]">
            <Sparkles className="h-4 w-4" />
            Optimiseur de tournée & Imbattable ({priceMatchStore})
          </div>
          <p className="text-xs text-[#2D4F44] leading-relaxed">
            Ta liste couvre <strong>{stats.distinctOriginalStores} bannières</strong>. Au lieu de
            faire {stats.distinctOriginalStores} arrêts, tu peux faire un seul arrêt chez{" "}
            <strong>{priceMatchStore}</strong> et présenter tes{" "}
            <strong>{stats.priceMatchCount || stats.distinctOriginalStores - 1} preuves Imbattable</strong>{" "}
            en plein écran directement à la caisse !
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {stats.storeBreakdown.map((s) => (
              <span
                key={s.store}
                className="inline-flex items-center gap-1 rounded-full bg-white border border-[#C8E4D9] px-2.5 py-0.5 text-[11px] font-semibold text-[#114B3C]"
              >
                <Store className="h-3 w-3" />
                {s.store} ({s.count}) · {formatCAD(s.subtotal)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Grouped Shopping Items */}
      {items.length === 0 ? (
        <div className="qc-card p-8 text-center space-y-2">
          <ListChecks className="h-8 w-8 mx-auto text-[#7F8782]" />
          <p className="text-sm font-bold text-[#181C1A]">Ta liste d&apos;achats est vide</p>
          <p className="text-xs text-[#535C57]">
            Clique sur <strong>+</strong> sur n&apos;importe quel rabais dans un circulaire ou dans
            le comparateur.
          </p>
        </div>
      ) : grouped.length === 0 ? (
        <div className="qc-card p-6 text-center text-xs text-[#535C57]">
          Aucun article marqué « Imbattable » pour l&apos;instant. Clique sur le bouclier d&apos;un
          article concurrent pour l&apos;ajouter à ta file Imbattable.
        </div>
      ) : (
        <div className="space-y-3">
          {grouped.map(({ group, items: groupItems }) => (
            <div key={group} className="qc-card overflow-hidden">
              <div className="flex items-center justify-between bg-[#FAF8F4] border-b border-[#EFEAE0] px-3.5 py-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#114B3C]">
                  {group}
                </span>
                <span className="text-[11px] font-mono font-semibold text-[#535C57]">
                  {groupItems.filter((i) => i.checked).length}/{groupItems.length}
                </span>
              </div>

              <div className="divide-y divide-[#EFEAE0]">
                {groupItems.map((it) => (
                  <div
                    key={it.id}
                    className={`p-3 flex items-start gap-3 transition ${
                      it.checked ? "bg-[#FAF8F4] opacity-60" : "bg-white"
                    }`}
                  >
                    {/* Large thumb-friendly checkbox for in-store phone use */}
                    <button
                      type="button"
                      onClick={() => onToggleChecked(it.id)}
                      aria-label={it.checked ? "Décocher" : "Cocher comme pris"}
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 transition cursor-pointer ${
                        it.checked
                          ? "border-[#114B3C] bg-[#114B3C] text-white"
                          : "border-[#CFC6B5] bg-white hover:border-[#114B3C]"
                      }`}
                    >
                      {it.checked && <Check className="h-4 w-4 stroke-[3]" />}
                    </button>

                    {/* Thumbnail (when available and not super compact) */}
                    {it.cutoutImageUrl && !compact && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.cutoutImageUrl}
                        alt={it.name}
                        className="h-12 w-12 rounded-lg object-contain bg-[#FAF8F4] border border-[#EFEAE0] p-1 shrink-0"
                      />
                    )}

                    <div className="flex-1 min-w-0">
                      <div
                        className={`text-sm font-bold leading-snug ${
                          it.checked ? "line-through text-[#7F8782]" : "text-[#181C1A]"
                        }`}
                      >
                        {it.name}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#535C57]">
                        <span className="font-semibold text-[#114B3C]">{it.merchant}</span>
                        {it.unitBadge && (
                          <span className="font-mono text-[#7F8782]">· {it.unitBadge}</span>
                        )}
                        {it.isPriceMatch && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                            <ShieldCheck className="h-3 w-3" />
                            Imbattable
                          </span>
                        )}
                      </div>

                      {/* Mobile-friendly action strip */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex items-center rounded-lg border border-[#E5DFD3] bg-[#FAF8F4]">
                          <button
                            type="button"
                            onClick={() => onChangeQty(it.id, -1)}
                            className="p-1 text-[#535C57] hover:text-[#181C1A] cursor-pointer"
                            aria-label="Diminuer quantité"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="px-2 font-mono text-xs font-bold tabular-nums">
                            {it.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onChangeQty(it.id, 1)}
                            className="p-1 text-[#535C57] hover:text-[#181C1A] cursor-pointer"
                            aria-label="Augmenter quantité"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {it.merchant !== "Ajout manuel" && (
                          <>
                            <button
                              type="button"
                              onClick={() => onTogglePriceMatch(it.id)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                it.isPriceMatch
                                  ? "border-[#114B3C]/30 bg-[#E6F2EE] text-[#114B3C]"
                                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#F7F5F0]"
                              }`}
                              title="Marquer pour Imbattable à la caisse"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              {compact ? "" : "Imbattable"}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onOpenPriceMatch({
                                  name: it.name,
                                  merchant: it.merchant,
                                  price: it.price,
                                  priceDisplay:
                                    it.price !== null ? formatCAD(it.price) : "Voir circulaire",
                                  cutoutImageUrl: it.cutoutImageUrl,
                                  validFrom: it.validFrom,
                                  validTo: it.validTo,
                                  saleStory: it.saleStory,
                                  unitBadge: it.unitBadge,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#181C1A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#114B3C] cursor-pointer"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Preuve caisse
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right Price + Delete */}
                    <div className="flex flex-col items-end justify-between gap-2 shrink-0">
                      <div className="font-mono text-sm sm:text-base font-extrabold text-[#D94E28] tabular-nums">
                        {it.price !== null ? formatCAD(it.price * it.quantity) : "—"}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(it.id)}
                        className="rounded-lg p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                        aria-label="Supprimer de la liste"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
