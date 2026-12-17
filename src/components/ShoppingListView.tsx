"use client";

import { useMemo, useState } from "react";
import {
  MapPin,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FolderPlus,
  GripVertical,
  ListChecks,
  Minus,
  Palette,
  Pencil,
  PiggyBank,
  RotateCcw,
  Plus,
  ScanBarcode,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Store,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import { resolveOfferTiming } from "@/lib/offer-timing";
import { offerPeekFromListItem, type OfferPeek } from "@/lib/offer-navigation";
import { classifyAisle, convertWeightBadgeText, formatCAD, formatSavings } from "@/lib/pricing";
import { getAisleEmoji } from "@/lib/search-taxonomy";
import { countAffected, type ListResetMode } from "@/lib/list-reset";
import {
  AISLE_ROUTE_PRESETS,
  computeItemNetPricing,
  isExpiredListItem,
  computeListMetrics,
  moveAisleInOrder,
  normalizeAisleOrder,
  reorderAisleOrder,
  sortAisleGroups,
  tripOptimizerProofText,
} from "@/lib/shopping-helpers";
import type {
  GroceryAisle,
  ShoppingListCollection,
  ShoppingListItem,
  WeightDisplayUnit,
} from "@/lib/types";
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

export interface ItemCouponPatch {
  couponDiscount?: number | null;
  cashbackDiscount?: number | null;
  loyaltyBonusDollars?: number | null;
  couponNote?: string | null;
}

interface ShoppingListViewProps {
  lists: ShoppingListCollection[];
  activeListId: string;
  priceMatchStore: string;
  weightUnit?: WeightDisplayUnit;
  compact?: boolean;
  walletCardCount?: number;
  customAisleOrder?: GroceryAisle[];
  aisleOrderByStore?: Record<string, GroceryAisle[]>;
  onUpdateAisleOrder?: (order: GroceryAisle[], storeKey?: string | null) => void;
  onUpdateItemCoupons?: (itemId: string, patch: ItemCouponPatch) => void;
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
  /** 17 déc. 2026 : tout décocher, retirer les cochés ou vider la liste (avec « Annuler »). */
  onResetList?: (mode: ListResetMode) => void;
  onAddManualItem: (name: string, aisle: GroceryAisle) => void;
  onOpenPriceMatch: (proof: PriceMatchProofData) => void;
  onOpenWallet?: () => void;
  onOpenScanner?: () => void;
  onArchiveBasket?: () => void;
  /** V4.3 : rouvre le circulaire exactement à l'endroit où l'article a été vu */
  onOpenInFlyer?: (offer: OfferPeek) => void;
}

function parseDollarInput(raw: string): number | null {
  const cleaned = raw.replace(",", ".").trim();
  if (!cleaned) return null;
  const val = Number.parseFloat(cleaned);
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val * 100) / 100;
}

