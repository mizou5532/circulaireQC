"use client";

/**
 * Deux circulaires en même temps, style Vitrine : côte à côte à l'ordinateur, l'une au-dessus de l'autre au
 * téléphone. Une seule barre d'outils sert aux deux ; chaque moitié défile à son rythme.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { ArrowLeft, Lasso, Link2, Link2Off, Minus, Plus, RotateCcw, ShoppingBasket } from "lucide-react";
import { dedupeFlyerSummariesById } from "@/lib/dedupe";
import { MAX_STRIP_ZOOM, MIN_STRIP_ZOOM } from "@/lib/flyer-strip";
import { offerScore10 } from "@/lib/offer-score";
import { pickDefaultLeftFlyer, pickDefaultRightFlyer, shortFlyerChoices } from "@/lib/split-flyers";
import type { FavoriteMerchant, FlyerItem, FlyerSummary, WeightDisplayUnit } from "@/lib/types";
import type { FlyerPageCanvasHandle } from "../FlyerPageCanvas";
import { useFlyerDetail } from "../reader/useFlyerDetail";
import { FlyerStrip, type StripMarks } from "./FlyerStrip";
import { MerchantLogo, ProductCard, VtChip, VtSelect } from "./parts";
import { useWideScreen } from "./useWideScreen";
import "../../app/vitrine-reader.css";

type Filter = "all" | "deals8" | "halal";
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "Tout" },
  { id: "deals8", label: "Aubaines 8+" },
  { id: "halal", label: "Halal" },
];

interface HalfProps {
  side: "gauche" | "droite";
  flyer: FlyerSummary | null;
  choices: ReturnType<typeof shortFlyerChoices>;
  postalCode: string;
  weightUnit: WeightDisplayUnit;
  filter: Filter;
  circleMode: boolean;
  showExpired: boolean;
  canvasRef: RefObject<FlyerPageCanvasHandle | null>;
  isInList: (flyerItemId: number) => boolean;
  onChoose: (flyerId: string) => void;
  onOpen: (item: FlyerItem) => void;
  onToggleList: (item: FlyerItem) => void;
  onZoomChange: (zoom: number) => void;
}

function SplitHalf({
  side,
  flyer,
  choices,
  postalCode,
  weightUnit,
  filter,
  circleMode,
  showExpired,
  canvasRef,
  isInList,
  onChoose,
  onOpen,
  onToggleList,
  onZoomChange,
}: HalfProps) {
  const { detail, failed, retry } = useFlyerDetail(flyer, postalCode);
  const [pageIdx, setPageIdx] = useState(0);
  const pages = detail?.pages ?? [];
  const visual = Boolean(detail && detail.flyer.path && detail.flyer.resolutions.length && pages.length);

  const scores = useMemo(() => new Map((detail?.items ?? []).map((it) => [it.id, offerScore10(it)])), [detail]);
  const lit = useMemo(() => {
    if (filter === "all" || !detail) return null;
    return new Set(
      detail.items
        .filter((it) => (filter === "deals8" ? (scores.get(it.id) ?? 0) >= 8 : it.dietaryTags?.includes("halal")))
        .map((it) => it.id)
    );
  }, [filter, detail, scores]);
  const marks = useMemo<StripMarks>(
    () => ({
      touchable: true,
      showExpired,
      circleMode,
      lit,
      showNotes: filter === "deals8",
      selectedId: null,
      focusId: null,
      focusLabel: null,
      scores,
      isInList,
      onOpen,
      onToggleList,
    }),
    [showExpired, circleMode, lit, filter, scores, isInList, onOpen, onToggleList]
  );
  const items = detail && !visual ? (lit ? detail.items.filter((it) => lit.has(it.id)) : detail.items) : [];

  return (
    <section className="vt-half" aria-label={flyer ? `Circulaire ${flyer.merchant}` : `Circulaire de ${side}`}>
      <div className="vt-half-head">
        {flyer && <MerchantLogo merchant={flyer.merchant} />}
        <VtSelect
          label={`Circulaire de ${side}`}
          value={flyer ? String(flyer.id) : ""}
          options={choices}
          onChange={(id) => {
            setPageIdx(0);
            onChoose(id);
          }}
        />
        {visual && pages.length > 1 && (
          <VtSelect
            label={`Page de la circulaire de ${side}`}
            value={String(pageIdx)}
            options={pages.map((p, i) => ({ id: String(i), label: `${i + 1} / ${pages.length}` }))}
            onChange={(i) => setPageIdx(Number(i))}
          />
        )}
      </div>
      <div className="vt-half-body">
        {failed ? (
          <div className="vt-reader-note">
            <h2>Cette circulaire ne s’ouvre pas</h2>
            <p>Réessaie, ou choisis un autre magasin.</p>
            <button type="button" className="vt-btn vt-primary" onClick={retry}>
              <RotateCcw aria-hidden="true" />
              Réessayer
            </button>
          </div>
        ) : !detail ? (
          flyer && (
            <div className="vt-strip" data-layout="stack" role="status">
              <span className="sr-only">Ouverture de la circulaire {flyer.merchant}</span>
              <div className="vt-page vt-ghost" style={{ "--ar": 0.5 } as CSSProperties} />
            </div>
          )
        ) : visual ? (
          <FlyerStrip
            key={detail.flyer.id}
            ref={canvasRef}
            detail={detail}
            layout="stack"
            pageIdx={pageIdx}
            onPageChange={setPageIdx}
            onZoomChange={onZoomChange}
            goToItem={null}
            wheelZooms={false}
            marks={marks}
            label={`Circulaire ${detail.flyer.merchant}, ${pages.length} ${pages.length > 1 ? "pages" : "page"}`}
          />
        ) : (
          <div className="vt-reader-grid">
            <p className="vt-reader-only">{detail.flyer.merchant} n’a pas de pages à feuilleter : voici ses offres.</p>
            <div className="vt-grid">
              {items.map((it) => (
                <ProductCard
                  key={it.id}
                  item={{ ...it, quickScore10: scores.get(it.id) }}
                  weightUnit={weightUnit}
                  inList={isInList(it.id)}
                  onOpen={() => onOpen(it)}
                  onToggleList={() => onToggleList(it)}
                />
              ))}
            </div>
          </div>
        )}
        {lit?.size === 0 && (
          <p className="vt-half-none" role="status">
            {filter === "halal" ? "Aucune offre halal repérée ici." : "Aucune offre notée 8 ou plus ici."}
          </p>
        )}
      </div>
    </section>
  );
}

export function VitrineSplit({
  flyers,
  initialLeftFlyer,
  favoriteMerchants,
  postalCode,
  weightUnit,
  showExpiredOnFlyer,
  shoppingListCount,
  isInList,
  onClose,
  onSelectItem,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onOpenShoppingList,
}: {
  flyers: FlyerSummary[];
  initialLeftFlyer: FlyerSummary | null;
  favoriteMerchants: FavoriteMerchant[];
  postalCode: string;
  weightUnit: WeightDisplayUnit;
  showExpiredOnFlyer: boolean;
  shoppingListCount: number;
  isInList: (flyerItemId: number) => boolean;
  onClose: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onOpenShoppingList: () => void;
}) {
  const all = useMemo(() => dedupeFlyerSummariesById(flyers), [flyers]);
  const choices = useMemo(() => shortFlyerChoices(all), [all]);
  const [picked, setPicked] = useState<{ left: string | null; right: string | null }>({ left: null, right: null });
  const byId = (id: string | null) => (id ? (all.find((f) => String(f.id) === id) ?? null) : null);
  const left = byId(picked.left) ?? initialLeftFlyer ?? pickDefaultLeftFlyer(all, favoriteMerchants);
  const right = byId(picked.right) ?? pickDefaultRightFlyer(all, left, favoriteMerchants);

  const [filter, setFilter] = useState<Filter>("all");
  const [circleMode, setCircleMode] = useState(false);
  const [linked, setLinked] = useState(true);
  const [zoom, setZoom] = useState(1);
  const leftRef = useRef<FlyerPageCanvasHandle | null>(null);
  const rightRef = useRef<FlyerPageCanvasHandle | null>(null);
  const echo = useRef(false);
  const wide = useWideScreen("(min-width: 860px)");

  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const follow = useCallback(
    (other: RefObject<FlyerPageCanvasHandle | null>, z: number) => {
      if (echo.current) return;
      setZoom(z);
      if (!linked) return;
      echo.current = true;
      other.current?.setZoom(z);
      echo.current = false;
    },
    [linked]
  );
  const onLeftZoom = useCallback((z: number) => follow(rightRef, z), [follow]);
  const onRightZoom = useCallback((z: number) => follow(leftRef, z), [follow]);
  /** Les boutons valent toujours pour les deux ; liées, la première entraîne l'autre. */
  const both = (act: (strip: FlyerPageCanvasHandle) => void) => {
    const strips = [leftRef.current, rightRef.current].filter((s) => s !== null);
    for (const strip of linked ? strips.slice(0, 1) : strips) act(strip);
  };

  const toggleList = useCallback(
    (item: FlyerItem) => {
      if (isInList(item.id)) onRemoveFromListByFlyerItemId(item.id);
      else onAddToList(item);
    },
    [isInList, onRemoveFromListByFlyerItemId, onAddToList]
  );

  const half = {
    choices,
    postalCode,
    weightUnit,
    filter,
    circleMode,
    showExpired: showExpiredOnFlyer,
    isInList,
    onOpen: onSelectItem,
    onToggleList: toggleList,
  };
  return (
    <div className="vt-reader vt-two" data-testid="vitrine-split">
      <header className="vt-reader-head">
        <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer les deux circulaires">
          <ArrowLeft aria-hidden="true" />
        </button>
        <h1>Deux circulaires</h1>
        {wide ? (
          <div className="vt-two-filters" role="group" aria-label="Filtrer les deux circulaires">
            {FILTERS.map((f) => (
              <VtChip key={f.id} pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
              </VtChip>
            ))}
          </div>
        ) : (
          <VtSelect label="Filtrer les deux circulaires" value={filter} options={FILTERS} onChange={setFilter} />
        )}
        <button
          type="button"
          className="vt-btn vt-reader-list"
          aria-label={`Ma liste, ${shoppingListCount} ${shoppingListCount > 1 ? "produits" : "produit"} à acheter`}
          onClick={onOpenShoppingList}
        >
          <ShoppingBasket aria-hidden="true" />
          {shoppingListCount}
        </button>
      </header>

      <div className="vt-halves">
        <SplitHalf {...half} side="gauche" flyer={left} canvasRef={leftRef} onChoose={(id) => setPicked((p) => ({ ...p, left: id }))} onZoomChange={onLeftZoom} />
        <SplitHalf {...half} side="droite" flyer={right} canvasRef={rightRef} onChoose={(id) => setPicked((p) => ({ ...p, right: id }))} onZoomChange={onRightZoom} />
      </div>

      <div className="vt-reader-dock">
        <div className="vt-reader-bartools" role="toolbar" aria-label="Affichage des deux circulaires">
          <button type="button" aria-label="Réduire" disabled={zoom <= MIN_STRIP_ZOOM} onClick={() => both((s) => s.zoomBy(-0.25))}>
            <Minus aria-hidden="true" />
          </button>
          <button type="button" className="vt-reader-zoom" aria-label={`Taille : ${Math.round(zoom * 100)} %. Remettre à 100 %`} onClick={() => both((s) => s.resetCamera())}>
            {Math.round(zoom * 100)} %
          </button>
          <button type="button" aria-label="Agrandir" disabled={zoom >= MAX_STRIP_ZOOM} onClick={() => both((s) => s.zoomBy(0.25))}>
            <Plus aria-hidden="true" />
          </button>
          <i aria-hidden="true" />
          <button
            type="button"
            aria-pressed={linked}
            aria-label="Même taille pour les deux circulaires"
            title="Même taille pour les deux"
            onClick={() => {
              setLinked(!linked);
              // En reliant, la droite prend tout de suite la taille de la gauche.
              if (!linked) {
                echo.current = true;
                rightRef.current?.setZoom(zoom);
                leftRef.current?.setZoom(zoom);
                echo.current = false;
              }
            }}
          >
            {linked ? <Link2 aria-hidden="true" /> : <Link2Off aria-hidden="true" />}
          </button>
          <button
            type="button"
            aria-pressed={circleMode}
            aria-label="Encercler les produits à acheter"
            title="Encercler : un toucher met le produit dans ta liste"
            onClick={() => setCircleMode((v) => !v)}
          >
            <Lasso aria-hidden="true" />
          </button>
        </div>
      </div>
      {circleMode && (
        <p className="vt-reader-hint" role="status">
          Touche un produit pour l’encercler et le mettre dans ta liste.
        </p>
      )}
    </div>
  );
}
