"use client";

/**
 * Aubaines Vitrine : la meilleure aubaine en grand, tes favoris, les rayons, puis la grille avec ses
 * filtres. Mêmes données, filtres et compteurs que la vue classique (`usePromosModel`).
 */
import { useRef, useState } from "react";
import { ChevronRight, CircleHelp, Clock, MapPin, RefreshCw, Search } from "lucide-react";
import type { DefaultPromosSortId } from "@/lib/appearance";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { adaptWeightTextInSentence } from "@/lib/pricing";
import type { BannerPromoRank, PromoDealItem } from "@/lib/promos-engine";
import type { FlyerItem, FlyerSummary, OfferTimingFilter, WeightDisplayUnit } from "@/lib/types";
import { formatNote, formatPostalCode, plainLabel, validityLabel } from "@/lib/vitrine-format";
import { usePromosModel, type PromosModelOptions } from "../promos/usePromosModel";
import { AisleTiles, VITRINE_AISLES } from "./AisleTiles";
import {
  CardGhosts,
  describeOffer,
  MerchantLogo,
  Price,
  ProductCard,
  ProductPhoto,
  ProductRow,
  sceneStyle,
  VtChip,
  VtRail,
  VtSection,
  VtSegment,
  VtSelect,
  VtSheet,
} from "./parts";

export interface VitrineDealsProps extends PromosModelOptions {
  weightUnit: WeightDisplayUnit;
  onChangeWeightUnit: (unit: WeightDisplayUnit) => void;
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onToggleList: (item: FlyerItem) => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onNavigateToFavorites: () => void;
}

/** Magasins montrés en pastilles avant « N autres ». */
const FIRST_PILLS = 7;

const nf = (n: number) => n.toLocaleString("fr-CA");
const upperFirst = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const deals = (n: number) => `${nf(n)}\u00a0aubaine${n > 1 ? "s" : ""}`;

/** Barres : combien d'aubaines par magasin. Une barre ouvre les aubaines du magasin. */
function DuelBars({
  board,
  onSelect,
  detailed = false,
}: {
  board: BannerPromoRank[];
  onSelect: (merchant: string) => void;
  detailed?: boolean;
}) {
  const max = Math.max(1, ...board.map((b) => b.greatDealCount));
  return (
    <div className="vt-duel">
      {board.map((b) => (
        <button
          key={b.merchant}
          type="button"
          onClick={() => onSelect(b.merchant)}
          aria-label={`${b.merchant}, ${deals(b.greatDealCount)}, note moyenne ${formatNote(b.avgScore10)} sur 10`}
        >
          <MerchantLogo merchant={b.merchant} />
          <i style={{ width: `${(b.greatDealCount / max) * 100}%` }} aria-hidden="true" />
          <b>{b.greatDealCount}</b>
          {detailed && (
            <small>
              Note moyenne {formatNote(b.avgScore10)} sur 10, {nf(b.totalAnalyzed)} offres lues
            </small>
          )}
        </button>
      ))}
    </div>
  );
}

function Hero({
  item,
  weightUnit,
  inList,
  onOpen,
  onToggleList,
  onOpenInFlyer,
}: {
  item: PromoDealItem;
  weightUnit: WeightDisplayUnit;
  inList: boolean;
  onOpen: () => void;
  onToggleList: () => void;
  onOpenInFlyer: () => void;
}) {
  const offer = describeOffer(item, weightUnit);
  const validity = validityLabel(item);
  // Au milieu d'une phrase : « achat de 2 requis », mais « avec Scène+ » garde son nom propre.
  const facts = [offer.format, offer.unit, offer.condition?.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())]
    .filter(Boolean)
    .join(", ");
  const until = validity ? ` ${upperFirst(validity.text)}${validity.text.endsWith(".") ? "" : "."}` : "";
  return (
    <section className="vt-hero" style={sceneStyle(offer.name, item.aisle)} aria-label="La meilleure aubaine">
      <div className="vt-hero-text">
        <small>La meilleure note cette semaine, {`${formatNote(item.quickScore10)} sur\u00a010`}</small>
        <h2>{offer.name}</h2>
        <Price display={item.priceDisplay} price={item.price} originalPrice={item.originalPrice} />
        <p>
          <b>{item.merchant}</b>
          {facts ? `, ${facts}.` : "."}
          {until}
          <br />
          {adaptWeightTextInSentence(plainLabel(item.surpriseReason), weightUnit)}
        </p>
        <div className="vt-hero-buttons">
          <button type="button" className="vt-btn vt-primary" onClick={onToggleList}>
            {inList ? "Retirer de ma liste" : "Ajouter à ma liste"}
          </button>
          <button type="button" className="vt-btn" onClick={onOpenInFlyer}>
            <MapPin aria-hidden="true" />
            Voir dans la circulaire
          </button>
        </div>
      </div>
      <button type="button" className="vt-hero-photo" onClick={onOpen} aria-label={`Tout savoir sur ${offer.name}`}>
        <ProductPhoto item={item} eager />
      </button>
    </section>
  );
}

