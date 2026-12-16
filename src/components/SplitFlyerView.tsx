"use client";

import { buildFlyerOptions, dedupeFlyerSummariesById } from "@/lib/dedupe";
import { isNonFoodMerchant } from "@/lib/food-guard";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Flame,
  Link2,
  Link2Off,
  Loader2,
  Pencil,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD } from "@/lib/pricing";
import { offerScore10 } from "@/lib/offer-score";
import { getBannerTheme, getFoodEmoji } from "@/lib/search-taxonomy";
import type { FavoriteMerchant, FlyerDetailResponse, FlyerItem, FlyerSummary } from "@/lib/types";
import {
  FlyerPageCanvas,
  type FlyerPageCanvasHandle,
  type VisualFilterMode,
} from "./FlyerPageCanvas";

interface SplitFlyerViewProps {
  flyers: FlyerSummary[];
  initialLeftFlyer: FlyerSummary | null;
  favoriteMerchants: FavoriteMerchant[];
  postalCode: string;
  isInList: (flyerItemId: number) => boolean;
  onClose: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
}

/** V3.5 (P1-M3) : une épicerie alimentaire QC avec tuiles visuelles (jamais Princess Auto par défaut). */
function isGroceryVisualFlyer(f: FlyerSummary): boolean {
  return (
    f.isMajorQuebecGrocery &&
    !isNonFoodMerchant(f.merchant) &&
    f.status !== "preview" &&
    Boolean(f.path && f.resolutions.length)
  );
}

export function pickDefaultLeftFlyer(
  flyers: FlyerSummary[],
  favorites: FavoriteMerchant[]
): FlyerSummary | null {
  const favKeys = new Set(favorites.map((m) => merchantCanonicalKey(m.merchantName)));
  return (
    flyers.find((f) => isGroceryVisualFlyer(f) && favKeys.has(merchantCanonicalKey(f.merchant))) ??
    flyers.find((f) => isGroceryVisualFlyer(f)) ??
    flyers.find((f) => !isNonFoodMerchant(f.merchant)) ??
    flyers[0] ??
    null
  );
}

function pickDefaultRightFlyer(
  flyers: FlyerSummary[],
  left: FlyerSummary | null,
  favorites: FavoriteMerchant[]
): FlyerSummary | null {
  const candidates = flyers.filter((f) => f.id !== left?.id);
  if (!candidates.length) return left;
  const leftKey = left ? merchantCanonicalKey(left.merchant) : "";

  const favKeys = new Set(favorites.map((m) => merchantCanonicalKey(m.merchantName)));
  // Prefer a favorite grocery banner different from left with visual tiles
  const favVisual = candidates.find(
    (f) =>
      favKeys.has(merchantCanonicalKey(f.merchant)) &&
      merchantCanonicalKey(f.merchant) !== leftKey &&
      isGroceryVisualFlyer(f)
  );
  if (favVisual) return favVisual;

  // Prefer a major Quebec grocery banner different from left with visual tiles
  const majorVisual = candidates.find(
    (f) => isGroceryVisualFlyer(f) && merchantCanonicalKey(f.merchant) !== leftKey
  );
  if (majorVisual) return majorVisual;

  return candidates.find((f) => !isNonFoodMerchant(f.merchant)) ?? candidates[0];
}

interface SplitPaneProps {
  side: "left" | "right";
  flyer: FlyerSummary | null;
  allFlyers: FlyerSummary[];
  postalCode: string;
  quickCircleMode: boolean;
  visualFilter: VisualFilterMode;
  canvasRef: React.RefObject<FlyerPageCanvasHandle | null>;
  isInList: (flyerItemId: number) => boolean;
  onChangeFlyer: (flyer: FlyerSummary) => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onZoomChange: (zoom: number) => void;
}

