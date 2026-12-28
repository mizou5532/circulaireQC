"use client";

/**
 * Accueil Vitrine (onglet Circulaires) : on feuillette d'abord les couvertures, puis les meilleurs
 * prix, les rayons, les records et tous les magasins. Mêmes données et mêmes calculs que la grille
 * classique (`useFlyerBanners`, `useWeeklyStrips`).
 */
import { useMemo, useState } from "react";
import { ChevronRight, Clock, Columns2, RefreshCw, Search, Star } from "lucide-react";
import type { FlyerGridStyleId } from "@/lib/appearance";
import { mainWeekRange, sortBannerGroups, type FlyerCategory, type FlyerGroupSort, type MerchantGroup } from "@/lib/flyer-groups";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { hasExactBannerLogo, resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import type { FavoriteMerchant, FlyerItem, FlyerSummary, OfferTimingFilter, WeightDisplayUnit } from "@/lib/types";
import { formatPostalCode, plainLabel, validityLabel, weekSentence } from "@/lib/vitrine-format";
import { useFlyerBanners } from "../flyers/useFlyerBanners";
import { useTopDeals, useWeeklyRecords, type DealsDbStats } from "../flyers/useWeeklyStrips";
import type { PromosAspectTab } from "../promos/usePromosModel";
import { AisleTiles } from "./AisleTiles";
import { CardGhosts, MerchantLogo, ProductCard, VtChip, VtRail, VtSection, VtSegment, VtSelect, VtSheet, useNearScreen } from "./parts";

export interface VitrineHomeProps {
  flyers: FlyerSummary[];
  loading: boolean;
  postalCode: string;
  favoriteMerchants: FavoriteMerchant[];
  halalPreference: boolean;
  weightUnit: WeightDisplayUnit;
  gridStyle: FlyerGridStyleId;
  showTopDeals: boolean;
  showRecords: boolean;
  isInList: (flyerItemId: number) => boolean;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onRefresh: () => void;
  onSelectAisle: (aspect: PromosAspectTab) => void;
  onOpenSplitView: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onToggleList: (item: FlyerItem) => void;
  onStatsUpdated: (stats: DealsDbStats) => void;
}

const CATEGORIES: Array<{ id: FlyerCategory; label: string }> = [
  { id: "epicerie", label: "Épiceries" },
  { id: "favoris", label: "Mes favoris" },
  { id: "halal_special", label: "Marchés et halal" },
  { id: "pharmacie", label: "Pharmacies" },
  { id: "tous", label: "Tous" },
];

const SORTS: Array<{ id: FlyerGroupSort; label: string }> = [
  { id: "pertinence", label: "Mes favoris d’abord" },
  { id: "az", label: "De A à Z" },
  { id: "nouveaux", label: "Nouveautés d’abord" },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n}\u00a0${n > 1 ? many : one}`;

/** Magasins montrés avant « Voir les autres » : la page reste courte. */
const FIRST_STORES = { cards: 12, compact: 24, list: 16 } as const;

/** « 3 cahiers, finit mer. 30 déc. » */
function groupLine(group: MerchantGroup): string {
  const f = group.primary.flyer;
  const validity = f.datesEstimated ? "dates estimées" : validityLabel(f)?.text;
  return [
    // Le nom n'est répété que si le logo ne suffit pas (« Familiprix Santé » a le logo Familiprix).
    resolveHighResBannerLogo(group.merchant, null) && !hasExactBannerLogo(group.merchant) ? group.merchant : null,
    group.scheduledFlyers.length > 1 ? `${group.scheduledFlyers.length} cahiers` : null,
    validity,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());
}

function StarButton({ group, favorite, onToggle }: { group: MerchantGroup; favorite: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="vt-star"
      aria-pressed={favorite}
      aria-label={favorite ? `Retirer ${group.merchant} de mes magasins favoris` : `Mettre ${group.merchant} dans mes magasins favoris`}
      onClick={onToggle}
    >
      <Star aria-hidden="true" />
    </button>
  );
}

function CoverImage({ flyer, eager }: { flyer: FlyerSummary; eager: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!flyer.thumbnailUrl || failed) {
    return (
      <span className="vt-cover-blank">
        <MerchantLogo merchant={flyer.merchant} />
        <span>{formatQuebecFlyerTitle(flyer.name)}</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={flyer.thumbnailUrl}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

interface GroupCardProps {
  group: MerchantGroup;
  favorite: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  eager?: boolean;
}

function CoverCard({ group, favorite, onOpen, onToggleFavorite, eager = false }: GroupCardProps) {
  const line = groupLine(group);
  return (
    <article className="vt-cover">
      <button type="button" className="vt-cover-image" onClick={onOpen} aria-label={`Ouvrir la circulaire ${group.merchant}. ${line}`}>
        <CoverImage flyer={group.primary.flyer} eager={eager} />
        {group.upcomingCount > 0 && !group.primary.schedule.isUpcoming && <span className="vt-cover-next">La prochaine est sortie</span>}
      </button>
      <div className="vt-cover-line">
        <MerchantLogo merchant={group.merchant} />
        <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
      </div>
      <p>{line}</p>
    </article>
  );
}

function LogoTile({ group, favorite, onOpen, onToggleFavorite }: GroupCardProps) {
  return (
    <article className="vt-tile">
      <button type="button" onClick={onOpen} aria-label={`Ouvrir la circulaire ${group.merchant}`}>
        <MerchantLogo merchant={group.merchant} />
        <small>{groupLine(group)}</small>
      </button>
      <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
    </article>
  );
}

function StoreRow({ group, favorite, onOpen, onToggleFavorite }: GroupCardProps) {
  return (
    <article className="vt-row">
      <button type="button" className="vt-row-open" onClick={onOpen}>
        <span className="vt-row-logo">
          <MerchantLogo merchant={group.merchant} />
        </span>
        <span className="vt-row-text">
          <b>{group.merchant}</b>
          <small>
            {[
              group.primary.schedule.kind === "regular_weekly"
                ? null
                : plainLabel(group.primary.schedule.kindLabel).replace(/\s*\(\d+ j\)$/, ""),
              group.scheduledFlyers.length > 1 ? `${group.scheduledFlyers.length} cahiers` : null,
              validityLabel(group.primary.flyer)?.text,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/^./, (c) => c.toUpperCase())}
          </small>
        </span>
        <ChevronRight className="vt-row-go" aria-hidden="true" />
      </button>
      <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
    </article>
  );
}

const STORE_CARD = { cards: CoverCard, compact: LogoTile, list: StoreRow } as const;
const STORE_GRID = { cards: "vt-covers", compact: "vt-tiles", list: "vt-rows" } as const;

export function VitrineHome({
  flyers,
  loading,
  postalCode,
  favoriteMerchants,
  halalPreference,
  weightUnit,
  gridStyle,
  showTopDeals,
  showRecords,
  isInList,
  onOpenFlyer,
  onToggleFavoriteMerchant,
  onRefresh,
  onSelectAisle,
  onOpenSplitView,
  onSelectItem,
  onToggleList,
  onStatsUpdated,
}: VitrineHomeProps) {
  const banners = useFlyerBanners({
    flyers,
    favoriteMerchants,
    initialCategory: "epicerie",
    initialTiming: "active",
    onOpenFlyer,
  });
  const { category, timingFilter, displayedGroups, merchantGroups, bannerProfiles, favKeys, isFavorite, pickingGroup, pickerSections } = banners;

  const upcomingCount = useMemo(
    () => banners.allScheduled.filter((sf) => sf.schedule.isUpcoming).length,
    [banners.allScheduled]
  );
  const week = useMemo(
    () => mainWeekRange(banners.allScheduled, timingFilter === "upcoming" ? "upcoming" : "active"),
    [banners.allScheduled, timingFilter]
  );
  // Rangée à feuilleter : épiceries et magasins favoris, sans dépendre de la catégorie choisie plus bas.
  const featured = useMemo(
    () =>
      sortBannerGroups(
        merchantGroups.filter(
          (g) => bannerProfiles.get(merchantCanonicalKey(g.merchant))?.isMajor || isFavorite(g.merchant)
        ),
        "pertinence",
        favKeys
      ),
    [merchantGroups, bannerProfiles, isFavorite, favKeys]
  );

  const [dealsRef, dealsNear] = useNearScreen();
  const [recordsRef, recordsNear] = useNearScreen();
  const [showAllStores, setShowAllStores] = useState(false);
  const [recordsMine, setRecordsMine] = useState(false);
  const [halalOnly, setHalalOnly] = useState(halalPreference);
  const topDeals = useTopDeals({
    postalCode,
    aisle: "Tous",
    halalOnly,
    enabled: showTopDeals && dealsNear,
    onStatsUpdated,
  });
  const weekly = useWeeklyRecords({
    postalCode,
    halalOnly,
    merchantsParam:
      recordsMine && favoriteMerchants.length > 0
        ? favoriteMerchants.map((m) => m.merchantName).sort().join(",")
        : "",
    enabled: showRecords && recordsNear,
  });
  const lows = weekly.records?.historicalLows ?? [];
  const rare = weekly.records?.rareDiscounts ?? [];

  const firstLoad = loading && flyers.length === 0;
  const nothing = !loading && flyers.length === 0;
  const StoreCard = STORE_CARD[gridStyle];
  const shownGroups =
    showAllStores || banners.filterText.trim() ? displayedGroups : displayedGroups.slice(0, FIRST_STORES[gridStyle]);
  const hiddenStores = displayedGroups.length - shownGroups.length;

  const sentence = weekSentence(week?.from, week?.to);
  const cardFor = (item: FlyerItem & { quickScore10?: number }, low = false) => (
    <ProductCard
      key={`${item.merchant}-${item.id}`}
      item={low ? { ...item, isHistoricalLow: true } : item}
      weightUnit={weightUnit}
      inList={isInList(item.id)}
      onOpen={() => onSelectItem(item)}
      onToggleList={() => onToggleList(item)}
    />
  );
  const groupProps = (group: MerchantGroup) => ({
    group,
    favorite: isFavorite(group.merchant),
    onOpen: () => banners.openGroup(group),
    onToggleFavorite: () => onToggleFavoriteMerchant(group.primary.flyer),
  });

  return (
    <div className="vt-page" data-testid="vitrine-home">
      <header className="vt-title">
        <div>
          <h1 className="vt-long">
            {timingFilter === "upcoming" ? "Les circulaires de la semaine prochaine." : "Les circulaires de la semaine."}
          </h1>
          <p>
            {firstLoad
              ? "On va chercher les circulaires de ton secteur…"
              : nothing
                ? "Rien à feuilleter pour l’instant."
                : `${sentence ? `${sentence}. ` : ""}${plural(banners.totalBannerCount, "magasin")} près de ${formatPostalCode(postalCode)}.`}
          </p>
        </div>
        <VtSegment<OfferTimingFilter>
          label="Semaine"
          value={timingFilter}
          onChange={banners.setTimingFilter}
          options={[
            { id: "active", label: "Cette semaine" },
            { id: "upcoming", label: "La prochaine", count: upcomingCount || undefined },
            { id: "all", label: "Les deux" },
          ]}
        />
      </header>

      {nothing && (
        <div className="vt-note-box" role="status">
          <Clock aria-hidden="true" />
          <div>
            <b>Aucune circulaire reçue pour {formatPostalCode(postalCode)}.</b>
            <span>Vérifie ta connexion et ton code postal, puis réessaie.</span>
          </div>
          <button type="button" className="vt-btn" onClick={onRefresh}>
            Réessayer
          </button>
        </div>
      )}

      {timingFilter === "upcoming" && !firstLoad && !nothing && upcomingCount === 0 && (
        <div className="vt-note-box" role="status">
          <Clock aria-hidden="true" />
          <div>
            <b>Les prochaines circulaires ne sont pas encore sorties.</b>
            <span>Elles paraissent d’habitude du mardi au mercredi.</span>
          </div>
          <button type="button" className="vt-btn" onClick={() => banners.setTimingFilter("active")}>
            Voir cette semaine
          </button>
        </div>
      )}

      {(firstLoad || featured.length > 0) && (
        <VtRail title="Feuillette." sub="Touche une circulaire pour l’ouvrir en grand." className="vt-rail-covers">
          {firstLoad ? <CardGhosts count={6} kind="cover" /> : featured.slice(0, 16).map((g, i) => <CoverCard key={g.key} {...groupProps(g)} eager={i < 5} />)}
        </VtRail>
      )}

      {showTopDeals && (
        <div ref={dealsRef}>
          {(topDeals.loading || topDeals.deals.length > 0) && (
            <VtRail
              title="Les meilleurs prix."
              sub="Notés sur 10 selon leur historique."
              action={
                <button type="button" className="vt-link" onClick={() => onSelectAisle("surprises")}>
                  Tout voir
                  <ChevronRight aria-hidden="true" />
                </button>
              }
            >
              {topDeals.loading ? <CardGhosts count={6} /> : topDeals.deals.slice(0, 16).map((d) => cardFor(d))}
            </VtRail>
          )}
        </div>
      )}

      <VtSection title="Par rayon.">
        <AisleTiles onSelect={onSelectAisle} />
      </VtSection>

      {showRecords && (
        <div ref={recordsRef}>
          <VtRail
            title="Au plus bas."
            sub={recordsMine ? "Dans tes magasins favoris." : "Jamais vus moins chers dans nos relevés."}
            action={
              <>
                <VtChip
                  pressed={recordsMine}
                  onClick={() => setRecordsMine((v) => !v)}
                  disabled={favoriteMerchants.length === 0}
                  title={favoriteMerchants.length === 0 ? "Mets d’abord une étoile à un magasin" : undefined}
                >
                  Mes magasins
                </VtChip>
                <VtChip pressed={halalOnly} onClick={() => setHalalOnly((v) => !v)}>
                  Halal
                </VtChip>
              </>
            }
          >
            {weekly.loading ? (
              <CardGhosts count={6} />
            ) : lows.length + rare.length === 0 ? (
              <p className="vt-empty">Aucun record avec ces choix cette semaine.</p>
            ) : (
              [...lows.map((d) => cardFor(d, true)), ...rare.filter((r) => !lows.some((l) => l.id === r.id)).map((d) => cardFor(d))]
            )}
          </VtRail>
        </div>
      )}

      <VtSection title="Tous les magasins.">
        <div className="vt-tools">
          <div className="vt-chips" role="group" aria-label="Genre de magasin">
            {CATEGORIES.map((c) => (
              <VtChip key={c.id} pressed={category === c.id} onClick={() => banners.setCategory(c.id)}>
                {c.label}
                {c.id === "tous" && banners.totalBannerCount > 0 && <span className="vt-count">{banners.totalBannerCount}</span>}
                {c.id === "favoris" && favoriteMerchants.length > 0 && <span className="vt-count">{favoriteMerchants.length}</span>}
              </VtChip>
            ))}
          </div>
          <div className="vt-tools-side">
            <label className="vt-field">
              <Search aria-hidden="true" />
              <input
                type="search"
                value={banners.filterText}
                onChange={(e) => banners.setFilterText(e.target.value)}
                aria-label="Chercher un magasin"
                placeholder="Chercher un magasin"
              />
            </label>
            <VtSelect label="Classer les magasins" value={banners.groupSort} options={SORTS} onChange={banners.setGroupSort} />
            {flyers.length >= 2 && (
              <button type="button" className="vt-btn vt-desktop" onClick={onOpenSplitView}>
                <Columns2 aria-hidden="true" />
                Comparer 2 circulaires
              </button>
            )}
            <button type="button" className="vt-round" onClick={onRefresh} disabled={loading} aria-label="Vérifier s’il y a de nouvelles circulaires" title="Vérifier s’il y a de nouvelles circulaires">
              <RefreshCw aria-hidden="true" className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
        {firstLoad ? (
          <div className={STORE_GRID.cards}>
            <CardGhosts count={8} kind="cover" />
          </div>
        ) : displayedGroups.length > 0 ? (
          <>
            <div className={STORE_GRID[gridStyle]}>
              {shownGroups.map((g) => (
                <StoreCard key={g.key} {...groupProps(g)} />
              ))}
            </div>
            {hiddenStores > 0 && (
              <div className="vt-more-row">
                <button type="button" className="vt-btn" onClick={() => setShowAllStores(true)}>
                  {hiddenStores > 1 ? `Voir les ${hiddenStores} autres magasins` : "Voir l’autre magasin"}
                </button>
              </div>
            )}
          </>
        ) : (
          !nothing && (
            <div className="vt-empty">
              <p>
                {category === "favoris" && !banners.filterText
                  ? "Touche l’étoile d’un magasin pour le retrouver ici."
                  : timingFilter === "upcoming"
                    ? "Aucune circulaire de la semaine prochaine dans cette vue."
                    : "Aucun magasin avec ces choix."}
              </p>
              <button
                type="button"
                className="vt-btn"
                onClick={() => {
                  banners.setTimingFilter("all");
                  banners.setCategory("tous");
                  banners.setFilterText("");
                }}
              >
                Voir tous les magasins
              </button>
            </div>
          )
        )}
      </VtSection>

      {pickingGroup && pickerSections && (
        <VtSheet
          title={
            <>
              <MerchantLogo merchant={pickingGroup.merchant} />
              {resolveHighResBannerLogo(pickingGroup.merchant, null) && !hasExactBannerLogo(pickingGroup.merchant) && (
                <span>{pickingGroup.merchant}</span>
              )}
            </>
          }
          onClose={() => banners.setPickingGroup(null)}
        >
          {(
            [
              ["Cette semaine", pickerSections.activeMain],
              ["La semaine prochaine", pickerSections.upcoming],
              ["Cahiers spéciaux", pickerSections.specials],
            ] as const
          )
            .filter(([, items]) => items.length > 0)
            .map(([heading, items]) => (
              <div key={heading} className="vt-pick">
                <h3>{heading}</h3>
                {items.map(({ flyer: f, schedule }) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      banners.setPickingGroup(null);
                      onOpenFlyer(f);
                    }}
                  >
                    <span className="vt-pick-image">
                      <CoverImage flyer={f} eager />
                    </span>
                    <span className="vt-row-text">
                      <b>{formatQuebecFlyerTitle(f.name)}</b>
                      <small>
                        {weekSentence(f.validFrom, f.validTo)}
                        {f.datesEstimated ? " (dates estimées)" : `, ${plural(schedule.durationDays, "jour")}`}
                      </small>
                      <small>Circulaire nº {f.id}</small>
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                ))}
              </div>
            ))}
        </VtSheet>
      )}
    </div>
  );
}
