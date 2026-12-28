"use client";

/**
 * Lecteur de circulaire du style Vitrine : les pages prennent tout l'écran, une seule barre d'outils flotte
 * en bas. Mêmes données et mêmes gestes que `FlyerViewer` (`useFlyerReader`), autre écran.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Columns2,
  GalleryHorizontal,
  GalleryVertical,
  LayoutGrid,
  Lasso,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShoppingBasket,
  SlidersHorizontal,
  Star,
  Undo2,
  X,
} from "lucide-react";
import { nextStripZoom } from "@/lib/flyer-strip";
import { formatPageList } from "@/lib/flyer-pages";
import type { FlyerItem, GroceryAisle } from "@/lib/types";
import { calmText, displayProductName, plainLabel, shortDay, weekSentence } from "@/lib/vitrine-format";
import { useFlyerReader, type FlyerViewerProps } from "../reader/useFlyerReader";
import { FlyerStrip, type StripLayout, type StripMarks } from "./FlyerStrip";
import { MerchantLogo, ProductCard, VtChip, VtSegment, VtSelect, VtSheet } from "./parts";
import { ReaderProduct } from "./ReaderProduct";
import { useWideScreen } from "./useWideScreen";
import "../../app/vitrine-reader.css";

/** Ordre des pastilles : celui d'une épicerie, pas l'ordre alphabétique. */
const AISLES: GroceryAisle[] = [
  "Fruits & légumes",
  "Viandes & poissons",
  "Produits laitiers & œufs",
  "Boulangerie",
  "Garde-manger",
  "Surgelés",
  "Boissons",
  "Pharmacie & maison",
];
type Chip = "all" | "deals8" | "halal" | "quebec" | GroceryAisle;

/** Disposition des pages choisie sur cet appareil : jamais synchronisée (un ordinateur n'est pas un téléphone). */
const LAYOUT_KEY = "circulaireqc_vitrine_reader_v1";
function savedLayout(): StripLayout | null {
  try {
    const v = window.localStorage.getItem(LAYOUT_KEY);
    return v === "row" || v === "stack" ? v : null;
  } catch {
    return null;
  }
}

const offers = (n: number) => `${n} ${n > 1 ? "offres" : "offre"}`;

