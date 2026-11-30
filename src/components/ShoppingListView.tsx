"use client";

import { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderPlus,
  ListChecks,
  Minus,
  Palette,
  Pencil,
  PiggyBank,
  Plus,
  ScanBarcode,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { classifyAisle, formatCAD } from "@/lib/pricing";
import type { GroceryAisle, ShoppingListCollection, ShoppingListItem } from "@/lib/types";
import type { PriceMatchProofData } from "./PriceMatchSheet";

export const LIST_COLORS = [
  { name: "Forêt", hex: "#114B3C" },
  { name: "Érable", hex: "#D94E28" },
  { name: "Ambre", hex: "#B87A14" },
  { name: "Bleu lac", hex: "#1D5D9B" },
  { name: "Prune", hex: "#6B4E71" },
  { name: "Sauge", hex: "#2E7D32" },
  { name: "Baies", hex: "#BE185D" },
  { name: "Ardoise", hex: "#334155" },
];

interface ShoppingListViewProps {
  lists: ShoppingListCollection[];
  activeListId: string;
  priceMatchStore: string;
  compact?: boolean;
  onSelectList: (listId: string) => void;
  onCreateList: (name: string, color: string) => void;
  onUpdateListMeta: (
    listId: string,
    patch: Partial<Pick<ShoppingListCollection, "name" | "color" | "hidden">>
  ) => void;
  onDeleteList: (listId: string) => void;
  onMoveItemToList: (itemId: string, targetListId: string) => void;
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
  lists,
  activeListId,
  priceMatchStore,
  compact = false,
  onSelectList,
  onCreateList,
  onUpdateListMeta,
  onDeleteList,
  onMoveItemToList,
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

  // Multi-list manager UI states
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0].hex);

  const [showManageActive, setShowManageActive] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showHiddenLists, setShowHiddenLists] = useState(false);
  const [movingItemId, setMovingItemId] = useState<string | null>(null);

  const visibleLists = useMemo(() => lists.filter((l) => !l.hidden), [lists]);
  const hiddenLists = useMemo(() => lists.filter((l) => l.hidden), [lists]);

  const activeList = useMemo(() => {
    return (
      lists.find((l) => l.id === activeListId) ??
      visibleLists[0] ??
      lists[0] ?? {
        id: "default",
        name: "Ma liste",
        color: "#114B3C",
        hidden: false,
        items: [],
        createdAt: "",
      }
    );
  }, [lists, activeListId, visibleLists]);

  const items = activeList.items;
  const otherVisibleLists = useMemo(
    () => lists.filter((l) => l.id !== activeList.id && !l.hidden),
    [lists, activeList.id]
  );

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
    const filtered = groupBy === "pricematch" ? items.filter((i) => i.isPriceMatch) : items;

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
      {/* Multi-List Switcher & Creator Card */}
      <div className="qc-card p-3.5 bg-white space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#535C57]">
            Mes listes ({visibleLists.length})
          </span>
          <div className="flex items-center gap-1.5">
            {hiddenLists.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHiddenLists((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-1 text-[11px] font-semibold text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
              >
                {showHiddenLists ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                Masquées ({hiddenLists.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowCreateForm((v) => !v);
                setShowManageActive(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#E6F2EE] px-2.5 py-1 text-[11px] font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Nouvelle liste
            </button>
          </div>
        </div>

        {/* Scrollable Colored List Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleLists.map((list) => {
            const isActive = list.id === activeList.id;
            const remaining = list.items.filter((i) => !i.checked).length;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => {
                  onSelectList(list.id);
                  setShowManageActive(false);
                }}
                style={
                  isActive
                    ? { backgroundColor: list.color, borderColor: list.color }
                    : { borderColor: "#E5DFD3" }
                }
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer ${
                  isActive ? "text-white shadow-xs" : "bg-[#FAF8F4] text-[#181C1A] hover:bg-[#EFEAE0]"
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: isActive ? "#FFFFFF" : list.color }}
                />
                <span className="max-w-[140px] truncate">{list.name}</span>
                <span
                  className={`font-mono text-[10px] ${
                    isActive ? "text-white/85" : "text-[#7F8782]"
                  }`}
                >
                  ({remaining})
                </span>
              </button>
            );
          })}
        </div>

        {/* Hidden Lists Drawer (restore or delete) */}
        {showHiddenLists && hiddenLists.length > 0 && (
          <div className="rounded-xl border border-dashed border-[#D5CEC0] bg-[#FAF8F4] p-2.5 space-y-1.5">
            <div className="text-[11px] font-bold text-[#7F8782]">Listes masquées :</div>
            {hiddenLists.map((hl) => (
              <div
                key={hl.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-[#EFEAE0] text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: hl.color }}
                  />
                  <span className="font-bold text-[#535C57] truncate">{hl.name}</span>
                  <span className="text-[10px] text-[#7F8782]">({hl.items.length})</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateListMeta(hl.id, { hidden: false });
                      onSelectList(hl.id);
                    }}
                    className="rounded-md bg-[#E6F2EE] px-2 py-0.5 text-[11px] font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white cursor-pointer"
                  >
                    Réafficher
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteList(hl.id)}
                    className="rounded-md p-1 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                    title="Supprimer définitivement"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Create New List Form */}
        {showCreateForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newListName.trim();
              if (!clean) return;
              onCreateList(clean, newListColor);
              setNewListName("");
              setShowCreateForm(false);
            }}
            className="rounded-xl border border-[#B6DDD0] bg-[#F3FAF7] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#114B3C]">Créer une liste</span>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="text-[#535C57] hover:text-[#181C1A] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="Nom (ex. Costco, Souper BBQ, Ramadan, Réserves…)"
              autoFocus
              className="w-full rounded-lg border border-[#D5CEC0] bg-white px-3 py-1.5 text-xs sm:text-sm focus:border-[#114B3C] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {LIST_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setNewListColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`h-6 w-6 rounded-full transition cursor-pointer ${
                      newListColor === c.hex ? "ring-2 ring-offset-2 ring-[#181C1A] scale-110" : ""
                    }`}
                    title={c.name}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#114B3C] px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
              >
                Créer
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Active List Header & Progress */}
      <div
        className="qc-card p-4 bg-white space-y-3"
        style={{ borderTopWidth: "4px", borderTopColor: activeList.color }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShoppingBasket className="h-5 w-5 shrink-0" style={{ color: activeList.color }} />
              <h2
                className={`${
                  compact ? "text-base" : "text-xl sm:text-2xl"
                } font-extrabold text-[#181C1A] truncate`}
              >
                {activeList.name}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setRenameValue(activeList.name);
                  setShowManageActive((v) => !v);
                  setShowCreateForm(false);
                }}
                className="rounded-lg p-1 text-[#7F8782] hover:bg-[#EFEAE0] hover:text-[#181C1A] cursor-pointer"
                title="Renommer, changer la couleur, masquer ou supprimer cette liste"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="text-xs text-[#535C57] mt-0.5">
              {items.length === 0
                ? "Liste vide — ajoute des rabais depuis les circulaires ou le comparateur."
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
                Scanner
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

        {/* Inline Active List Customization Panel (Rename, Color, Hide, Delete) */}
        {showManageActive && (
          <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (renameValue.trim()) {
                  onUpdateListMeta(activeList.id, { name: renameValue.trim() });
                  setShowManageActive(false);
                }
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="flex-1 rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 text-xs font-bold"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#181C1A] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Renommer
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5 text-[#7F8782]" />
                {LIST_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onUpdateListMeta(activeList.id, { color: c.hex })}
                    style={{ backgroundColor: c.hex }}
                    className={`h-5 w-5 rounded-full transition cursor-pointer ${
                      activeList.color === c.hex ? "ring-2 ring-offset-2 ring-[#181C1A]" : ""
                    }`}
                    title={c.name}
                  />
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {visibleLists.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateListMeta(activeList.id, { hidden: true });
                      setShowManageActive(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
                  >
                    <EyeOff className="h-3 w-3" />
                    Masquer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDeleteList(activeList.id);
                    setShowManageActive(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#FCECE7] px-2.5 py-1 text-[11px] font-bold text-[#D94E28] hover:bg-[#D94E28] hover:text-white transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Progress Bar */}
        {items.length > 0 && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE0]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%`, backgroundColor: activeList.color }}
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
            placeholder={`Ajouter à « ${activeList.name} »…`}
            className="flex-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-xs sm:text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            style={{ backgroundColor: activeList.color }}
            className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold text-white hover:opacity-90 cursor-pointer"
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
            Cette liste couvre <strong>{stats.distinctOriginalStores} bannières</strong>. Au lieu de
            faire {stats.distinctOriginalStores} arrêts, tu peux faire un seul arrêt chez{" "}
            <strong>{priceMatchStore}</strong> et présenter tes{" "}
            <strong>
              {stats.priceMatchCount || stats.distinctOriginalStores - 1} preuves Imbattable
            </strong>{" "}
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
        <div className="qc-card p-8 text-center space-y-2 bg-white">
          <ListChecks className="h-8 w-8 mx-auto text-[#7F8782]" />
          <p className="text-sm font-bold text-[#181C1A]">
            La liste « {activeList.name} » est vide
          </p>
          <p className="text-xs text-[#535C57]">
            Clique sur <strong>+</strong> sur n&apos;importe quel rabais dans un circulaire ou le
            comparateur pour l&apos;ajouter ici.
          </p>
        </div>
      ) : grouped.length === 0 ? (
        <div className="qc-card p-6 text-center text-xs text-[#535C57] bg-white">
          Aucun article marqué « Imbattable » dans cette liste.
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
                    <button
                      type="button"
                      onClick={() => onToggleChecked(it.id)}
                      aria-label={it.checked ? "Décocher" : "Cocher comme pris"}
                      style={
                        it.checked
                          ? { backgroundColor: activeList.color, borderColor: activeList.color }
                          : undefined
                      }
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 transition cursor-pointer ${
                        it.checked
                          ? "text-white"
                          : "border-[#CFC6B5] bg-white hover:border-[#114B3C]"
                      }`}
                    >
                      {it.checked && <Check className="h-4 w-4 stroke-[3]" />}
                    </button>

                    {it.cutoutImageUrl && !compact && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.cutoutImageUrl}
                        alt={it.name}
                        className="h-14 w-14 rounded-lg object-contain bg-white border border-[#EFEAE0] p-1 shrink-0"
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

                        {otherVisibleLists.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMovingItemId((curr) => (curr === it.id ? null : it.id))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2 py-1 text-[11px] font-semibold text-[#535C57] hover:bg-[#FAF8F4] cursor-pointer"
                            title="Déplacer vers une autre liste"
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      {movingItemId === it.id && otherVisibleLists.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1 rounded-lg bg-[#FAF8F4] border border-[#E5DFD3] p-2">
                          <span className="text-[10px] font-bold text-[#7F8782] mr-1">
                            Déplacer vers :
                          </span>
                          {otherVisibleLists.map((target) => (
                            <button
                              key={target.id}
                              type="button"
                              onClick={() => {
                                onMoveItemToList(it.id, target.id);
                                setMovingItemId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-white border border-[#E5DFD3] px-2 py-0.5 text-[11px] font-bold text-[#181C1A] hover:border-[#114B3C] cursor-pointer"
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: target.color }}
                              />
                              {target.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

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