export function VitrineDeals({
  weightUnit,
  onChangeWeightUnit,
  isInList,
  onSelectItem,
  onToggleList,
  onOpenInFlyer,
  onOpenFlyer,
  onNavigateToFavorites,
  ...options
}: VitrineDealsProps) {
  const {
    aspect,
    setAspect,
    halalOnly,
    setHalalOnly,
    favoritesOnly,
    setFavoritesOnly,
    noTrapsOnly,
    setNoTrapsOnly,
    timingFilter,
    setTimingFilter,
    sortBy,
    setSortBy,
    searchQuery,
    setSearchQuery,
    selectedBanner,
    setSelectedBanner,
    showHowItWorks,
    setShowHowItWorks,
    data,
    view,
    loading,
    errorMsg,
    refresh,
    retry,
    isIncomplete,
    autoRetriesLeft,
    catalogPool,
    weekCatalogCount,
    timingCounts,
    bannerPillsWithCounts,
    bannerPillsTotal,
    duelBoard,
    unfilteredAllCount,
    favoriteHits,
    liveBannerSpotlights,
    activeItems,
    showPodium,
    showAllGreat,
    setShowAllGreat,
    visibleGridItems,
    hiddenGridCount,
    showMoreGridItems,
    gridSentinelRef,
    selectedBannerFlyer,
    resetFilters,
  } = usePromosModel(options);
  const gridTop = useRef<HTMLDivElement | null>(null);
  const [showAllStores, setShowAllStores] = useState(false);
  const [showAllPills, setShowAllPills] = useState(false);

  const searching = searchQuery.trim().length >= 2;
  /** Page d'accueil des aubaines : aucun rayon, magasin ni recherche en cours. */
  const overview = aspect === "surprises" && !selectedBanner && !searching;
  // La meilleure aubaine est montrée en grand : la grille commence à la deuxième.
  const hero = showPodium && !showAllGreat ? activeItems[0] : null;
  const cards = hero ? visibleGridItems.slice(1) : visibleGridItems;
  // Le magasin choisi reste toujours visible dans les pastilles.
  const allPills =
    showAllPills ||
    bannerPillsWithCounts.findIndex((b) => b.merchant.toLowerCase() === selectedBanner?.toLowerCase()) >= FIRST_PILLS;
  const aisle = VITRINE_AISLES.find((a) => a.id === aspect);

  const toGrid = () => requestAnimationFrame(() => gridTop.current?.scrollIntoView({ block: "start" }));
  const openStore = (merchant: string) => {
    setSelectedBanner(merchant);
    if (aspect === "duel") setAspect("surprises");
    toGrid();
  };

  const missing = data?.incompleteMerchants ?? [];
  const sortOptions: Array<{ id: DefaultPromosSortId; label: string }> = [
    { id: "score", label: "Meilleure note" },
    { id: "discount", label: "Plus gros rabais" },
    { id: "price", label: "Prix le plus bas" },
    { id: "unit", label: weightUnit === "lb" ? "Prix à la livre" : "Prix au 100 g" },
  ];
  const card = (item: PromoDealItem) => (
    <ProductCard
      key={`${item.merchant}-${item.id}`}
      item={item}
      weightUnit={weightUnit}
      inList={isInList(item.id)}
      onOpen={() => onSelectItem(item)}
      onToggleList={() => onToggleList(item)}
    />
  );

  const gridTitle = selectedBanner
    ? aspect === "surprises"
      ? `Chez ${selectedBanner}.`
      : `${aisle?.label} chez ${selectedBanner}.`
    : aspect === "surprises"
      ? searching
        ? "Ta recherche."
        : "La sélection."
      : `${aisle?.label}.`;
  const condensed = overview && !showAllGreat;
  const canExpand = overview && catalogPool.length > (view?.biggestSurprises?.length ?? 0);

  return (
    <div className="vt-page" data-testid="vitrine-deals">
      <header className="vt-title">
        <div>
          <h1>Les aubaines.</h1>
          <p>
            {data && view && weekCatalogCount > 0
              ? `${deals(weekCatalogCount)} parmi ${nf(view.stats.totalAnalyzed)}\u00a0offres, dans ${view.stats.bannersCount}\u00a0magasins près de ${formatPostalCode(options.postalCode)}.`
              : "Classées par note : le rabais, l’historique et le prix au 100 g."}
          </p>
        </div>
        <VtSegment<OfferTimingFilter>
          label="Semaine"
          value={timingFilter}
          onChange={setTimingFilter}
          options={[
            { id: "active", label: "Cette semaine", count: data ? timingCounts.active : undefined },
            { id: "upcoming", label: "À venir", count: data ? timingCounts.upcoming : undefined },
            { id: "all", label: "Les deux" },
          ]}
        />
      </header>

      {isIncomplete && (
        <div className="vt-note-box" role="status">
          <Clock aria-hidden="true" />
          <div>
            <b>
              {missing.length > 0
                ? `${missing.join(", ")} ${missing.length > 1 ? "n’ont" : "n’a"} pas encore répondu.`
                : "Une partie des circulaires n’a pas encore été lue."}
            </b>
            <span>
              Les chiffres peuvent encore changer.{autoRetriesLeft ? " On réessaie dans quelques secondes." : ""}
            </span>
          </div>
          <button type="button" className="vt-btn" onClick={retry}>
            Réessayer
          </button>
        </div>
      )}

      {errorMsg && !data && (
        <div className="vt-note-box" role="alert">
          <Clock aria-hidden="true" />
          <div>
            <b>On n’a pas réussi à charger les aubaines.</b>
            <span>Vérifie ta connexion, puis réessaie.</span>
          </div>
          <button type="button" className="vt-btn" onClick={refresh}>
            Réessayer
          </button>
        </div>
      )}

      {data && timingFilter === "active" && timingCounts.upcoming > 25 && timingCounts.active < timingCounts.upcoming && (
        <div className="vt-note-box" role="status">
          <Clock aria-hidden="true" />
          <div>
            <b>Les prochaines circulaires sont déjà sorties.</b>
            <span>{deals(timingCounts.upcoming)} à venir.</span>
          </div>
          <button type="button" className="vt-btn" onClick={() => setTimingFilter("all")}>
            Voir les deux semaines
          </button>
        </div>
      )}

      {hero && (
        <Hero
          item={hero}
          weightUnit={weightUnit}
          inList={isInList(hero.id)}
          onOpen={() => onSelectItem(hero)}
          onToggleList={() => onToggleList(hero)}
          onOpenInFlyer={() => onOpenInFlyer(offerPeekFromFlyerItem(hero))}
        />
      )}
      {loading && <div className="vt-hero vt-ghost" aria-hidden="true" />}

      {overview && favoriteHits.length > 0 && (
        <VtRail
          title="Tes favoris en rabais."
          sub={favoriteHits.length > 1 ? `${favoriteHits.length}\u00a0produits que tu surveilles.` : "Un produit que tu surveilles."}
          action={
            <button type="button" className="vt-link" onClick={onNavigateToFavorites}>
              Mes favoris
              <ChevronRight aria-hidden="true" />
            </button>
          }
        >
          {favoriteHits.map(({ deal }) => card(deal))}
        </VtRail>
      )}

      <VtSection title="Choisis un rayon.">
        <AisleTiles
          current={aspect}
          onSelect={(next) => {
            setAspect(next);
            if (next !== "surprises") toGrid();
          }}
        />
      </VtSection>

      <div ref={gridTop} className="vt-anchor" />
      {aspect === "duel" ? (
        <VtSection title="Duel des magasins." sub="Qui a le plus d’aubaines ?">
          {(selectedBanner || searching) && (
            <div className="vt-tools">
              <div className="vt-chips">
                {selectedBanner && (
                  <VtChip pressed onClick={() => setSelectedBanner(null)}>
                    {selectedBanner} seulement
                  </VtChip>
                )}
                {searching && (
                  <VtChip pressed onClick={() => setSearchQuery("")}>
                    « {searchQuery.trim()} »
                  </VtChip>
                )}
              </div>
            </div>
          )}
          {duelBoard.length > 0 ? (
            <DuelBars board={duelBoard} onSelect={openStore} detailed />
          ) : (
            !loading && <p className="vt-empty">Aucun magasin n’a d’aubaine avec ces choix.</p>
          )}
        </VtSection>
      ) : (
        <VtSection
          title={gridTitle}
          sub={
            data
              ? unfilteredAllCount === 0
                ? undefined
                : condensed && !favoritesOnly
                ? `${activeItems.length} des ${nf(timingCounts[timingFilter])} aubaines.`
                : `${deals(activeItems.length)}.`
              : undefined
          }
          action={
            <div className="vt-sec-side">
              {canExpand && (
                <button type="button" className="vt-link" onClick={() => setShowAllGreat((v) => !v)}>
                  {showAllGreat ? "Revenir à la sélection" : "Voir toutes les aubaines"}
                </button>
              )}
              <button type="button" className="vt-round" onClick={() => setShowHowItWorks(true)} aria-label="Comment c’est classé" title="Comment c’est classé">
                <CircleHelp aria-hidden="true" />
              </button>
              <button type="button" className="vt-round" onClick={refresh} aria-label="Vérifier s’il y a du nouveau" title="Vérifier s’il y a du nouveau">
                <RefreshCw aria-hidden="true" className={loading ? "animate-spin" : ""} />
              </button>
            </div>
          }
        >
          <div className="vt-tools">
            <div className="vt-tools-side">
              <label className="vt-field">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Chercher dans les aubaines"
                  placeholder="Poulet, bleuets, beurre…"
                />
              </label>
              <VtSelect label="Classer les aubaines" value={sortBy} options={sortOptions} onChange={setSortBy} />
              <VtSelect<WeightDisplayUnit>
                label="Comparer les prix au poids"
                value={weightUnit}
                options={[
                  { id: "100g", label: "Au 100 g" },
                  { id: "lb", label: "À la livre" },
                ]}
                onChange={onChangeWeightUnit}
              />
            </div>
            <div className="vt-chips" role="group" aria-label="Filtres">
              <VtChip
                pressed={favoritesOnly}
                onClick={() => setFavoritesOnly((v) => !v)}
                disabled={options.favoriteMerchants.length === 0}
                title={options.favoriteMerchants.length === 0 ? "Mets d’abord une étoile à un magasin" : undefined}
              >
                Mes magasins
              </VtChip>
              <VtChip
                pressed={noTrapsOnly}
                onClick={() => setNoTrapsOnly((v) => !v)}
                title="Sans carte membre, sans achat multiple et sans prix à vérifier"
              >
                Sans conditions
              </VtChip>
              <VtChip pressed={halalOnly} onClick={() => setHalalOnly((v) => !v)}>
                Halal
              </VtChip>
            </div>
          </div>
          {bannerPillsWithCounts.length > 0 && (
            <div className="vt-chips vt-chips-line" role="group" aria-label="Magasin">
              <VtChip pressed={selectedBanner === null} onClick={() => setSelectedBanner(null)}>
                Tous les magasins <span className="vt-count">{bannerPillsTotal}</span>
              </VtChip>
              {bannerPillsWithCounts.slice(0, allPills ? undefined : FIRST_PILLS).map((b) => {
                const pressed = selectedBanner?.toLowerCase() === b.merchant.toLowerCase();
                return (
                  <VtChip key={b.merchant} pressed={pressed} onClick={() => setSelectedBanner(pressed ? null : b.merchant)}>
                    {b.merchant} <span className="vt-count">{b.count}</span>
                  </VtChip>
                );
              })}
              {!allPills && bannerPillsWithCounts.length > FIRST_PILLS && (
                <VtChip pressed={false} onClick={() => setShowAllPills(true)}>
                  {bannerPillsWithCounts.length - FIRST_PILLS} autres
                </VtChip>
              )}
            </div>
          )}
          {selectedBanner && selectedBannerFlyer && (
            <div className="vt-note-box vt-store-box">
              <MerchantLogo merchant={selectedBanner} />
              <div>
                <span>{upperFirst(validityLabel(selectedBannerFlyer)?.text ?? "")}</span>
              </div>
              <button type="button" className="vt-btn" onClick={() => onOpenFlyer(selectedBannerFlyer)}>
                Ouvrir la circulaire
              </button>
            </div>
          )}

          {cards.length > 0 ? (
            <>
              <div className="vt-grid">{cards.map(card)}</div>
              {hiddenGridCount > 0 && (
                <div ref={gridSentinelRef} className="vt-more-row">
                  <button type="button" className="vt-btn" onClick={showMoreGridItems}>
                    Voir {hiddenGridCount} aubaines de plus
                  </button>
                </div>
              )}
            </>
          ) : loading ? (
            <div className="vt-grid">
              <CardGhosts count={8} />
            </div>
          ) : (
            data &&
            activeItems.length === 0 &&
            (unfilteredAllCount === 0 ? (
              <div className="vt-empty">
                <p>Aucune aubaine trouvée près de {formatPostalCode(options.postalCode)} pour l’instant. La plupart des circulaires changent le jeudi.</p>
                <button type="button" className="vt-btn" onClick={refresh}>
                  Vérifier de nouveau
                </button>
              </div>
            ) : (
              <div className="vt-empty">
                <p>
                  Aucune aubaine avec ces choix.
                  {timingFilter === "active" && timingCounts.upcoming > 0 && ` Il y en a ${timingCounts.upcoming} à venir.`}
                  {timingFilter === "upcoming" && timingCounts.active > 0 && ` Il y en a ${timingCounts.active} cette semaine.`}
                </p>
                <button type="button" className="vt-btn" onClick={resetFilters}>
                  {favoritesOnly ? "Voir toutes les aubaines" : `Voir les ${nf(unfilteredAllCount)} aubaines`}
                </button>
              </div>
            ))
          )}
        </VtSection>
      )}

      {condensed && liveBannerSpotlights.length > 0 && (
        <VtSection title="En première page." sub="Ce que chaque épicerie met de l’avant.">
          <div className="vt-stores">
            {liveBannerSpotlights.slice(0, showAllStores ? undefined : 6).map((spot) => (
              <div key={spot.merchant}>
                <div className="vt-store-head">
                  <h3>
                    <MerchantLogo merchant={spot.merchant} />
                  </h3>
                  <button
                    type="button"
                    className="vt-link"
                    onClick={() => openStore(spot.merchant)}
                    aria-label={`Voir les ${spot.totalCount} aubaines de ${spot.merchant}`}
                  >
                    {spot.totalCount} aubaines
                    <ChevronRight aria-hidden="true" />
                  </button>
                </div>
                {spot.topDeals.map((d) => (
                  <ProductRow
                    key={d.id}
                    item={d}
                    weightUnit={weightUnit}
                    hideMerchant
                    inList={isInList(d.id)}
                    onOpen={() => onSelectItem(d)}
                    onToggleList={() => onToggleList(d)}
                  />
                ))}
              </div>
            ))}
          </div>
          {!showAllStores && liveBannerSpotlights.length > 6 && (
            <div className="vt-more-row">
              <button type="button" className="vt-btn" onClick={() => setShowAllStores(true)}>
                Voir les autres épiceries
              </button>
            </div>
          )}
        </VtSection>
      )}

      {condensed && duelBoard.length > 1 && (
        <VtSection
          title="Qui a le plus d’aubaines ?"
          action={
            duelBoard.length > 8 && (
              <button
                type="button"
                className="vt-link"
                onClick={() => {
                  setAspect("duel");
                  toGrid();
                }}
              >
                Tous les magasins
                <ChevronRight aria-hidden="true" />
              </button>
            )
          }
        >
          <DuelBars board={duelBoard.slice(0, 8)} onSelect={openStore} />
        </VtSection>
      )}

      {showHowItWorks && (
        <VtSheet title="Comment c’est classé" onClose={() => setShowHowItWorks(false)}>
          <div className="vt-explain">
            <p>
              <b>On lit les circulaires au complet.</b>
              {data && view
                ? `Cette semaine : ${nf(view.stats.totalAnalyzed)} offres dans ${view.stats.bannersCount} magasins, y compris les prix de première page sans prix barré.`
                : "Y compris les prix de première page sans prix barré."}
            </p>
            <p>
              <b>Chaque aubaine a une note sur 10.</b>
              Elle compare le vrai prix, {weightUnit === "lb" ? "à la livre" : "au 100 g"} ou à l’unité, avec les
              prix habituels au Québec et avec l’historique.
            </p>
            <p>
              <b>« Au plus bas » veut dire dans nos relevés.</b>
              Plus on suit un produit longtemps, plus la mention est solide.
            </p>
            <p>
              <b>« Sans conditions » enlève les mauvaises surprises.</b>
              Les prix membres, les achats multiples et les prix à vérifier disparaissent.
            </p>
            {data?.generatedAt && !Number.isNaN(Date.parse(data.generatedAt)) && (
              <p>
                Calculé à{" "}
                {new Date(data.generatedAt).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(/\s*h\s*/, ":")}.
              </p>
            )}
          </div>
        </VtSheet>
      )}
    </div>
  );
}
