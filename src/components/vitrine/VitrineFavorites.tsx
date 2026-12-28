"use client";

/**
 * Favoris, style Vitrine : une carte par produit suivi (meilleur prix, courbe, prix cible), puis les
 * magasins favoris. Mêmes calculs que la page classique (`useFavoriteWatch`).
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ListPlus, Minus, Plus, Star } from "lucide-react";
import { parseAlertInput } from "@/lib/alert-matching";
import { dedupeFavoriteMerchants } from "@/lib/dedupe";
import { stepTarget, watchStatus, type EvaluatedWatchRow } from "@/lib/favorite-watch";
import { findFavoriteProduct } from "@/lib/item-actions";
import { formatCAD } from "@/lib/pricing";
import { projectHistoryForDisplay } from "@/lib/price-history";
import { suggestFavoriteCategory } from "@/lib/product-anatomy";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import type { FavoriteProduct, FlyerItem, OfferTimingFilter, WeightDisplayUnit } from "@/lib/types";
import { useResettableState } from "@/lib/use-resettable-state";
import { sparkPath } from "@/lib/vitrine-chart";
import { displayProductName, shortDay } from "@/lib/vitrine-format";
import type { FavoritesViewProps } from "../FavoritesView";
import { PANTRY_CATEGORIES, QUICK_STARTERS } from "../favorites/starters";
import { useFavoriteWatch, useOfferAnalytics } from "../favorites/useFavoriteWatch";
import { useReferenceImage } from "../favorites/useReferenceImage";
import { useFlyerBanners } from "../flyers/useFlyerBanners";
import { AddButton, describeOffer, MerchantLogo, Price, sceneStyle, useNearScreen, VtChip, VtSection, VtSegment } from "./parts";
import { FlyerPicker, LogoTile, plural } from "./stores";
import { StoreGroupsManager } from "./VitrineGroups";
import { VitrineWatch } from "./VitrineWatch";
import "../../app/vitrine-favorites.css";

const TIMINGS: Array<{ id: OfferTimingFilter; label: string }> = [
  { id: "active", label: "Cette semaine" },
  { id: "upcoming", label: "La prochaine" },
  { id: "all", label: "Les deux" },
];
/** Magasins proposés d'un coup sous « Ajouter un magasin ». */
const FIRST_BANNERS = 10;