export function VitrineReader(props: FlyerViewerProps) {
  const {
    flyer,
    postalCode,
    priceMatchStore = "Maxi",
    weightUnit = "100g",
    isFavoriteMerchant,
    isInList,
    isWatched,
    showExpiredOnFlyer = true,
    shoppingListNode,
    shoppingListCount = 0,
    onToggleFavoriteMerchant,
    onClose,
    onSelectItem,
    onAddToList,
    onAddComparableToList,
    onToggleWatch,
    onRemoveFromListByFlyerItemId,
    onOpenSplitView,
    onOpenShoppingList,
    returnLabel = null,
    onReturn,
    onDismissReturn,
    onPeekOffers,
  } = props;
  // Le panneau de côté reste fermé à l'ouverture : la circulaire d'abord, le détail au toucher.
  const reader = useFlyerReader({ ...props, defaultRightDockOpen: false });
  const {
    containerRef,
    canvasRef,
    inFlyerSearchInputRef,
    detail,
    pages,
    currentPageIdx,
    setCurrentPageIdx,
    goToPage,
    pageSections,
    emptyPages,
    viewMode,
    setViewMode,
    zoom,
    handleCameraChange,
    quickCircleMode,
    setQuickCircleMode,
    showHotspots,
    setShowHotspots,
    visualFilter,
    setVisualFilter,
    aisleFilter,
    setAisleFilter,
    itemScores,
    deal8Count,
    halalCount,
    inFlyerSearch,
    inFlyerMatches,
    safeMatchIdx,
    focusedMatchItem,
    matchedItemIds,
    handleInFlyerSearchChange,
    jumpToMatch,
    inspectedItem,
    setInspectedItem,
    rightDockOpen,
    setRightDockOpen,
    rightDockTab,
    setRightDockTab,
    mobileSheetTab,
    setMobileSheetTab,
    pagePopoverOpen,
    setPagePopoverOpen,
    mobileSearchOpen: searchOpen,
    setMobileSearchOpen: setSearchOpen,
    spotlightItemId,
    spotlightItem,
    pendingCenterItemId,
    clearPendingCenter,
    handleInspectFromCanvas,
    isFullscreen,
    toggleFullscreen,
  } = reader;

  const wide = useWideScreen();
  const [chosenLayout, setChosenLayout] = useState<StripLayout | null>(savedLayout);
  const layout: StripLayout = chosenLayout ?? (wide ? "row" : "stack");
  const [quebecOnly, setQuebecOnly] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const grid = viewMode === "grid";

  // La page derrière ne défile pas pendant la lecture.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  /* ---------- Filtres : une seule pastille à la fois, ou une recherche ---------- */

  const chip: Chip = quebecOnly
    ? "quebec"
    : visualFilter !== "all"
      ? visualFilter
      : aisleFilter === "Tous"
        ? "all"
        : aisleFilter;
  const searching = inFlyerSearch.trim().length >= 2;

  const search = (value: string) => {
    handleInFlyerSearchChange(value);
    if (value.trim() && chip !== "all") pick("all", false);
  };
  function pick(next: Chip, clearSearch = true) {
    setQuebecOnly(next === "quebec");
    setVisualFilter(next === "deals8" || next === "halal" ? next : "all");
    setAisleFilter(next === "all" || next === "deals8" || next === "halal" || next === "quebec" ? "Tous" : next);
    if (clearSearch && inFlyerSearch) handleInFlyerSearchChange("");
  }

  const tally = useMemo(() => {
    const aisles = new Map<GroceryAisle, number>();
    let quebec = 0;
    for (const it of detail?.items ?? []) {
      aisles.set(it.aisle, (aisles.get(it.aisle) ?? 0) + 1);
      if (it.dietaryTags?.includes("quebec")) quebec += 1;
    }
    return { aisles, quebec };
  }, [detail]);

  const lit = useMemo(() => {
    if (searching) return matchedItemIds;
    if (chip === "all" || !detail) return null;
    const keep = (it: FlyerItem) =>
      chip === "deals8"
        ? (itemScores.get(it.id) ?? 0) >= 8
        : chip === "halal" || chip === "quebec"
          ? Boolean(it.dietaryTags?.includes(chip))
          : it.aisle === chip;
    return new Set(detail.items.filter(keep).map((it) => it.id));
  }, [searching, matchedItemIds, chip, detail, itemScores]);

  /* ---------- Gestes ---------- */

  const toggleList = useCallback(
    (item: FlyerItem) => {
      if (isInList(item.id)) onRemoveFromListByFlyerItemId(item.id);
      else onAddToList(item);
    },
    [isInList, onRemoveFromListByFlyerItemId, onAddToList]
  );
  const reportZoom = useCallback((z: number) => handleCameraChange(z, { x: 0, y: 0 }), [handleCameraChange]);
  const chooseLayout = () => {
    const next: StripLayout = layout === "row" ? "stack" : "row";
    setChosenLayout(next);
    try {
      window.localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      // Navigation privée : la disposition vaut pour cette visite.
    }
  };

  const focusId = focusedMatchItem?.id ?? spotlightItemId;
  const marks = useMemo<StripMarks>(
    () => ({
      touchable: showHotspots,
      showExpired: showExpiredOnFlyer,
      circleMode: quickCircleMode,
      lit,
      showNotes: chip === "deals8" && !searching,
      selectedId: rightDockOpen || mobileSheetTab ? (inspectedItem?.id ?? null) : null,
      focusId,
      // Une recherche se voit déjà au contour ; un mot cacherait le prix.
      focusLabel: focusedMatchItem ? null : "C’est ici",
      scores: itemScores,
      isInList,
      onOpen: handleInspectFromCanvas,
      onToggleList: toggleList,
    }),
    [
      showHotspots, showExpiredOnFlyer, quickCircleMode, lit, chip, searching, rightDockOpen, mobileSheetTab,
      inspectedItem, focusId, focusedMatchItem, itemScores, isInList, handleInspectFromCanvas, toggleList,
    ]
  );
  const goToItem = focusedMatchItem ?? (pendingCenterItemId !== null ? spotlightItem : null);

  const sideTab: "list" | "inspector" | null = wide
    ? rightDockOpen
      ? inspectedItem || rightDockTab === "list"
        ? rightDockTab
        : null
      : null
    : mobileSheetTab === "inspector" && !inspectedItem
      ? null
      : mobileSheetTab;
  const closeSide = () => {
    setRightDockOpen(false);
    setMobileSheetTab(null);
    setInspectedItem(null);
  };
  const toggleListPanel = () => {
    if (!wide) {
      onOpenShoppingList?.();
      return;
    }
    if (sideTab === "list") {
      setRightDockOpen(false);
      return;
    }
    setRightDockTab("list");
    setRightDockOpen(true);
  };

  // Échap ferme ce qui est ouvert le plus haut ; la recherche passe avant (géré par le lecteur commun).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (pagePopoverOpen) setPagePopoverOpen(false);
    else if (sideTab && wide) closeSide();
    else if (searchOpen) setSearchOpen(false);
    else return;
    e.stopPropagation();
  };

  const dates = flyer.datesEstimated
    ? `Publiée ${shortDay(flyer.validFrom)}`
    : (weekSentence(flyer.validFrom, flyer.validTo, { short: true }) ?? "Dates à confirmer");
  const upcoming = flyer.status === "preview";
  const noPages = Boolean(detail) && !reader.hasVisualSupport;
  const gridItems = lit ? reader.filteredGridItems.filter((it) => lit.has(it.id)) : reader.filteredGridItems;

  const productPanel = inspectedItem && (
    <ReaderProduct
      key={inspectedItem.id}
      item={inspectedItem}
      postalCode={postalCode}
      priceMatchStore={priceMatchStore}
      weightUnit={weightUnit}
      isInList={isInList}
      isWatched={isWatched ?? (() => false)}
      onAddToList={onAddToList}
      onRemoveFromList={onRemoveFromListByFlyerItemId}
      onAddComparableToList={onAddComparableToList}
      onToggleWatch={onToggleWatch ?? (() => undefined)}
      onOpenFull={onSelectItem}
      onPeekOffers={onPeekOffers ? reader.peekFromInspector : undefined}
    />
  );
  const sideTitle = sideTab === "inspector" && inspectedItem ? displayProductName(inspectedItem) : "Ma liste";

  return (
    <div
      ref={containerRef}
      className="vt-reader"
      data-bare={isFullscreen || undefined}
      data-backdrop={reader.backdrop}
      data-testid="vitrine-reader"
      onKeyDown={onKeyDown}
    >
      <header className="vt-reader-head">
        <button type="button" className="vt-round" onClick={onClose} aria-label={returnLabel ? `Retour : ${calmText(returnLabel)}` : "Fermer la circulaire"}>
          <ArrowLeft aria-hidden="true" />
        </button>
        <h1>
          <MerchantLogo merchant={flyer.merchant} />
          <span>
            {dates}
            {upcoming && <em> à venir</em>}
          </span>
        </h1>
        <div className="vt-reader-tools">
          <button
            type="button"
            className="vt-round vt-plain vt-fav"
            aria-pressed={isFavoriteMerchant}
            aria-label={isFavoriteMerchant ? `Retirer ${flyer.merchant} de mes magasins` : `Ajouter ${flyer.merchant} à mes magasins`}
            onClick={() => onToggleFavoriteMerchant(flyer)}
          >
            <Star aria-hidden="true" />
          </button>
          {onOpenSplitView && !noPages && (
            <button
              type="button"
              className="vt-round vt-plain vt-reader-split"
              aria-label="Ouvrir une deuxième circulaire à côté"
              title="Deux circulaires côte à côte"
              onClick={() => onOpenSplitView(flyer)}
            >
              <Columns2 aria-hidden="true" />
            </button>
          )}
          <button type="button" className="vt-round vt-plain" aria-label="Options d’affichage" title="Options d’affichage" onClick={() => setOptionsOpen(true)}>
            <SlidersHorizontal aria-hidden="true" />
          </button>
          <button
            type="button"
            className="vt-btn vt-reader-list"
            aria-pressed={wide ? sideTab === "list" : undefined}
            aria-label={`Ma liste, ${shoppingListCount} ${shoppingListCount > 1 ? "produits" : "produit"} à acheter`}
            onClick={toggleListPanel}
          >
            <ShoppingBasket aria-hidden="true" />
            {shoppingListCount}
          </button>
        </div>
      </header>

      <div className="vt-reader-bar" data-search={searchOpen || searching ? "" : undefined}>
        <div className="vt-reader-chips" role="group" aria-label="Filtrer la circulaire">
          <VtChip pressed={chip === "all" && !searching} onClick={() => pick("all")}>
            Tout
          </VtChip>
          {deal8Count > 0 && (
            <VtChip pressed={chip === "deals8" && !searching} onClick={() => pick("deals8")} title="Offres notées 8 sur 10 et plus">
              Aubaines 8+ <span className="vt-count">{deal8Count}</span>
            </VtChip>
          )}
          {AISLES.filter((a) => (tally.aisles.get(a) ?? 0) > 0).map((a) => (
            <VtChip key={a} pressed={chip === a && !searching} onClick={() => pick(a)}>
              {a.replace(" & ", " et ")}
            </VtChip>
          ))}
          {halalCount > 0 && (
            <VtChip pressed={chip === "halal" && !searching} onClick={() => pick("halal")}>
              Halal <span className="vt-count">{halalCount}</span>
            </VtChip>
          )}
          {tally.quebec > 0 && (
            <VtChip pressed={chip === "quebec" && !searching} onClick={() => pick("quebec")}>
              Québec <span className="vt-count">{tally.quebec}</span>
            </VtChip>
          )}
        </div>
        <button
          type="button"
          className="vt-round vt-reader-find"
          aria-label="Chercher dans cette circulaire"
          onClick={() => {
            setSearchOpen(true);
            setTimeout(() => inFlyerSearchInputRef.current?.focus(), 20);
          }}
        >
          <Search aria-hidden="true" />
        </button>
        <div className="vt-reader-search" role="search">
          <span className="vt-field">
            <Search aria-hidden="true" />
            <input
              ref={inFlyerSearchInputRef}
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={inFlyerSearch}
              placeholder="Chercher ici"
              aria-label={`Chercher dans la circulaire ${flyer.merchant}`}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (inFlyerMatches.length) jumpToMatch(safeMatchIdx + (e.shiftKey ? -1 : 1));
              }}
            />
          </span>
          {searching && (
            <span className="vt-reader-hits" role="status">
              {inFlyerMatches.length ? `${safeMatchIdx + 1} sur ${inFlyerMatches.length}` : "Aucun résultat"}
            </span>
          )}
          {searching && inFlyerMatches.length > 1 && !grid && (
            <>
              <button type="button" className="vt-round vt-reader-prev" aria-label="Résultat précédent" onClick={() => jumpToMatch(safeMatchIdx - 1)}>
                <ChevronUp aria-hidden="true" />
              </button>
              <button type="button" className="vt-round" aria-label="Résultat suivant" onClick={() => jumpToMatch(safeMatchIdx + 1)}>
                <ChevronDown aria-hidden="true" />
              </button>
            </>
          )}
          {(searchOpen || inFlyerSearch) && (
            <button
              type="button"
              className="vt-round vt-reader-clear"
              data-empty={inFlyerSearch ? undefined : ""}
              aria-label={inFlyerSearch ? "Effacer la recherche" : "Fermer la recherche"}
              onClick={() => {
                search("");
                setSearchOpen(false);
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {returnLabel && onReturn && (
        <div className="vt-reader-back">
          <button type="button" className="vt-btn" onClick={onReturn}>
            <Undo2 aria-hidden="true" />
            <span>Revenir à « {calmText(returnLabel.split(" · ")[0])} »</span>
          </button>
          {onDismissReturn && (
            <button type="button" className="vt-round" aria-label="Rester dans cette circulaire" onClick={onDismissReturn}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div className="vt-reader-body">
        <div className="vt-reader-main" ref={reader.canvasWrapRef}>
          {reader.loading ? (
            <div className="vt-strip" data-layout={layout} role="status">
              <span className="sr-only">Ouverture de la circulaire {flyer.merchant}</span>
              {[0.45, 0.45, 0.5, 0.5, 0.45].map((ar, i) => (
                <div key={i} className="vt-page vt-ghost" style={{ "--ar": ar } as CSSProperties} />
              ))}
            </div>
          ) : reader.error || !detail ? (
            <div className="vt-reader-note">
              <h2>La circulaire ne s’ouvre pas</h2>
              <p>La connexion a été coupée ou le service est occupé.</p>
              <button type="button" className="vt-btn vt-primary" onClick={reader.retry}>
                <RotateCcw aria-hidden="true" />
                Réessayer
              </button>
            </div>
          ) : grid || noPages ? (
            <div className="vt-reader-grid">
              {noPages && <p className="vt-reader-only">{flyer.merchant} n’a pas de pages à feuilleter : voici ses offres.</p>}
              <div className="vt-reader-sort">
                <h2>{offers(gridItems.length)}</h2>
                <VtSelect
                  label="Trier les offres"
                  value={reader.sortBy}
                  onChange={reader.setSortBy}
                  options={[
                    { id: "page", label: "Dans l’ordre des pages" },
                    { id: "score", label: "Meilleures notes" },
                    { id: "price_asc", label: "Prix, du plus bas" },
                    { id: "unit", label: "Prix au poids, du plus bas" },
                    { id: "discount", label: "Plus gros rabais" },
                  ]}
                />
                {reader.expiredGridCount > 0 && (
                  <VtChip pressed={reader.showExpiredGrid} onClick={() => reader.setShowExpiredGrid((v) => !v)}>
                    Offres terminées <span className="vt-count">{reader.expiredGridCount}</span>
                  </VtChip>
                )}
              </div>
              {gridItems.length ? (
                <div className="vt-grid">
                  {gridItems.map((it) => (
                    <ProductCard
                      key={it.id}
                      item={{ ...it, quickScore10: itemScores.get(it.id) }}
                      weightUnit={weightUnit}
                      inList={isInList(it.id)}
                      onOpen={() => handleInspectFromCanvas(it)}
                      onToggleList={() => toggleList(it)}
                    />
                  ))}
                </div>
              ) : (
                <div className="vt-empty">
                  Rien ne correspond dans cette circulaire.
                  <button type="button" className="vt-btn" onClick={() => pick("all")}>
                    Voir toutes les offres
                  </button>
                </div>
              )}
            </div>
          ) : (
            <FlyerStrip
              ref={canvasRef}
              detail={detail}
              layout={layout}
              pageIdx={currentPageIdx}
              onPageChange={setCurrentPageIdx}
              onZoomChange={reportZoom}
              goToItem={goToItem}
              onArrived={clearPendingCenter}
              wheelZooms={reader.activeNavPrefs.inputMode === "mouse"}
              marks={marks}
              label={`Circulaire ${flyer.merchant}, ${pages.length} ${pages.length > 1 ? "pages" : "page"}`}
            />
          )}
        </div>

        {wide && sideTab && (
          <aside className="vt-reader-side" aria-label={sideTitle}>
            <div className="vt-sheet-head">
              <h2>{sideTitle}</h2>
              <button type="button" className="vt-round" aria-label="Fermer le panneau" onClick={closeSide}>
                <X aria-hidden="true" />
              </button>
            </div>
            {sideTab === "inspector" ? productPanel : shoppingListNode}
          </aside>
        )}
      </div>

      {detail && !noPages && (
        <div className="vt-reader-dock">
          {pagePopoverOpen && (
            <>
              <button type="button" className="vt-reader-shade" aria-label="Fermer le choix des pages" onClick={() => setPagePopoverOpen(false)} />
              <nav className="vt-reader-pages" aria-label="Aller à une page">
                {pageSections.map((sec, i) => (
                  <button key={sec.page.id} type="button" aria-current={i === currentPageIdx ? "page" : undefined} onClick={() => goToPage(i)}>
                    <b>{i + 1}</b>
                    <span>{plainLabel(sec.label).replace("& lég.", "et légumes")}</span>
                  </button>
                ))}
                {emptyPages.length > 0 && (
                  <p>
                    Aucun produit repéré {emptyPages.length > 1 ? "aux pages" : "à la page"} {formatPageList(emptyPages)} : regarde l’image, ses offres ne sont pas dans la recherche.
                  </p>
                )}
              </nav>
            </>
          )}
          <div className="vt-reader-bartools" role="toolbar" aria-label="Affichage des pages">
            {!grid && (
              <>
                <button type="button" aria-label="Réduire" disabled={zoom <= 0.5} onClick={() => canvasRef.current?.zoomBy(-0.25)}>
                  <Minus aria-hidden="true" />
                </button>
                <button type="button" className="vt-reader-zoom" aria-label={`Taille : ${Math.round(zoom * 100)} %. Remettre à 100 %`} onClick={() => canvasRef.current?.resetCamera()}>
                  {Math.round(zoom * 100)} %
                </button>
                <button type="button" aria-label="Agrandir" disabled={nextStripZoom(zoom, 1) <= zoom} onClick={() => canvasRef.current?.zoomBy(0.25)}>
                  <Plus aria-hidden="true" />
                </button>
                <i aria-hidden="true" />
                <button
                  type="button"
                  aria-label={layout === "row" ? "Mettre les pages l’une sous l’autre" : "Mettre les pages côte à côte"}
                  title={layout === "row" ? "Pages l’une sous l’autre" : "Pages côte à côte"}
                  onClick={chooseLayout}
                >
                  {layout === "row" ? <GalleryVertical aria-hidden="true" /> : <GalleryHorizontal aria-hidden="true" />}
                </button>
              </>
            )}
            <button type="button" aria-pressed={grid} aria-label="Voir les offres en grille" title="Offres en grille" onClick={() => setViewMode(grid ? "visual" : "grid")}>
              <LayoutGrid aria-hidden="true" />
            </button>
            {!grid && (
              <button
                type="button"
                aria-pressed={quickCircleMode}
                aria-label="Encercler les produits à acheter"
                title="Encercler : un toucher met le produit dans ta liste"
                onClick={() => {
                  setQuickCircleMode((v) => !v);
                  setShowHotspots(true);
                }}
              >
                <Lasso aria-hidden="true" />
              </button>
            )}
            <button type="button" aria-pressed={isFullscreen} aria-label={isFullscreen ? "Quitter le plein écran" : "Plein écran"} title="Plein écran" onClick={toggleFullscreen}>
              {isFullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </button>
          </div>
          {!grid && pages.length > 1 && (
            <button
              type="button"
              className="vt-reader-count"
              aria-expanded={pagePopoverOpen}
              aria-label={`Page ${currentPageIdx + 1} sur ${pages.length}. Choisir une page`}
              onClick={() => setPagePopoverOpen((v) => !v)}
            >
              {currentPageIdx + 1} / {pages.length}
            </button>
          )}
        </div>
      )}
      {quickCircleMode && !grid && (
        <p className="vt-reader-hint" role="status">
          Touche un produit pour l’encercler et le mettre dans ta liste.
        </p>
      )}

      {!wide && sideTab && (
        <VtSheet title={sideTitle} onClose={closeSide}>
          {sideTab === "inspector" ? productPanel : shoppingListNode}
        </VtSheet>
      )}

      {optionsOpen && (
        <VtSheet title="Options d’affichage" onClose={() => setOptionsOpen(false)}>
          <div className="vt-reader-options">
            <div>
              <b>Produits à toucher</b>
              <span>Désactivé, la circulaire est une simple image.</span>
              <VtSegment
                label="Produits à toucher"
                value={showHotspots ? "on" : "off"}
                options={[
                  { id: "on", label: "Oui" },
                  { id: "off", label: "Non" },
                ]}
                onChange={(v) => {
                  setShowHotspots(v === "on");
                  if (v === "off") setQuickCircleMode(false);
                }}
              />
            </div>
            <div>
              <b>Fond autour des pages</b>
              <VtSegment
                label="Fond autour des pages"
                value={reader.backdrop}
                options={[
                  { id: "matched", label: "Automatique" },
                  { id: "white", label: "Clair" },
                  { id: "black", label: "Noir" },
                ]}
                onChange={reader.setBackdrop}
              />
            </div>
            <div className="vt-reader-wheel">
              <b>Molette de la souris</b>
              <span>Avec Ctrl (ou deux doigts), elle agrandit toujours.</span>
              <VtSegment
                label="Molette de la souris"
                value={reader.activeNavPrefs.inputMode === "mouse" ? "zoom" : "scroll"}
                options={[
                  { id: "scroll", label: "Défiler" },
                  { id: "zoom", label: "Agrandir" },
                ]}
                onChange={(v) => reader.setInputMode(v === "zoom" ? "mouse" : "auto")}
              />
            </div>
            {onOpenSplitView && !noPages && (
              <button type="button" className="vt-btn" onClick={() => onOpenSplitView(flyer)}>
                <Columns2 aria-hidden="true" />
                Ouvrir une deuxième circulaire
              </button>
            )}
          </div>
        </VtSheet>
      )}
    </div>
  );
}