export function ShoppingListView({
  lists,
  activeListId,
  priceMatchStore,
  weightUnit = "100g",
  compact = false,
  walletCardCount = 0,
  customAisleOrder,
  aisleOrderByStore,
  onUpdateAisleOrder,
  onUpdateItemCoupons,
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
  onResetList,
  onAddManualItem,
  onOpenPriceMatch,
  onOpenWallet,
  onOpenScanner,
  onArchiveBasket,
  onOpenInFlyer,
}: ShoppingListViewProps) {
  const [groupBy, setGroupBy] = useState<"store" | "aisle" | "pricematch">("store");
  const [manualText, setManualText] = useState("");

  // Multi-list manager UI states
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0].hex);

  const [showManageActive, setShowManageActive] = useState(false);
  const [showResetMenu, setShowResetMenu] = useState(false);
  // V3.5 (P1-16) : confirmation explicite en 2 étapes avant toute action destructrice
  const [pendingConfirm, setPendingConfirm] = useState<{ message: string; confirmLabel: string; run: () => void } | null>(null);
  const askDeleteList = (id: string) => {
    const target = lists.find((l) => l.id === id);
    const count = target?.items.length ?? 0;
    setPendingConfirm({
      message: `Supprimer définitivement « ${target?.name ?? "cette liste"} » (${count} article${count > 1 ? "s" : ""}) ?`,
      confirmLabel: "Oui, supprimer",
      run: () => onDeleteList(id),
    });
  };
  const [renameValue, setRenameValue] = useState("");
  const [showHiddenLists, setShowHiddenLists] = useState(false);
  const [movingItemId, setMovingItemId] = useState<string | null>(null);

  // V3 #10 Couponing inline drawer state
  const [couponItemId, setCouponItemId] = useState<string | null>(null);

  // V3 #11 Custom Aisle Order editor state
  const [aisleEditorOpen, setAisleEditorOpen] = useState(false);
  const [selectedRouteStore, setSelectedRouteStore] = useState<string>("__DEFAULT__");
  const [dragAisleIdx, setDragAisleIdx] = useState<number | null>(null);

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

  // Effective aisle order (supports optional per-store profile!)
  const activeAisleOrder = useMemo(() => {
    if (selectedRouteStore !== "__DEFAULT__" && aisleOrderByStore?.[selectedRouteStore]) {
      return normalizeAisleOrder(aisleOrderByStore[selectedRouteStore]);
    }
    return normalizeAisleOrder(customAisleOrder);
  }, [selectedRouteStore, aisleOrderByStore, customAisleOrder]);

  const storeRouteChoices = useMemo(() => {
    const base = ["Maxi", "Super C", "IGA", "Metro", "Walmart", "Costco", "Adonis"];
    const fromItems = items
      .map((i) => i.merchant)
      .filter((m) => m && m !== "Ajout manuel");
    return Array.from(new Set([...base, ...fromItems]));
  }, [items]);

  const stats = useMemo(() => {
    const metrics = computeListMetrics(items);
    const byStore = new Map<string, { count: number; subtotal: number }>();

    for (const it of items) {
      // Audit déc. 2026 (§9.4) : un article expiré ne compte dans aucun sous-total.
      if (isExpiredListItem(it)) continue;
      const p = computeItemNetPricing(it);
      const key = it.isPriceMatch ? `${priceMatchStore} (Imbattable)` : it.merchant;
      const curr = byStore.get(key) ?? { count: 0, subtotal: 0 };
      byStore.set(key, { count: curr.count + 1, subtotal: curr.subtotal + p.lineNet });
    }

    const storeBreakdown = Array.from(byStore.entries())
      .map(([store, info]) => ({ store, ...info }))
      .sort((a, b) => b.count - a.count);

    // §9.4 : l'optimiseur ignore aussi les articles expirés (ils ne seront pas achetés à ce prix).
    const distinctOriginalStores = new Set(
      items.filter((i) => !isExpiredListItem(i)).map((i) => i.merchant)
    ).size;

    return {
      ...metrics,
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

    const entries = Array.from(map.entries()).map(([group, list]) => ({
      group,
      items: [...list].sort((a, b) => Number(a.checked) - Number(b.checked)),
    }));

    if (groupBy === "aisle") {
      return sortAisleGroups(entries, activeAisleOrder);
    }

    return entries.sort((a, b) => a.group.localeCompare(b.group, "fr-CA"));
  }, [items, groupBy, activeAisleOrder]);

  const progressPct = items.length ? Math.round((stats.checkedCount / items.length) * 100) : 0;

  const commitAisleOrder = (nextOrder: GroceryAisle[]) => {
    if (!onUpdateAisleOrder) return;
    onUpdateAisleOrder(
      nextOrder,
      selectedRouteStore === "__DEFAULT__" ? null : selectedRouteStore
    );
  };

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
                {/* V3.5 (P1-11) : compteur explicite « restants/total » identique partout */}
                <span
                  className={`font-mono text-[10px] ${
                    isActive ? "text-white/85" : "text-[#7F8782]"
                  }`}
                  title={`${remaining} restant${remaining > 1 ? "s" : ""} sur ${list.items.length}`}
                  aria-label={`${remaining} article${remaining > 1 ? "s" : ""} restant${remaining > 1 ? "s" : ""} sur ${list.items.length}`}
                >
                  {remaining}/{list.items.length}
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
                  <span
                    className="font-mono text-[10px] text-[#7F8782]"
                    title={`${hl.items.filter((i) => !i.checked).length} restant(s) sur ${hl.items.length}`}
                  >
                    {hl.items.filter((i) => !i.checked).length}/{hl.items.length}
                  </span>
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
                    onClick={() => askDeleteList(hl.id)}
                    className="rounded-md p-1 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                    title="Supprimer définitivement"
                    aria-label={`Supprimer définitivement la liste ${hl.name}`}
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
                aria-label="Fermer la création de liste"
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
                    aria-label={`Couleur ${c.name}`}
                    aria-pressed={newListColor === c.hex}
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
                aria-label="Renommer, changer la couleur, masquer ou supprimer cette liste"
                type="button"
                onClick={() => {
                  setRenameValue(activeList.name);
                  setShowManageActive((v) => !v);
                  setShowResetMenu(false);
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
                : `${stats.checkedCount} / ${items.length} dans le panier · Net estimé ${formatCAD(
                    stats.netTotal
                  )}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* V3 #9 — 1-Tap Loyalty Wallet Button (In-store checkout!) */}
            {onOpenWallet && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#181C1A]/20 bg-[#181C1A] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#114B3C] transition cursor-pointer"
                title="Afficher tes cartes de fidélité en code-barres plein écran à la caisse"
              >
                <CreditCard className="h-3.5 w-3.5 text-[#FFD100]" />
                <span>{compact ? "Cartes" : "Mes cartes"}</span>
                {walletCardCount > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 text-[10px] font-mono">
                    {walletCardCount}
                  </span>
                )}
              </button>
            )}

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
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowResetMenu((v) => !v);
                  setShowManageActive(false);
                }}
                aria-expanded={showResetMenu}
                aria-controls="qc-list-reset-menu"
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold cursor-pointer transition ${
                  showResetMenu
                    ? "border-[#D94E28]/40 bg-[#FCECE7] text-[#D94E28]"
                    : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#FCECE7] hover:text-[#D94E28]"
                }`}
                title="Tout décocher, retirer les articles cochés ou vider la liste"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Vider
              </button>
            )}
          </div>
        </div>

        {showResetMenu && items.length > 0 && (
          <div
            id="qc-list-reset-menu"
            role="group"
            aria-label="Vider ou réinitialiser la liste"
            className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-2 space-y-1"
          >
            {(
              [
                {
                  mode: "uncheck" as const,
                  icon: RotateCcw,
                  label: "Tout décocher",
                  hint: "Garde les articles pour refaire la même épicerie",
                },
                {
                  mode: "checked" as const,
                  icon: CheckCircle2,
                  label: "Retirer les cochés",
                  hint: "Enlève ce qui est déjà dans le panier",
                },
                {
                  mode: "all" as const,
                  icon: Trash2,
                  label: "Vider la liste",
                  hint: "Retire tous les articles, la liste reste",
                },
              ]
            ).map(({ mode, icon: Icon, label, hint }) => {
              const n = countAffected(items, mode);
              const danger = mode === "all";
              const run = () => {
                if (onResetList) onResetList(mode);
                else if (mode === "checked") onClearChecked();
                setShowResetMenu(false);
              };
              const available = n > 0 && (Boolean(onResetList) || mode === "checked");
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={!available}
                  onClick={run}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                    available
                      ? danger
                        ? "cursor-pointer hover:bg-[#FCECE7]"
                        : "cursor-pointer hover:bg-[#EFEAE0]"
                      : "cursor-not-allowed opacity-45"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${danger ? "text-[#D94E28]" : "text-[#114B3C]"}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-xs font-extrabold ${
                        danger ? "text-[#D94E28]" : "text-[#181C1A]"
                      }`}
                    >
                      {label}
                      {n > 0 && (
                        <span className="ml-1 font-mono font-bold text-[#7F8782] tabular-nums">({n})</span>
                      )}
                    </span>
                    <span className="block text-[11px] text-[#535C57]">{hint}</span>
                  </span>
                </button>
              );
            })}
            <p className="px-2.5 pt-1 text-[11px] text-[#7F8782]">
              Tu pourras annuler pendant quelques secondes. Pour effacer la liste elle-même : crayon ✏️ → Supprimer.
            </p>
          </div>
        )}

        {/* Inline Active List Customization Panel (Rename, Color, Hide, Delete) */}
        {pendingConfirm && (
          <div
            role="alertdialog"
            aria-live="assertive"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F2C3B5] bg-[#FCECE7] px-3 py-2 text-xs"
          >
            <span className="font-bold text-[#8E2F14]">{pendingConfirm.message}</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  pendingConfirm.run();
                  setPendingConfirm(null);
                }}
                className="rounded-lg bg-[#D94E28] px-2.5 py-1 font-bold text-white hover:bg-[#B83B19] cursor-pointer"
              >
                {pendingConfirm.confirmLabel}
              </button>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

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
                    aria-label={`Couleur de la liste : ${c.name}`}
                    aria-pressed={activeList.color === c.hex}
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
                    askDeleteList(activeList.id);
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

        {/* Progress Bar + Net Couponing Total (#10) */}
        {items.length > 0 && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE0]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%`, backgroundColor: activeList.color }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono font-extrabold text-[#114B3C] tabular-nums">
                  Total net : {formatCAD(stats.netTotal)}
                </span>
                {stats.couponSavings > 0 && (
                  <span className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums">
                    {formatCAD(stats.grossTotal)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {stats.couponSavings > 0 && (
                  <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[11px] font-extrabold text-[#114B3C] whitespace-nowrap">
                    🎟️ {formatSavings(stats.couponSavings)} coupons
                  </span>
                )}
                {stats.totalSavings > 0 && (
                  <span
                    className="font-bold text-[#114B3C] whitespace-nowrap"
                    title={`Circulaires : ${formatCAD(stats.flyerSavings)} · Coupons : ${formatCAD(stats.couponSavings)}`}
                  >
                    Économies : {formatSavings(stats.totalSavings)}
                  </span>
                )}
              </div>
            </div>
            {stats.expiredCount > 0 && (
              <p className="text-[11px] font-semibold text-[#B83B19]">
                ⛔ {stats.expiredCount} article{stats.expiredCount > 1 ? "s" : ""} à l&apos;offre expirée{" "}
                {stats.expiredCount > 1 ? "ne sont" : "n'est"} pas compté{stats.expiredCount > 1 ? "s" : ""} dans le total
                ni dans les économies.
              </p>
            )}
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
          <div className="space-y-2">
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

            {/* V3 #11 — Custom Aisle Order Bar & Editor (when sorted "Par rayon") */}
            {groupBy === "aisle" && onUpdateAisleOrder && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setAisleEditorOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                      aisleEditorOpen
                        ? "border-[#114B3C] bg-[#114B3C] text-white"
                        : "border-[#B6DDD0] bg-[#F3FAF7] text-[#114B3C] hover:bg-[#E6F2EE]"
                    }`}
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    ↕️ Ordre des rayons
                    {selectedRouteStore !== "__DEFAULT__" ? ` (${selectedRouteStore})` : ""}
                  </button>

                  {!aisleEditorOpen && (
                    <span className="text-[11px] text-[#7F8782]">
                      Adapte le parcours à ton magasin pour zéro aller-retour
                    </span>
                  )}
                </div>

                {aisleEditorOpen && (
                  <div className="rounded-xl border border-[#B6DDD0] bg-[#FAF8F4] p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#114B3C]">
                        Personnalise ton parcours en magasin
                      </span>
                      <select
                        value={selectedRouteStore}
                        onChange={(e) => setSelectedRouteStore(e.target.value)}
                        className="rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#181C1A]"
                      >
                        <option value="__DEFAULT__">Parcours par défaut</option>
                        {storeRouteChoices.map((st) => (
                          <option key={st} value={st}>
                            Parcours {st}
                            {aisleOrderByStore?.[st] ? " ✓" : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Quick Route Presets */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold text-[#7F8782]">Modèles :</span>
                      {AISLE_ROUTE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => commitAisleOrder(preset.order)}
                          title={preset.description}
                          className="rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer"
                        >
                          {preset.emoji} {preset.label}
                        </button>
                      ))}
                    </div>

                    {/* Tactile Up/Down + Desktop Drag-and-Drop Aisle List */}
                    <div className="space-y-1">
                      {activeAisleOrder.map((aisle, idx) => (
                        <div
                          key={aisle}
                          draggable
                          onDragStart={() => setDragAisleIdx(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragAisleIdx !== null && dragAisleIdx !== idx) {
                              commitAisleOrder(
                                reorderAisleOrder(activeAisleOrder, dragAisleIdx, idx)
                              );
                            }
                            setDragAisleIdx(null);
                          }}
                          onDragEnd={() => setDragAisleIdx(null)}
                          className={`flex items-center justify-between gap-2 rounded-lg border bg-white px-2.5 py-1.5 text-xs transition ${
                            dragAisleIdx === idx
                              ? "border-[#114B3C] opacity-60"
                              : "border-[#EFEAE0] hover:border-[#CFC6B5]"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <GripVertical className="h-3.5 w-3.5 text-[#7F8782] shrink-0 cursor-grab hidden sm:block" />
                            <span className="font-mono text-[10px] font-bold text-[#7F8782] w-4">
                              {idx + 1}.
                            </span>
                            <span className="font-bold text-[#181C1A] truncate">
                              {getAisleEmoji(aisle)} {aisle}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                commitAisleOrder(moveAisleInOrder(activeAisleOrder, aisle, -1))
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:bg-[#114B3C] hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label={`Monter ${aisle}`}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === activeAisleOrder.length - 1}
                              onClick={() =>
                                commitAisleOrder(moveAisleInOrder(activeAisleOrder, aisle, 1))
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:bg-[#114B3C] hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label={`Descendre ${aisle}`}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Trip Optimizer Banner (full view only) */}
      {!compact && items.length > 0 && stats.distinctOriginalStores >= 2 && (
        <div className="qc-card p-4 bg-[#F3FAF7] border-[#B6DDD0] space-y-2">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#114B3C]">
            <Sparkles className="h-4 w-4" />
            Optimiseur de tournée &amp; Imbattable ({priceMatchStore})
          </div>
          <p className="text-xs text-[#2D4F44] leading-relaxed">
            Cette liste couvre <strong>{stats.distinctOriginalStores} bannières</strong>. Au lieu de
            faire {stats.distinctOriginalStores} arrêts, tu peux faire un seul arrêt chez{" "}
            <strong>{priceMatchStore}</strong>.{" "}
            {tripOptimizerProofText(stats.priceMatchCount, priceMatchStore)}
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
                  {groupBy === "aisle" ? `${getAisleEmoji(group)} ${group}` : group}
                </span>
                <span className="text-[11px] font-mono font-semibold text-[#535C57]">
                  {groupItems.filter((i) => i.checked).length}/{groupItems.length}
                </span>
              </div>

              <div className="divide-y divide-[#EFEAE0]">
                {groupItems.map((it) => {
                  const pricing = computeItemNetPricing(it);
                  const couponOpen = couponItemId === it.id;
                  const timing =
                    it.merchant !== "Ajout manuel" && (it.validFrom || it.validTo || it.saleStory)
                      ? resolveOfferTiming({
                          validFrom: it.validFrom,
                          validTo: it.validTo,
                          saleStory: it.saleStory,
                          name: it.name,
                        })
                      : null;
                  const showTimingBadge = Boolean(
                    timing &&
                      (timing.isExpired ||
                        timing.status === "ending_soon" ||
                        timing.isUpcoming ||
                        timing.isLimitedDays)
                  );

                  return (
                    <div
                      key={it.id}
                      className={`p-3 flex flex-col gap-2 transition ${
                        it.checked
                          ? "bg-[#FAF8F4] opacity-65"
                          : timing?.isExpired
                            ? "bg-[#FFF8F6]"
                            : "bg-white"
                      }`}
                    >
                      <div className="flex items-start gap-3">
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
                            loading="lazy"
                            decoding="async"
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
                            {(() => {
                              const displayedBadge = convertWeightBadgeText(it.unitBadge, weightUnit);
                              return displayedBadge ? (
                                <span className="font-mono text-[#7F8782]">· {displayedBadge}</span>
                              ) : null;
                            })()}
                            {showTimingBadge && timing && (
                              <span
                                title={timing.detailLabel}
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-extrabold border ${
                                  timing.isExpired
                                    ? "bg-[#FCECE7] border-[#F2C3B5] text-[#B83B19]"
                                    : timing.isUpcoming
                                      ? "bg-[#F3EEFF] border-[#D7C4FF] text-[#6D28D9]"
                                      : "bg-[#FDF4E3] border-[#ECD5A6] text-[#9A5B04]"
                                }`}
                              >
                                {timing.shortBadge}
                              </span>
                            )}
                            {it.isPriceMatch && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                                <ShieldCheck className="h-3 w-3" />
                                Imbattable
                              </span>
                            )}
                            {pricing.hasCoupons && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8F5D0B]">
                                🎟️ -{formatCAD(pricing.unitCouponStack)} cumulés
                                {it.couponNote ? ` (${it.couponNote})` : ""}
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

                            {/* V3 #10 — Inline Couponing Calculator Button */}
                            {onUpdateItemCoupons && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCouponItemId((curr) => (curr === it.id ? null : it.id))
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                                  pricing.hasCoupons || couponOpen
                                    ? "border-[#B87A14]/40 bg-[#FDF4E3] text-[#8F5D0B]"
                                    : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#B87A14] hover:text-[#8F5D0B]"
                                }`}
                                title="Cumuler un coupon papier, une remise Checkout 51 / Caddle / Eclipsa ou des points perso"
                              >
                                <Ticket className="h-3 w-3" />
                                {pricing.hasCoupons ? "Coupon ✓" : "+ Coupon"}
                              </button>
                            )}

                            {it.merchant !== "Ajout manuel" && it.price === null && (
                              <span
                                className="inline-flex items-center gap-1 rounded-lg border border-[#ECD5A6] bg-[#FDF4E3] px-2 py-1 text-[11px] font-bold text-[#8F5D0B]"
                                title="Article sans prix fixe au circulaire : rappel seulement, hors total et hors Imbattable"
                              >
                                Prix à vérifier
                              </span>
                            )}

                            {it.merchant !== "Ajout manuel" && it.price !== null && (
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
                                      unitBadge: convertWeightBadgeText(it.unitBadge, weightUnit),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#181C1A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#114B3C] cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Preuve caisse
                                </button>
                              </>
                            )}

                            {onOpenInFlyer && it.flyerId && it.flyerItemId ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const peek = offerPeekFromListItem(it);
                                  if (peek) onOpenInFlyer(peek);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#B6DDD0] bg-[#F3FAF7] px-2 py-1 text-[11px] font-semibold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                                title={`Voir dans le circulaire ${it.merchant}`}
                                aria-label={`Voir ${it.name} dans le circulaire ${it.merchant}`}
                              >
                                <MapPin className="h-3 w-3" />
                                {compact ? "" : "Circulaire"}
                              </button>
                            ) : null}

                            {otherVisibleLists.length > 0 && (
                              <button
                                aria-label="Déplacer vers une autre liste"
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

                        {/* Right Price Column: Shows strikethrough gross -> real net price (#10) */}
                        <div className="flex flex-col items-end justify-between gap-2 shrink-0">
                          <div className="text-right">
                            {pricing.hasCoupons && pricing.unitGross !== null ? (
                              <>
                                <div className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums leading-none">
                                  {formatCAD(pricing.lineGross)}
                                </div>
                                <div className="font-mono text-sm sm:text-base font-black text-[#114B3C] tabular-nums leading-tight">
                                  {formatCAD(pricing.lineNet)}{" "}
                                  <span className="text-[10px] font-sans font-bold">net</span>
                                </div>
                              </>
                            ) : (
                              <div className="font-mono text-sm sm:text-base font-extrabold text-[#D94E28] tabular-nums whitespace-nowrap">
                                {it.price !== null ? formatCAD(pricing.lineGross) : (
                                  <span className="font-sans text-[11px] font-bold text-[#8F5D0B]">Prix à vérifier</span>
                                )}
                              </div>
                            )}
                            {timing?.isExpired && (
                              <div className="text-[10px] font-bold text-[#B83B19]">Hors total</div>
                            )}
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

                      {/* V3 #10 — Inline Couponing Calculator Drawer */}
                      {couponOpen && onUpdateItemCoupons && (
                        <div className="rounded-xl border border-[#ECD5A6] bg-[#FFFBF2] p-3 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-[#8F5D0B]">
                              🎟️ Calculateur Couponing (par unité)
                            </span>
                            <div className="flex items-center gap-1">
                              {[0.5, 1, 2].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    onUpdateItemCoupons(it.id, {
                                      couponDiscount:
                                        Math.round(((it.couponDiscount ?? 0) + preset) * 100) /
                                        100,
                                    })
                                  }
                                  className="rounded-md bg-white border border-[#ECD5A6] px-2 py-0.5 font-mono text-[11px] font-bold text-[#8F5D0B] hover:bg-[#B87A14] hover:text-white transition cursor-pointer"
                                >
                                  +{formatCAD(preset)}
                                </button>
                              ))}
                              {pricing.hasCoupons && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateItemCoupons(it.id, {
                                      couponDiscount: null,
                                      cashbackDiscount: null,
                                      loyaltyBonusDollars: null,
                                      couponNote: null,
                                    })
                                  }
                                  className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-[#D94E28] hover:underline cursor-pointer"
                                >
                                  Effacer
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <label className="space-y-1">
                              <span className="block text-[10px] font-bold text-[#535C57]">
                                Coupon papier / Websaver ($)
                              </span>
                              <input
                                type="number"
                                step="0.25"
                                min="0"
                                value={it.couponDiscount ?? ""}
                                onChange={(e) =>
                                  onUpdateItemCoupons(it.id, {
                                    couponDiscount: parseDollarInput(e.target.value),
                                  })
                                }
                                placeholder="0,00"
                                className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 font-mono text-xs font-bold"
                              />
                            </label>

                            <label className="space-y-1">
                              <span className="block text-[10px] font-bold text-[#535C57]">
                                Checkout 51 / Caddle / Eclipsa ($)
                              </span>
                              <input
                                type="number"
                                step="0.25"
                                min="0"
                                value={it.cashbackDiscount ?? ""}
                                onChange={(e) =>
                                  onUpdateItemCoupons(it.id, {
                                    cashbackDiscount: parseDollarInput(e.target.value),
                                  })
                                }
                                placeholder="0,00"
                                className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 font-mono text-xs font-bold"
                              />
                            </label>

                            <label className="space-y-1">
                              <span className="block text-[10px] font-bold text-[#535C57]">
                                Offre points perso PC / Moi ($)
                              </span>
                              <input
                                type="number"
                                step="0.25"
                                min="0"
                                value={it.loyaltyBonusDollars ?? ""}
                                onChange={(e) =>
                                  onUpdateItemCoupons(it.id, {
                                    loyaltyBonusDollars: parseDollarInput(e.target.value),
                                  })
                                }
                                placeholder="0,00"
                                className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 font-mono text-xs font-bold"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <input
                              type="text"
                              value={it.couponNote ?? ""}
                              onChange={(e) =>
                                onUpdateItemCoupons(it.id, {
                                  couponNote: e.target.value || null,
                                })
                              }
                              placeholder="Note rapide (ex. Checkout 51 + 2000 pts PC)…"
                              className="flex-1 min-w-[180px] rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setCouponItemId(null)}
                              className="rounded-lg bg-[#114B3C] px-3 py-1 text-xs font-bold text-white cursor-pointer"
                            >
                              OK
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