export function VitrineFavorites(props: FavoritesViewProps) {
  const {
    postalCode,
    defaultTimingFilter = "active",
    defaultOfferSort = "unit",
    weightUnit = "100g",
    favoriteProducts,
    focusFavoriteId = null,
    isInList,
    onAddFavoriteProduct,
    onUpdateFavoriteProduct,
    onRemoveFavoriteProduct,
    onAddStarterProducts,
    onAddToList,
    onToggleList,
    onAddAllToList,
  } = props;
  const [timing, setTiming] = useResettableState<OfferTimingFilter>(defaultTimingFilter);
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(focusFavoriteId);
  // L'onglet reste en mémoire : revenir d'une circulaire rouvre le produit d'où l'on est parti.
  const [prevFocus, setPrevFocus] = useState(focusFavoriteId);
  if (focusFavoriteId !== prevFocus) {
    setPrevFocus(focusFavoriteId);
    if (focusFavoriteId) setOpenId(focusFavoriteId);
  }
  /** Le produit qu'on vient d'ajouter reste en premier : on voit tout de suite qu'il est là. */
  const [justAdded, setJustAdded] = useState(false);

  const watch = useFavoriteWatch({ postalCode, favoriteProducts, timingFilter: timing, defaultOfferSort, weightUnit });
  const { rows, buyCount, targetCount, lowCount, checking, failedIds } = watch;

  // Changer une cible ne déplace pas la carte sous le doigt : l'ordre bouge seulement avec les offres.
  const orderKey = `${timing}|${checking}|${favoriteProducts.map((f) => f.id).join()}`;
  const urgent = () => {
    const ids = rows.map((r) => r.fav.id);
    const newest = favoriteProducts[0]?.id;
    return justAdded && newest ? [newest, ...ids.filter((id) => id !== newest)] : ids;
  };
  const [order, setOrder] = useState(() => ({ key: orderKey, ids: urgent() }));
  if (order.key !== orderKey) setOrder({ key: orderKey, ids: urgent() });
  const rank = new Map(order.ids.map((id, i) => [id, i]));
  const ordered = [...rows].sort((a, b) => (rank.get(a.fav.id) ?? 0) - (rank.get(b.fav.id) ?? 0));

  const categories = favoriteProducts.length >= 6 ? PANTRY_CATEGORIES.filter((c) => rows.some((r) => r.category === c.id)) : [];
  const filters = [
    { id: "buy", label: "À acheter", count: buyCount, keep: (r: EvaluatedWatchRow) => r.signal === "buy" },
    ...(targetCount !== buyCount
      ? [{ id: "target", label: "Cible atteinte", count: targetCount, keep: (r: EvaluatedWatchRow) => r.hitTarget }]
      : []),
    { id: "low", label: "Bientôt vide", count: lowCount, keep: (r: EvaluatedWatchRow) => r.fav.pantryStatus === "low" },
    ...(categories.length > 1
      ? categories.map((c) => ({
          id: c.id as string,
          label: c.id as string,
          count: rows.filter((r) => r.category === c.id).length,
          keep: (r: EvaluatedWatchRow) => r.category === c.id,
        }))
      : []),
  ].filter((f) => f.count > 0 && f.count < rows.length);
  const active = filters.find((f) => f.id === filter) ?? null;
  const shown = active ? ordered.filter(active.keep) : ordered;

  const toBuy = rows.flatMap((r) => (r.signal === "buy" && r.best && !isInList?.(r.best.item.id) ? [r.best.item] : []));
  const opened = openId ? (rows.find((r) => r.fav.id === openId) ?? null) : null;
  const toggleList = (item: FlyerItem, options?: { isPriceMatch?: boolean }) => (onToggleList ?? onAddToList)(item, options);

  const summary = checking
    ? "On cherche leurs prix dans toutes les circulaires…"
    : buyCount > 0
      ? `${plural(buyCount, "est à acheter", "sont à acheter")} ${timing === "active" ? "cette semaine" : timing === "upcoming" ? "la semaine prochaine" : "bientôt"}.`
      : timing === "active"
        ? "Aucun n’est à son meilleur prix cette semaine."
        : "Aucun n’est annoncé à son meilleur prix.";

  return (
    <div className="vt-page" data-testid="vitrine-favorites">
      <header className="vt-title">
        <div>
          <h1>{favoriteProducts.length > 0 ? "Tu les surveilles." : "Suis ce que tu achètes souvent."}</h1>
          <p>
            {favoriteProducts.length > 0
              ? `${plural(favoriteProducts.length, "produit")}. ${summary}`
              : "Dis-nous un produit et un prix : on te montre où il est au plus bas, chaque semaine."}
          </p>
        </div>
        {favoriteProducts.length > 0 && <VtSegment label="Semaine" value={timing} options={TIMINGS} onChange={setTiming} />}
      </header>

      <FollowForm
        favorites={favoriteProducts}
        onUpdate={onUpdateFavoriteProduct}
        onAdd={(query, target, label) => {
          onAddFavoriteProduct(query, target, label, { category: suggestFavoriteCategory(label), pantryStatus: "ok" });
          setJustAdded(true);
          setFilter("all");
        }}
      />

      {favoriteProducts.length === 0 ? (
        <VtSection
          title="Pour commencer."
          sub="Touche un produit pour le suivre."
          action={
            <button type="button" className="vt-link" onClick={onAddStarterProducts}>
              Suivre les plus courants
            </button>
          }
        >
          <div className="vt-starters">
            {QUICK_STARTERS.map((q) => (
              <button
                key={q.query}
                type="button"
                style={sceneStyle(q.label)}
                onClick={() => onAddFavoriteProduct(q.query, q.target, q.label, { category: q.category, pantryStatus: "ok" })}
              >
                <span aria-hidden="true">{q.emoji}</span>
                <b>{q.label}</b>
                <small>{formatCAD(q.target)} ou moins</small>
              </button>
            ))}
          </div>
        </VtSection>
      ) : (
        <>
          {(filters.length > 0 || (onAddAllToList && toBuy.length > 1) || failedIds.size > 0) && (
            <div className="vt-tools vt-watch-tools">
              <div className="vt-chips" role="group" aria-label="Produits à montrer">
                {filters.length > 0 && (
                  <VtChip pressed={!active} onClick={() => setFilter("all")}>
                    Tous
                    <span className="vt-count">{rows.length}</span>
                  </VtChip>
                )}
                {filters.map((f) => (
                  <VtChip key={f.id} pressed={active?.id === f.id} onClick={() => setFilter(f.id)}>
                    {f.label}
                    <span className="vt-count">{f.count}</span>
                  </VtChip>
                ))}
              </div>
              {failedIds.size > 0 ? (
                <button type="button" className="vt-btn" onClick={watch.retry}>
                  Réessayer la recherche
                </button>
              ) : (
                onAddAllToList &&
                toBuy.length > 1 && (
                  <button type="button" className="vt-btn" onClick={() => onAddAllToList(toBuy)}>
                    <ListPlus aria-hidden="true" />
                    Ajouter les {toBuy.length} à ma liste
                  </button>
                )
              )}
            </div>
          )}
          <div className="vt-watches">
            {shown.map((row) => (
              <WatchCard
                key={row.fav.id}
                row={row}
                timing={timing}
                failed={failedIds.has(row.fav.id)}
                postalCode={postalCode}
                weightUnit={weightUnit}
                inList={row.best ? Boolean(isInList?.(row.best.item.id)) : false}
                onOpen={() => setOpenId(row.fav.id)}
                onToggleList={toggleList}
                onUpdate={onUpdateFavoriteProduct}
                onRemove={() => onRemoveFavoriteProduct(row.fav.id)}
              />
            ))}
          </div>
        </>
      )}

      <FavoriteStores {...props} />

      {opened && (
        <VitrineWatch
          key={opened.fav.id}
          {...props}
          weightUnit={weightUnit}
          row={opened}
          timing={timing}
          failed={failedIds.has(opened.fav.id)}
          onRetry={watch.retry}
          onToggleList={toggleList}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

/** « Suivre un produit » : un seul champ, le prix peut être écrit avec le nom (« beurre 5 $ »). */
function FollowForm({
  favorites,
  onAdd,
  onUpdate,
}: {
  favorites: FavoriteProduct[];
  onAdd: (query: string, target: number | null, label: string) => void;
  onUpdate?: (id: string, patch: Partial<FavoriteProduct>) => void;
}) {
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const { query, label, targetPrice } = parseAlertInput(text);
    const name = label.charAt(0).toUpperCase() + label.slice(1);
    const known = findFavoriteProduct(favorites, label) ?? findFavoriteProduct(favorites, query);
    setText("");
    if (!known) {
      onAdd(query, targetPrice, name);
      setSaid(`« ${name} » est suivi${targetPrice ? `, avec une cible à ${formatCAD(targetPrice)}` : ""}.`);
    } else if (targetPrice && targetPrice !== known.targetPrice) {
      onUpdate?.(known.id, { targetPrice });
      setSaid(`Tu suis déjà « ${known.label} ». Sa cible passe à ${formatCAD(targetPrice)}.`);
    } else {
      setSaid(`Tu suis déjà « ${known.label} ».`);
    }
  };
  return (
    <form className="vt-follow" onSubmit={submit}>
      <label className="vt-field">
        <Plus aria-hidden="true" />
        <input
          type="text"
          enterKeyHint="done"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSaid("");
          }}
          aria-label="Suivre un produit"
          placeholder="Suivre un produit, ex. beurre 5 $"
        />
      </label>
      {text.trim() !== "" && (
        <button type="submit" className="vt-btn vt-primary">
          Suivre
        </button>
      )}
      <p role="status">{said}</p>
    </form>
  );
}

/** Photo du produit suivi : la tienne d'abord, puis celle de l'offre, sinon une photo de base. */
export function WatchPhoto({
  row,
  onUpdate,
  className = "",
}: {
  row: EvaluatedWatchRow;
  onUpdate?: (id: string, patch: Partial<FavoriteProduct>) => void;
  className?: string;
}) {
  const { fav, best } = row;
  const { url, onError } = useReferenceImage({
    query: fav.query,
    label: fav.label,
    customImageUrl: fav.referenceImageUrl,
    isLocked: Boolean(fav.referenceImageLocked),
    autoImageUrl: fav.autoImageUrl,
    fallbackOfferImageUrl: best?.item.cutoutImageUrl,
    preferOffer: true,
    onResolvedImage: (found) => {
      if (!fav.referenceImageLocked && !fav.autoImageUrl) onUpdate?.(fav.id, { autoImageUrl: found });
    },
  });
  if (!url) {
    return (
      <span className={`vt-photo-emoji ${className}`} aria-hidden="true">
        {getFoodEmoji(fav.label || fav.query, best?.item.aisle)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" decoding="async" onError={onError} className={`vt-photo ${className}`} />
  );
}

/**
 * Prix cible en cours de réglage : le montant suit chaque appui, l'enregistrement attend une demi-seconde
 * de calme (dix appuis font une seule sauvegarde).
 */
function useTarget(fav: FavoriteProduct, onUpdate?: (id: string, patch: Partial<FavoriteProduct>) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null);
  useEffect(
    () => () => {
      // La carte disparaît avant la fin de l'attente : on enregistre tout de suite.
      if (!waiting.current) return;
      clearTimeout(waiting.current.timer);
      waiting.current.save();
      waiting.current = null;
    },
    []
  );
  const set = (next: number) => {
    setDraft(next);
    if (waiting.current) clearTimeout(waiting.current.timer);
    const save = () => onUpdate?.(fav.id, { targetPrice: next });
    const timer = setTimeout(() => {
      waiting.current = null;
      save();
      setDraft(null);
    }, 500);
    waiting.current = { timer, save };
  };
  return [draft ?? fav.targetPrice, set] as const;
}

function WatchCard({
  row,
  timing,
  failed,
  postalCode,
  weightUnit,
  inList,
  onOpen,
  onToggleList,
  onUpdate,
  onRemove,
}: {
  row: EvaluatedWatchRow;
  timing: OfferTimingFilter;
  failed: boolean;
  postalCode: string;
  weightUnit: WeightDisplayUnit;
  inList: boolean;
  onOpen: () => void;
  onToggleList: (item: FlyerItem) => void;
  onUpdate?: (id: string, patch: Partial<FavoriteProduct>) => void;
  onRemove: () => void;
}) {
  const { fav, best } = row;
  const [ref, near] = useNearScreen(200);
  const [target, setTarget] = useTarget(fav, onUpdate);
  const status = watchStatus(row, timing, failed);
  const offer = best ? describeOffer(best.item, weightUnit) : null;
  const next = row.upcomingPreviewOffers[0]?.item ?? null;
  return (
    <article ref={ref} className="vt-watch" style={sceneStyle(fav.label, best?.item.aisle)}>
      <button
        type="button"
        className="vt-card-open"
        onClick={onOpen}
        aria-label={best ? `${fav.label}, ${best.item.priceDisplay} chez ${best.item.merchant}. ${status.text}.` : `${fav.label}. ${status.text}.`}
      />
      <div className="vt-watch-top">
        <span className="vt-watch-photo">
          <WatchPhoto row={row} onUpdate={onUpdate} />
        </span>
        <div>
          <h3>{fav.label}</h3>
          {best && offer && (
            <p>
              {best.item.merchant}
              {offer.format && `, ${offer.format}`}
              {offer.condition && <span className="vt-cond">{offer.condition}</span>}
            </p>
          )}
        </div>
        <button type="button" className="vt-star" aria-pressed="true" aria-label={`Ne plus suivre ${fav.label}`} onClick={onRemove}>
          <Star aria-hidden="true" />
        </button>
      </div>

      {best ? (
        <div className="vt-watch-price">
          <div>
            <Price display={best.item.priceDisplay} />
            {offer?.unit && <small>{offer.unit}</small>}
          </div>
          <WatchSpark item={best.item} postalCode={postalCode} weightUnit={weightUnit} enabled={near} />
        </div>
      ) : (
        <p className="vt-watch-none">
          {next && !row.pending
            ? `${next.priceDisplay} chez ${next.merchant} dès ${shortDay(next.validFrom)} : ${displayProductName(next)}.`
            : row.pending
              ? "On regarde dans toutes les circulaires."
              : failed
                ? "La recherche n’a pas répondu. Réessaie dans un instant."
                : row.hiddenCount > 0
                  ? `${plural(row.hiddenCount, "offre")} ne ${row.hiddenCount > 1 ? "passent" : "passe"} pas tes critères.`
                  : "Aucun magasin ne l’annonce pour l’instant."}
        </p>
      )}

      <div className="vt-watch-foot">
        <div className="vt-watch-state">
          <span className={`vt-watch-status vt-is-${status.tone}`}>{status.text}</span>
          {target !== null && <small>Cible à {formatCAD(target)}</small>}
        </div>
        {onUpdate &&
          (target !== null ? (
            <span className="vt-watch-step" role="group" aria-label={`Prix cible : ${fav.label}`}>
              <button type="button" onClick={() => setTarget(stepTarget(target, -1))} aria-label={`Baisser la cible, maintenant ${formatCAD(target)}`}>
                <Minus aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setTarget(stepTarget(target, 1))} aria-label={`Monter la cible, maintenant ${formatCAD(target)}`}>
                <Plus aria-hidden="true" />
              </button>
            </span>
          ) : (
            best?.item.price != null && (
              <button type="button" className="vt-watch-set" onClick={() => setTarget(best.item.price!)}>
                Fixer une cible
              </button>
            )
          ))}
        {best && <AddButton name={`${fav.label} de ${best.item.merchant}`} inList={inList} onToggle={() => onToggleList(best.item)} />}
      </div>
    </article>
  );
}

/** Le prix des 90 derniers jours en un coup d'œil. L'historique n'est demandé qu'à l'approche de l'écran. */
function WatchSpark({ item, postalCode, weightUnit, enabled }: { item: FlyerItem; postalCode: string; weightUnit: WeightDisplayUnit; enabled: boolean }) {
  const analytics = useOfferAnalytics(item, postalCode, enabled);
  if (!analytics) return <span className="vt-spark" />;
  const { points } = projectHistoryForDisplay(analytics.history, {
    weightUnit,
    targetUnitInfo: item.unitInfo ?? null,
    currentPrice: item.price,
    regularPrice: analytics.regularPrice,
  });
  const spark = sparkPath(points.map((p) => ({ date: p.date, price: p.displayPrice })));
  if (!spark) return <span className="vt-spark" />;
  return (
    <span className="vt-spark" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className="vt-chart-area" d={spark.area} />
        <path className="vt-chart-line" d={spark.line} />
      </svg>
      <i style={{ left: `${spark.last.x}%`, top: `${spark.last.y}%` }} />
    </span>
  );
}

/** Magasins favoris : leur circulaire en un geste, en ajouter, et les groupes de magasins. */
function FavoriteStores({
  flyers,
  flyersLoading = false,
  favoriteMerchants,
  customStoreFilters = [],
  onSaveCustomStoreFilter,
  onDeleteCustomStoreFilter,
  onOpenFlyer,
  onToggleFavoriteMerchant,
  onRemoveFavoriteMerchant,
  onAddStarterStores,
}: FavoritesViewProps) {
  const [everyBanner, setEveryBanner] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const banners = useFlyerBanners({ flyers, favoriteMerchants, initialCategory: "tous", initialTiming: "all", onOpenFlyer });
  const { merchantGroups, isFavorite, pickingGroup, bannerProfiles } = banners;
  const mine = dedupeFavoriteMerchants(favoriteMerchants);
  const others = merchantGroups
    .filter((g) => !isFavorite(g.merchant) && bannerProfiles.get(merchantCanonicalKey(g.merchant))?.isMajor)
    .sort((a, b) => a.merchant.localeCompare(b.merchant, "fr-CA"));
  const suggested = everyBanner ? others : others.slice(0, FIRST_BANNERS);
  return (
    <>
      <VtSection
        title="Tes magasins."
        sub="Ils passent en premier partout."
        action={
          onSaveCustomStoreFilter && onDeleteCustomStoreFilter ? (
            <button type="button" className="vt-link" onClick={() => setGroupsOpen(true)}>
              Mes groupes de magasins{customStoreFilters.length > 0 ? ` (${customStoreFilters.length})` : ""}
            </button>
          ) : undefined
        }
      >
        {mine.length > 0 ? (
          <div className="vt-tiles">
            {mine.map((m) => {
              const group = merchantGroups.find((g) => merchantCanonicalKey(g.merchant) === merchantCanonicalKey(m.merchantName));
              const remove = () => onRemoveFavoriteMerchant(m.merchantId);
              return group ? (
                <LogoTile key={m.merchantId} group={group} favorite onOpen={() => banners.openGroup(group)} onToggleFavorite={remove} />
              ) : (
                <article key={m.merchantId} className="vt-tile">
                  <div className="vt-tile-wait">
                    <MerchantLogo merchant={m.merchantName} />
                    <small>{flyersLoading ? "Chargement des circulaires" : "Pas de circulaire pour l’instant"}</small>
                  </div>
                  <button type="button" className="vt-star" aria-pressed="true" aria-label={`Retirer ${m.merchantName} de mes magasins favoris`} onClick={remove}>
                    <Star aria-hidden="true" />
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="vt-empty">
            <p>Choisis tes épiceries habituelles : leurs circulaires et leurs prix passeront avant les autres.</p>
            {flyers.length > 0 && (
              <button type="button" className="vt-btn" onClick={onAddStarterStores}>
                Prendre les grandes épiceries
              </button>
            )}
          </div>
        )}
        {onToggleFavoriteMerchant && others.length > 0 && (
          <div className="vt-chips vt-more-stores" role="group" aria-label="Ajouter un magasin favori">
            {suggested.map((g) => (
              <VtChip key={g.key} onClick={() => onToggleFavoriteMerchant(g.primary.flyer)} title={`Mettre ${g.merchant} dans mes favoris`}>
                <Plus aria-hidden="true" />
                {g.merchant}
              </VtChip>
            ))}
            {others.length > suggested.length && (
              <button type="button" className="vt-link" onClick={() => setEveryBanner(true)}>
                Voir les {others.length - suggested.length} autres
              </button>
            )}
          </div>
        )}
      </VtSection>
      {pickingGroup && <FlyerPicker group={pickingGroup} onClose={() => banners.setPickingGroup(null)} onOpenFlyer={onOpenFlyer} />}
      {groupsOpen && onSaveCustomStoreFilter && onDeleteCustomStoreFilter && (
        <StoreGroupsManager
          groups={customStoreFilters}
          flyers={flyers}
          favoriteMerchants={favoriteMerchants}
          onSave={onSaveCustomStoreFilter}
          onDelete={onDeleteCustomStoreFilter}
          onClose={() => setGroupsOpen(false)}
        />
      )}
    </>
  );
}