function SplitFlyerPane({
  side,
  flyer,
  allFlyers,
  postalCode,
  quickCircleMode,
  visualFilter,
  canvasRef,
  isInList,
  onChangeFlyer,
  onSelectItem,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onZoomChange,
}: SplitPaneProps) {
  const flyerOptions = useMemo(() => buildFlyerOptions(allFlyers), [allFlyers]);
  const [pageIdx, setPageIdx] = useState(0);
  const [zoomPct, setZoomPct] = useState(100);
  const [cacheTick, setCacheTick] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const fetchKey = flyer ? `flyer_detail:${flyer.id}:${postalCode}` : "";
  void cacheTick;
  const detail = fetchKey ? (getClientCache<FlyerDetailResponse>(fetchKey) ?? null) : null;
  const hasError = Boolean(fetchKey && errorKey === fetchKey);
  const loading = Boolean(flyer && !detail && !hasError);

  useEffect(() => {
    if (!flyer || !fetchKey) return;
    if (getClientCache<FlyerDetailResponse>(fetchKey)) return;
    let cancelled = false;

    fetch(`/api/flyers/${flyer.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => {
        if (!r.ok) throw new Error("Erreur réseau");
        return r.json();
      })
      .then((data: FlyerDetailResponse) => {
        if (!cancelled) {
          // Audit 16 déc. 2026 (4.B2) : un détail incomplet n'est gardé que 60 s côté client,
          // comme le serveur — jamais 15 min comme un résultat complet.
          setClientCache(fetchKey, data, data.complete === false ? 60 * 1000 : undefined);
          setCacheTick((t) => t + 1);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorKey(fetchKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [flyer, postalCode, fetchKey]);

  const pages = useMemo(() => detail?.pages ?? [], [detail]);
  const safePageIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const activePage = pages[safePageIdx] ?? null;

  const itemScores = useMemo(() => {
    const map = new Map<number, number>();
    if (!detail) return map;
    for (const it of detail.items) {
      map.set(it.id, offerScore10(it));
    }
    return map;
  }, [detail]);

  const bannerTheme = useMemo(
    () => getBannerTheme(flyer?.merchant ?? "Circulaire"),
    [flyer?.merchant]
  );

  const hasVisualCanvas = Boolean(
    detail && activePage && detail.flyer.path && detail.flyer.resolutions.length
  );

  const handleZoomReported = useCallback(
    (z: number) => {
      setZoomPct(Math.round(z * 100));
      onZoomChange(z);
    },
    [onZoomChange]
  );

  return (
    <div className="flex flex-col rounded-2xl border border-[#E5DFD3] bg-white overflow-hidden h-full min-h-0 shadow-xs">
      {/* Pane Top Selector & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#114B3C] text-[10px] font-black text-white">
            {side === "left" ? "A" : "B"}
          </span>
          {flyer?.merchantLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              loading="lazy"
              decoding="async"
              src={flyer.merchantLogo}
              alt={flyer.merchant}
              className="h-6 w-6 rounded object-contain border border-[#EFEAE0] bg-white p-0.5 shrink-0"
            />
          )}
          <select
            value={flyer?.id ?? ""}
            onChange={(e) => {
              const nextId = Number(e.target.value);
              const found = allFlyers.find((f) => f.id === nextId);
              if (found) {
                setPageIdx(0);
                setZoomPct(100);
                onChangeFlyer(found);
              }
            }}
            className="min-w-0 flex-1 rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-xs font-extrabold text-[#181C1A] focus:border-[#114B3C] focus:outline-none truncate"
          >
            {(["Épiceries", "Autres commerces"] as const).map((group) => {
              const opts = flyerOptions.filter((o) => o.group === group);
              if (!opts.length) return null;
              return (
                <optgroup key={group} label={group}>
                  {opts.map((o) => (
                    <option key={o.flyer.id} value={o.flyer.id}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>

        {/* Independent Zoom Controls */}
        {hasVisualCanvas && (
          <div className="flex items-center gap-0.5 rounded-lg border border-[#E5DFD3] bg-white px-1 py-0.5 shrink-0">
            <button
              aria-label="Dézoomer"
              type="button"
              onClick={() => canvasRef.current?.zoomBy(-0.25)}
              className="rounded p-1 text-[#535C57] hover:bg-[#F7F5F0] hover:text-[#181C1A] cursor-pointer"
              title="Dézoomer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.resetCamera()}
              className="min-w-[2.4rem] text-center font-mono text-[11px] font-bold text-[#181C1A] cursor-pointer"
              title="Réinitialiser le zoom"
            >
              {zoomPct}%
            </button>
            <button
              aria-label="Zoomer"
              type="button"
              onClick={() => canvasRef.current?.zoomBy(0.25)}
              className="rounded p-1 text-[#535C57] hover:bg-[#F7F5F0] hover:text-[#181C1A] cursor-pointer"
              title="Zoomer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            {zoomPct !== 100 && (
              <button
                aria-label="Recentrer"
                type="button"
                onClick={() => canvasRef.current?.resetCamera()}
                className="rounded p-1 text-[#535C57] hover:bg-[#F7F5F0] cursor-pointer"
                title="Recentrer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Pane Canvas or Grid Fallback */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-[#535C57] bg-[#F7F5F0]">
          <Loader2 className="h-6 w-6 animate-spin text-[#114B3C]" />
          <span className="text-xs font-semibold">Chargement {flyer?.merchant}…</span>
        </div>
      ) : hasError ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs font-semibold text-[#D94E28] bg-[#F7F5F0]">
          Impossible de charger ce circulaire. Choisis une autre bannière ci-dessus.
        </div>
      ) : hasVisualCanvas && detail && activePage ? (
        <FlyerPageCanvas
          key={`${detail.flyer.id}-${activePage.id}`}
          ref={canvasRef}
          detail={detail}
          activePage={activePage}
          baseFitW={540}
          baseFitH={620}
          backgroundStyle={{ background: bannerTheme.fullscreenBg }}
          showHotspots={true}
          quickCircleMode={quickCircleMode}
          visualFilter={visualFilter}
          itemScores={itemScores}
          isInList={isInList}
          onSelectItem={onSelectItem}
          onAddToList={onAddToList}
          onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
          onZoomChange={handleZoomReported}
          minHeightClass="min-h-0"
        />
      ) : detail ? (
        /* Grid fallback for non-tiled flyers such as Costco Quebec */
        <div className="flex-1 overflow-y-auto p-3 bg-[#F7F5F0] space-y-2">
          <div className="text-[11px] font-semibold text-[#535C57] px-1">
            Vue catalogue ({detail.items.length} articles)
          </div>
          <div className="grid grid-cols-2 gap-2">
            {detail.items.slice(0, 60).map((it) => {
              const added = isInList(it.id);
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    if (quickCircleMode) {
                      if (added) onRemoveFromListByFlyerItemId(it.id);
                      else onAddToList(it);
                    } else {
                      onSelectItem(it);
                    }
                  }}
                  className={`text-left rounded-xl border p-2.5 bg-white hover:border-[#114B3C] transition cursor-pointer ${
                    added ? "border-[#114B3C] ring-1 ring-[#114B3C]" : "border-[#E5DFD3]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span>{getFoodEmoji(it.name, it.aisle)}</span>
                    <span className="font-mono font-black text-[#D94E28]">
                      {it.priceDisplay || (it.price !== null ? formatCAD(it.price) : "Voir circulaire")}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-[#181C1A] line-clamp-2">
                    {it.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Pane Bottom Page Strip */}
      {hasVisualCanvas && pages.length > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-[#E5DFD3] bg-white px-3 py-1.5">
          <button
            type="button"
            onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
            disabled={safePageIdx === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] px-2 py-1 text-[11px] font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#FAF8F4] cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Préc.
          </button>

          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
            {pages.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPageIdx(idx)}
                className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold cursor-pointer ${
                  idx === safePageIdx
                    ? "bg-[#114B3C] text-white"
                    : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0]"
                }`}
              >
                P.{p.page}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))}
            disabled={safePageIdx >= pages.length - 1}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] px-2 py-1 text-[11px] font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#FAF8F4] cursor-pointer"
          >
            Suiv.
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export function SplitFlyerView({
  flyers,
  initialLeftFlyer,
  favoriteMerchants,
  postalCode,
  isInList,
  onClose,
  onSelectItem,
  onAddToList,
  onRemoveFromListByFlyerItemId,
}: SplitFlyerViewProps) {
  // Audit 16 déc. 2026 (5.D6) : on ne retire que les vrais doublons (même id). Dédupliquer par
  // bannière/titre/dates AVANT de différencier rendait la seconde circulaire jumelle inaccessible ;
  // `buildFlyerOptions` différencie maintenant les libellés (« circulaire n° 2 ») sur chaque id.
  const uniqueFlyers = useMemo(() => dedupeFlyerSummariesById(flyers), [flyers]);
  const defaultLeft = initialLeftFlyer ?? pickDefaultLeftFlyer(uniqueFlyers, favoriteMerchants);
  const [leftFlyer, setLeftFlyer] = useState<FlyerSummary | null>(defaultLeft);
  const [rightFlyer, setRightFlyer] = useState<FlyerSummary | null>(() =>
    pickDefaultRightFlyer(uniqueFlyers, defaultLeft, favoriteMerchants)
  );
  const [syncZoom, setSyncZoom] = useState(false);
  const [quickCircleMode, setQuickCircleMode] = useState(false);
  const [visualFilter, setVisualFilter] = useState<VisualFilterMode>("all");

  const leftCanvasRef = useRef<FlyerPageCanvasHandle | null>(null);
  const rightCanvasRef = useRef<FlyerPageCanvasHandle | null>(null);
  const syncingRef = useRef(false);

  const handleLeftZoom = useCallback(
    (z: number) => {
      if (!syncZoom || syncingRef.current) return;
      syncingRef.current = true;
      rightCanvasRef.current?.setZoom(z);
      syncingRef.current = false;
    },
    [syncZoom]
  );

  const handleRightZoom = useCallback(
    (z: number) => {
      if (!syncZoom || syncingRef.current) return;
      syncingRef.current = true;
      leftCanvasRef.current?.setZoom(z);
      syncingRef.current = false;
    },
    [syncZoom]
  );

  return (
    <div className="space-y-3">
      {/* Split-Screen Top Bar */}
      <div className="qc-card bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Retour
          </button>
          <div className="flex items-center gap-2">
            <Columns2 className="h-4 w-4 text-[#114B3C]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#181C1A] leading-tight">
                Comparaison côte à côte de 2 circulaires
              </h2>
              <p className="text-[11px] text-[#535C57]">
                Même moteur Ultra-HD · Clique sur un produit à gauche ou à droite pour comparer ou
                ajouter à ta liste.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Circle Toggle */}
          <button
            type="button"
            onClick={() => setQuickCircleMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
              quickCircleMode
                ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#114B3C]"
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            Encerclage rapide {quickCircleMode ? "ON" : ""}
          </button>

          {/* Visual Filter Pills */}
          <div className="inline-flex rounded-xl bg-[#F7F5F0] p-0.5 border border-[#E5DFD3]">
            {(
              [
                { id: "all", label: "Tous" },
                { id: "deals8", label: "🔥 8/10+" },
                { id: "halal", label: "🌙 Halal" },
              ] as Array<{ id: VisualFilterMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVisualFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                  visualFilter === opt.id
                    ? "bg-[#114B3C] text-white"
                    : "text-[#535C57] hover:text-[#181C1A]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Synchronized Zoom Toggle */}
          <button
            type="button"
            onClick={() => setSyncZoom((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
              syncZoom
                ? "border-[#B87A14] bg-[#FDF4E3] text-[#8F5D0B]"
                : "border-[#E5DFD3] bg-white text-[#535C57] hover:text-[#181C1A]"
            }`}
            title="Synchroniser le niveau de zoom entre le circulaire A et le circulaire B"
          >
            {syncZoom ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5" />}
            Zoom synchronisé
          </button>
        </div>
      </div>

      {/* Responsive Split-Screen Grid (Side-by-side on lg+, stacked on smaller screens) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 h-[82vh] min-h-[560px]">
        <SplitFlyerPane
          side="left"
          flyer={leftFlyer}
          allFlyers={uniqueFlyers}
          postalCode={postalCode}
          quickCircleMode={quickCircleMode}
          visualFilter={visualFilter}
          canvasRef={leftCanvasRef}
          isInList={isInList}
          onChangeFlyer={setLeftFlyer}
          onSelectItem={onSelectItem}
          onAddToList={onAddToList}
          onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
          onZoomChange={handleLeftZoom}
        />

        <SplitFlyerPane
          side="right"
          flyer={rightFlyer}
          allFlyers={uniqueFlyers}
          postalCode={postalCode}
          quickCircleMode={quickCircleMode}
          visualFilter={visualFilter}
          canvasRef={rightCanvasRef}
          isInList={isInList}
          onChangeFlyer={setRightFlyer}
          onSelectItem={onSelectItem}
          onAddToList={onAddToList}
          onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
          onZoomChange={handleRightZoom}
        />
      </div>

      {visualFilter !== "all" && (
        <div className="flex items-center justify-center gap-2 text-xs text-[#535C57]">
          <Flame className="h-3.5 w-3.5 text-[#D94E28]" />
          <span>
            Filtre visuel actif sur les 2 circulaires :{" "}
            <strong>{visualFilter === "deals8" ? "Aubaines 8/10+" : "Halal uniquement"}</strong>.
          </span>
        </div>
      )}
    </div>
  );
}
