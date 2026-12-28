"use client";

/**
 * Un produit suivi, en grand : le meilleur prix, tous les magasins, la semaine prochaine, l'historique,
 * et ce qu'on veut suivre exactement (cible, marques, sortes, magasins, exclusions, photo).
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Camera, Check, ChevronRight, MapPin, Plus, ShoppingBasket, Star, Target } from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { getSmartExclusionPresets, getVariantLabel, isPlantBasedExcludedForFavorite } from "@/lib/favorite-filters";
import { watchStatus, type EnrichedWatchOffer, type EvaluatedWatchRow } from "@/lib/favorite-watch";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { listedComparableRange } from "@/lib/listed-offers";
import { parseMoney } from "@/lib/list-trip";
import { isNavigableOffer, offerPeekFromFlyerItem } from "@/lib/offer-navigation";
import { offerScoreText } from "@/lib/offer-score";
import { formatCAD, isWeightUnitInfo, normalizeSearchText } from "@/lib/pricing";
import { formatHistoryVerdictDetail, projectHistoryForDisplay } from "@/lib/price-history";
import type { ProductFormatBucket } from "@/lib/product-anatomy";
import type {
  FavoriteOfferSort,
  FavoriteProduct,
  FavoriteProductCategory,
  FavoriteProductFilters,
  FlyerItem,
  OfferTimingFilter,
  WeightDisplayUnit,
} from "@/lib/types";
import { calmText, plainLabel, prettyUnitBadge, shortDay, validityLabel } from "@/lib/vitrine-format";
import { FavoritePhotoPickerModal } from "../FavoritePhotoPickerModal";
import type { FavoritesViewProps } from "../FavoritesView";
import { PANTRY_CATEGORIES } from "../favorites/starters";
import { useOfferAnalytics } from "../favorites/useFavoriteWatch";
import { isOfferQuickLookOpen } from "../product/useQuickLook";
import { AddButton, describeOffer, MerchantLogo, Price, sceneStyle, useModalFocus, VtChip, VtSegment, VtSelect } from "./parts";
import { plural } from "./stores";
import { VitrineChart } from "./VitrineChart";
import { WatchPhoto } from "./VitrineFavorites";
import "../../app/vitrine-list.css";
import "../../app/vitrine-favorites.css";

/** Offres montrées avant « Voir les autres ». */
const FIRST_OFFERS = 8;
const PER_CONTAINER: Record<string, string> = {
  "can.": "Prix par canette",
  "bout.": "Prix par bouteille",
  "roul.": "Prix par rouleau",
  "caps.": "Prix par capsule",
  sac: "Prix par sac",
};

export type WatchPageProps = Omit<FavoritesViewProps, "weightUnit" | "onToggleList"> & {
  row: EvaluatedWatchRow;
  timing: OfferTimingFilter;
  weightUnit: WeightDisplayUnit;
  /** La recherche de ce produit n'a pas répondu. */
  failed: boolean;
  onRetry: () => void;
  onToggleList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onClose: () => void;
};

export function VitrineWatch(props: WatchPageProps) {
  if (typeof document === "undefined") return null;
  return createPortal(<WatchPage {...props} />, document.fullscreenElement ?? document.body);
}

function WatchPage(props: WatchPageProps) {
  const { row, timing, weightUnit, failed, isInList, onUpdateFavoriteProduct: onUpdate, onRemoveFavoriteProduct, onToggleList, onClose } = props;
  const { fav, best } = row;
  const [ref, keepFocus] = useModalFocus();
  const [picking, setPicking] = useState(false);
  useBackToClose(onClose);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isOfferQuickLookOpen()) return;
      // La fiche produit ou une autre fenêtre ouverte par-dessus se ferme avant.
      const open = document.querySelectorAll('[aria-modal="true"], dialog[open]');
      if (open[open.length - 1] === ref.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, ref]);

  const status = watchStatus(row, timing, failed);
  const offer = best ? describeOffer(best.item, weightUnit) : null;
  const validity = best ? validityLabel(best.item) : null;
  const added = best ? Boolean(isInList?.(best.item.id)) : false;
  const context = { favoriteId: fav.id, label: fav.label };
  const addLabel = added ? "Dans ma liste" : "Ajouter à ma liste";

  return (
    <div
      ref={ref}
      className="vt-product vt-watch-page"
      role="dialog"
      aria-modal="true"
      aria-label={`Produit suivi : ${fav.label}`}
      tabIndex={-1}
      onKeyDown={keepFocus}
    >
      <div className="vt-product-in">
        <div className="vt-scene" style={sceneStyle(fav.label, best?.item.aisle)}>
          <button type="button" className="vt-round" onClick={onClose} aria-label="Revenir à mes favoris">
            <ArrowLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="vt-round vt-fav"
            aria-pressed="true"
            aria-label="Ne plus suivre ce produit"
            onClick={() => {
              onClose();
              onRemoveFavoriteProduct(fav.id);
            }}
          >
            <Star aria-hidden="true" />
          </button>
          <WatchPhoto row={row} onUpdate={onUpdate} />
          {onUpdate && (
            <button type="button" className="vt-btn vt-scene-photo" onClick={() => setPicking(true)}>
              <Camera aria-hidden="true" />
              Changer la photo
            </button>
          )}
        </div>

        <div className="vt-detail">
          <p className="vt-detail-store">
            <span className={`vt-watch-status vt-is-${status.tone}`}>{status.text}</span>
            {fav.targetPrice !== null && <span>Cible à {formatCAD(fav.targetPrice)}</span>}
          </p>
          <h1>{fav.label}</h1>

          {best && offer ? (
            <>
              <p className="vt-detail-line">{[same(offer.name, fav.label) ? null : offer.name, offer.format].filter(Boolean).join(", ")}</p>
              <div className="vt-detail-price">
                <Price display={best.item.priceDisplay} price={best.item.price} originalPrice={best.item.originalPrice} />
                <p>
                  <MerchantLogo merchant={best.item.merchant} />
                  {offer.unit && <span>{offer.unit}</span>}
                  {offer.condition && <span className="vt-cond">{offer.condition}</span>}
                  {validity && <span className={validity.tone === "normal" ? "" : "vt-urgent"}>{validity.text}</span>}
                </p>
              </div>
              <p className="vt-detail-hint">{calmText(row.signalReason)}</p>
              <div className="vt-detail-buttons">
                <button type="button" className="vt-btn vt-primary vt-buy-main" aria-pressed={added} onClick={() => onToggleList(best.item)}>
                  {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  {addLabel}
                </button>
                {props.onOpenInFlyer && isNavigableOffer(best.item) && (
                  <button type="button" className="vt-btn" onClick={() => props.onOpenInFlyer?.(offerPeekFromFlyerItem(best.item), context)}>
                    <MapPin aria-hidden="true" />
                    Voir dans la circulaire
                  </button>
                )}
              </div>
            </>
          ) : (
            <NothingNow {...props} />
          )}

          {onUpdate && <TargetForm key={fav.targetPrice ?? "none"} fav={fav} best={best} onUpdate={onUpdate} />}
          <WatchOffers {...props} />
          {best && <WatchHistory {...props} best={best} />}
          {onUpdate && <Pantry fav={fav} onUpdate={onUpdate} />}
          {onUpdate && <Criteria {...props} onUpdate={onUpdate} />}
        </div>
      </div>

      {best && (
        <div className="vt-buy">
          <Price display={best.item.priceDisplay} />
          <button type="button" className="vt-btn vt-primary" aria-pressed={added} onClick={() => onToggleList(best.item)}>
            {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {addLabel}
          </button>
        </div>
      )}

      {picking && onUpdate && (
        <FavoritePhotoPickerModal
          open
          productLabel={fav.label}
          initialQuery={fav.query || fav.label}
          currentImageUrl={fav.referenceImageUrl}
          isLocked={Boolean(fav.referenceImageLocked)}
          offerImageCandidates={row.allOffers
            .filter((o) => o.item.cutoutImageUrl)
            .slice(0, 6)
            .map((o) => ({ url: o.item.cutoutImageUrl!, label: `${o.item.merchant}, ${o.anatomy.cleanName}` }))}
          onSelectImage={(url) =>
            onUpdate(fav.id, {
              referenceImageUrl: url,
              referenceImageLocked: Boolean(url),
              ...(url === null ? { autoImageUrl: null } : {}),
              photoUpdatedAt: new Date().toISOString(),
            })
          }
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

/** Rien à acheter pour ce produit : on dit pourquoi, et quoi faire. */
function NothingNow({ row, timing, failed, onRetry, onUpdateFavoriteProduct: onUpdate }: WatchPageProps) {
  const next = row.upcomingPreviewOffers[0]?.item ?? null;
  const box = (title: string, text: string, action?: ReactNode) => (
    <div className="vt-note-box vt-cheaper" role="status">
      <div>
        <b>{title}</b>
        <span>{text}</span>
      </div>
      {action}
    </div>
  );
  if (row.pending) return box("Recherche en cours.", "On regarde dans toutes les circulaires du Québec.");
  if (failed) {
    return box(
      "La recherche n’a pas répondu.",
      "Vérifie ta connexion, puis réessaie.",
      <button type="button" className="vt-btn" onClick={onRetry}>
        Réessayer
      </button>
    );
  }
  if (row.hiddenCount > 0) {
    return box(
      "Tes critères cachent tout.",
      `${plural(row.hiddenCount, "offre trouvée", "offres trouvées")}, mais aucune ne correspond à ce que tu as demandé.`,
      onUpdate && row.fav.filters?.scope === "precise" ? (
        <button type="button" className="vt-btn" onClick={() => onUpdate(row.fav.id, { filters: { ...row.fav.filters, scope: "general" } })}>
          Voir toutes les marques
        </button>
      ) : undefined
    );
  }
  if (next) return box("Pas en rabais cette semaine.", `Il l’est dès ${shortDay(next.validFrom)} : ${next.priceDisplay} chez ${next.merchant}.`);
  return timing === "upcoming"
    ? box("Pas encore annoncé.", "Les prochaines circulaires paraissent d’habitude du mardi au mercredi.")
    : box("Pas en circulaire cette semaine.", "On continue de regarder chaque semaine.");
}

/** Le prix en dessous duquel ça vaut la peine. */
function TargetForm({ fav, best, onUpdate }: { fav: FavoriteProduct; best: EnrichedWatchOffer | null; onUpdate: NonNullable<FavoritesViewProps["onUpdateFavoriteProduct"]> }) {
  const [text, setText] = useState(fav.targetPrice !== null ? fav.targetPrice.toFixed(2).replace(".", ",") : "");
  const amount = parseMoney(text);
  const same = amount === fav.targetPrice || (!text.trim() && fav.targetPrice === null);
  return (
    <form
      className="vt-alert vt-watch-target"
      onSubmit={(e) => {
        e.preventDefault();
        if (!same && (amount || !text.trim())) onUpdate(fav.id, { targetPrice: amount || null });
      }}
    >
      <Target aria-hidden="true" />
      <label>
        <b>Ta cible</b>
        <span>{best?.item.price != null ? `Le meilleur prix est à ${formatCAD(best.item.price)}.` : "On compare avec le meilleur prix de la semaine."}</span>
        <span className="vt-money">
          <input inputMode="decimal" autoComplete="off" value={text} placeholder="4,99" onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, ""))} />$
        </span>
      </label>
      <button type="submit" className="vt-btn" disabled={same || (text.trim() !== "" && !amount)}>
        {!text.trim() && fav.targetPrice !== null ? "Enlever la cible" : same && fav.targetPrice !== null ? "Enregistrée" : "Enregistrer"}
      </button>
    </form>
  );
}

function sortChoices(row: EvaluatedWatchRow, weightUnit: WeightDisplayUnit): Array<{ id: FavoriteOfferSort; label: string }> {
  const weights = row.offers.filter((o) => isWeightUnitInfo(o.item.unitInfo)).length;
  const volumes = row.offers.filter((o) => (o.item.unitInfo?.per100ml ?? 0) > 0).length;
  const byWeight = weightUnit === "lb" ? "Prix à la livre" : "Prix au 100 g";
  return [
    { id: "unit", label: weights === 0 && volumes === 0 ? "Prix à l’unité" : volumes > weights ? "Prix au 100 ml" : byWeight },
    { id: "per_container", label: PER_CONTAINER[row.facets.containerUnitShort] ?? "Prix par contenant" },
    { id: "price", label: "Moins cher" },
    { id: "score", label: "Meilleure note" },
    { id: "discount", label: "Plus gros rabais" },
  ];
}

/** Toutes les offres du produit, un magasin par ligne, puis celles déjà annoncées pour la semaine prochaine. */
function WatchOffers(props: WatchPageProps) {
  const { row, timing, weightUnit, onChangeWeightUnit, onUpdateFavoriteProduct: onUpdate } = props;
  const [format, setFormat] = useState<ProductFormatBucket | "all">("all");
  const [every, setEvery] = useState(false);
  const formats = new Map<ProductFormatBucket, { label: string; count: number }>();
  for (const o of row.offers) {
    const seen = formats.get(o.anatomy.formatBucket);
    formats.set(o.anatomy.formatBucket, { label: o.anatomy.formatBucketLabel, count: (seen?.count ?? 0) + 1 });
  }
  const offers = format !== "all" && formats.has(format) ? row.offers.filter((o) => o.anatomy.formatBucket === format) : row.offers;
  const shown = every ? offers : offers.slice(0, FIRST_OFFERS);
  const stores = new Set(offers.map((o) => o.item.merchant)).size;
  const range = listedComparableRange(
    offers.map((o) => o.item),
    { weightUnit, currentOffer: offers[0]?.item ?? null }
  );
  const money = (v: number) => prettyUnitBadge(`${formatCAD(v)}${range.unitSuffix}`);
  const next = timing === "active" ? row.upcomingPreviewOffers.slice(0, 4) : [];
  return (
    <>
      {offers.length > 0 && (
        <section className="vt-detail-sec" aria-labelledby="vt-watch-stores">
          <h2 id="vt-watch-stores">
            Magasin par magasin. <em>{stores > 1 ? `${stores} l’annoncent.` : "Un seul l’annonce."}</em>
          </h2>
          {range.count > 1 && range.minValue !== null && range.maxValue !== null && range.maxValue > range.minValue && (
            <p className="vt-detail-hint">
              De {money(range.minValue)} à {money(range.maxValue)}
              {range.medianValue !== null && range.count > 2 && `, le plus souvent autour de ${money(range.medianValue)}`}.
            </p>
          )}
          {row.offers.length > 1 && (
            <div className="vt-detail-tools">
              {onUpdate && (
                <VtSelect<FavoriteOfferSort>
                  label="Classer les offres"
                  value={row.effectiveSort}
                  options={sortChoices(row, weightUnit)}
                  onChange={(offerSort) => onUpdate(row.fav.id, { offerSort })}
                />
              )}
              {onChangeWeightUnit && row.offers.some((o) => isWeightUnitInfo(o.item.unitInfo)) && (
                <VtSelect<WeightDisplayUnit>
                  label="Comparer les prix au poids"
                  value={weightUnit}
                  options={[
                    { id: "100g", label: "Poids en 100 g" },
                    { id: "lb", label: "Poids en livres" },
                  ]}
                  onChange={onChangeWeightUnit}
                />
              )}
            </div>
          )}
          {formats.size > 1 && (
            <div className="vt-chips vt-watch-formats" role="group" aria-label="Format">
              <VtChip pressed={format === "all" || !formats.has(format)} onClick={() => setFormat("all")}>
                Tous
                <span className="vt-count">{row.offers.length}</span>
              </VtChip>
              {[...formats].map(([id, f]) => (
                <VtChip key={id} pressed={format === id} onClick={() => setFormat(id)}>
                  {plainLabel(f.label)}
                  <span className="vt-count">{f.count}</span>
                </VtChip>
              ))}
            </div>
          )}
          <OfferList {...props} offers={shown} all={offers} first={offers.length > 1} />
          {offers.length > shown.length && (
            <button type="button" className="vt-btn vt-watch-more" onClick={() => setEvery(true)}>
              Voir les {offers.length - shown.length} autres
            </button>
          )}
        </section>
      )}
      {next.length > 0 && (
        <section className="vt-detail-sec" aria-labelledby="vt-watch-next">
          <h2 id="vt-watch-next">
            La semaine prochaine. <em>{plural(row.upcomingPreviewOffers.length, "offre est déjà annoncée", "offres sont déjà annoncées")}.</em>
          </h2>
          <OfferList {...props} offers={next} all={next} />
        </section>
      )}
    </>
  );
}

function OfferList({
  row,
  offers,
  all,
  first = false,
  weightUnit,
  priceMatchStore,
  isInList,
  onPeekOffers,
  onSelectItem,
  onToggleList,
}: WatchPageProps & { offers: EnrichedWatchOffer[]; all: EnrichedWatchOffer[]; first?: boolean }) {
  return (
    <ul className="vt-offers">
      {offers.map(({ item, score10 }, i) => {
        const offer = describeOffer(item, weightUnit);
        const validity = validityLabel(item);
        const canMatch = isPriceMatchEligible(item, priceMatchStore ?? "");
        const history = item.historyVerdict?.status;
        const best = first && i === 0;
        return (
          <li key={`${item.flyerId}-${item.id}`} className={`vt-offer ${best ? "vt-best" : ""}`} data-testid="favorite-offer-row">
            <button
              type="button"
              className="vt-offer-open"
              aria-label={`${offer.name} chez ${item.merchant}, ${item.priceDisplay}`}
              onClick={() =>
                onPeekOffers
                  ? onPeekOffers(all.map((o) => offerPeekFromFlyerItem(o.item)), i, { favoriteId: row.fav.id, label: row.fav.label })
                  : onSelectItem(item)
              }
            >
              <span className="vt-offer-text">
                <MerchantLogo merchant={item.merchant} />
                <span>{offer.name}</span>
                <small>
                  {best && <b>En tête, </b>}
                  {[
                    offer.format,
                    offer.unit,
                    offer.condition?.replace(/^./, (c) => c.toLowerCase()),
                    row.effectiveSort === "score" && score10 > 0 ? `note ${offerScoreText(item)} sur 10` : null,
                    row.effectiveSort === "discount" && item.discountPercent ? `${Math.round(item.discountPercent)} % de rabais` : null,
                    history === "all_time_low" ? "au plus bas" : history === "near_low" ? "proche du plus bas" : null,
                    validity?.text,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </small>
              </span>
              <Price display={item.priceDisplay} price={item.price} originalPrice={item.originalPrice} />
            </button>
            <AddButton name={`l’offre de ${item.merchant}`} inList={Boolean(isInList?.(item.id))} onToggle={() => onToggleList(item, { isPriceMatch: canMatch })} />
          </li>
        );
      })}
    </ul>
  );
}

function WatchHistory({ best, postalCode, weightUnit, onSelectItem }: WatchPageProps & { best: EnrichedWatchOffer }) {
  const analytics = useOfferAnalytics(best.item, postalCode);
  const verdict = calmText(formatHistoryVerdictDetail(analytics?.historyVerdict ?? best.item.historyVerdict ?? null, weightUnit));
  const history = analytics
    ? projectHistoryForDisplay(analytics.history, {
        weightUnit,
        targetUnitInfo: best.item.unitInfo ?? null,
        currentPrice: best.item.price,
        regularPrice: analytics.regularPrice,
      })
    : null;
  const cycle = analytics?.estimatedPromoCycleWeeks ?? null;
  return (
    <section className="vt-detail-sec" aria-labelledby="vt-watch-history">
      <h2 id="vt-watch-history">
        Le prix dans le temps. <em>Trois derniers mois.</em>
      </h2>
      {!history ? (
        <span className="vt-offer vt-ghost vt-ghost-tall" aria-hidden="true" />
      ) : history.points.length > 0 ? (
        <VitrineChart
          history={history.points.map((p) => ({ ...p, price: p.displayPrice }))}
          median={history.medianValue}
          regular={history.regularValue}
          current={history.currentValue}
          unitSuffix={prettyUnitBadge(history.unitSuffix) ?? ""}
        />
      ) : (
        <p className="vt-detail-hint">Le suivi commence : la courbe se dessine de semaine en semaine.</p>
      )}
      {(verdict || cycle) && (
        <p className="vt-detail-hint">
          {[verdict, cycle ? `En rabais environ toutes les ${plural(cycle, "semaine")}.` : null].filter(Boolean).join(" ")}
        </p>
      )}
      <button type="button" className="vt-link" onClick={() => onSelectItem(best.item)}>
        Voir la fiche complète de l’offre
        <ChevronRight aria-hidden="true" />
      </button>
    </section>
  );
}

/** Garde-manger : ce qu'il en reste à la maison. */
function Pantry({ fav, onUpdate }: { fav: FavoriteProduct; onUpdate: NonNullable<FavoritesViewProps["onUpdateFavoriteProduct"]> }) {
  const low = fav.pantryStatus === "low";
  return (
    <section className="vt-detail-sec" aria-labelledby="vt-watch-home">
      <h2 id="vt-watch-home">
        À la maison. <em>{fav.lastPurchasedAt ? `Dernier achat ${shortDay(fav.lastPurchasedAt)}.` : "Quand en racheter ?"}</em>
      </h2>
      <div className="vt-watch-home">
        <VtSegment
          label="Ce qu’il en reste"
          value={low ? "low" : "ok"}
          options={[
            { id: "ok", label: "J’en ai assez" },
            { id: "low", label: "Bientôt vide" },
          ]}
          onChange={(pantryStatus: "ok" | "low") => onUpdate(fav.id, { pantryStatus })}
        />
        <button type="button" className="vt-btn" onClick={() => onUpdate(fav.id, { pantryStatus: "ok", lastPurchasedAt: new Date().toISOString() })}>
          <ShoppingBasket aria-hidden="true" />
          Je viens d’en acheter
        </button>
      </div>
      <p className="vt-detail-hint">Un produit bientôt vide passe avant les autres dans tes favoris.</p>
    </section>
  );
}

const same = (a: string, b: string) => normalizeSearchText(a) === normalizeSearchText(b);
const toggled = (list: string[], value: string) => (list.some((x) => same(x, value)) ? list.filter((x) => !same(x, value)) : [...list, value]);

/** Ce qui est comparé : le nom et les mots cherchés, puis les marques, les sortes, les magasins et ce qu'on ne veut pas. */
function Criteria({ row, onUpdate }: WatchPageProps & { onUpdate: NonNullable<FavoritesViewProps["onUpdateFavoriteProduct"]> }) {
  const { fav, plan, facets } = row;
  const filters = fav.filters ?? {};
  const precise = filters.scope === "precise";
  const brands = filters.brands ?? [];
  const variants = filters.includeVariants ?? [];
  const merchants = filters.allowedMerchants ?? [];
  const excluded = filters.excludeTerms ?? [];
  const noPlant = isPlantBasedExcludedForFavorite(fav);
  const presets = getSmartExclusionPresets(`${fav.label} ${fav.query}`);
  const save = (patch: Partial<FavoriteProductFilters>) => onUpdate(fav.id, { filters: { ...filters, ...patch } });
  const only = (patch: Partial<FavoriteProductFilters>) => save({ scope: "precise", ...patch });

  const kept = precise ? [...brands, ...variants.map(getVariantLabel), ...merchants.map((m) => `chez ${m}`)] : [];
  const without = [...(noPlant ? ["végétal"] : []), ...excluded];
  const summary = [
    kept.length > 0 ? `${kept.join(", ")}.` : `${plan.isPureBrandOnly ? "Cette marque" : "Toutes les marques"}, partout.`,
    without.length > 0 ? `Sans ${without.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="vt-detail-sec" aria-labelledby="vt-watch-criteria">
      <h2 id="vt-watch-criteria">
        Ce que tu suis. <em>{summary}</em>
      </h2>
      <details className="vt-fold">
        <summary>Choisir les marques, les sortes et les magasins</summary>
        <div className="vt-criteria">
          <VtSegment
            label="Offres comparées"
            value={precise ? "precise" : "general"}
            options={[
              { id: "general", label: "Toutes les marques" },
              { id: "precise", label: "Mes critères" },
            ]}
            onChange={(scope: "general" | "precise") => save({ scope })}
          />
          {plan.isPureBrandOnly && plan.broadFamilyQuery && (
            <button type="button" className="vt-link" onClick={() => onUpdate(fav.id, { query: plan.broadFamilyQuery! })}>
              Comparer aussi les autres marques ({plan.familyLabel ?? plan.broadFamilyQuery})
            </button>
          )}
          <ChipGroup title="Marques" add="Ajouter une marque" onAdd={(b) => only({ brands: [...brands.filter((x) => !same(x, b)), b] })}>
            {[...facets.brands.map((b) => b.value), ...brands.filter((b) => !facets.brands.some((f) => same(f.value, b)))].map((b) => (
              <VtChip key={b} pressed={precise && brands.some((x) => same(x, b))} onClick={() => only({ brands: precise ? toggled(brands, b) : [b] })}>
                {b}
              </VtChip>
            ))}
          </ChipGroup>
          {facets.variants.length > 0 && (
            <ChipGroup title="Sortes">
              {facets.variants.map((v) => (
                <VtChip
                  key={v.id}
                  pressed={precise && variants.includes(v.id)}
                  onClick={() =>
                    only({ includeVariants: !precise ? [v.id] : variants.includes(v.id) ? variants.filter((x) => x !== v.id) : [...variants, v.id] })
                  }
                >
                  {v.label}
                </VtChip>
              ))}
            </ChipGroup>
          )}
          {(facets.merchants.length > 1 || merchants.length > 0) && (
            <ChipGroup title="Seulement dans ces magasins">
              {[...new Set([...facets.merchants.map((m) => m.value), ...merchants])].map((m) => (
                <VtChip key={m} pressed={precise && merchants.some((x) => same(x, m))} onClick={() => only({ allowedMerchants: precise ? toggled(merchants, m) : [m] })}>
                  {m}
                </VtChip>
              ))}
            </ChipGroup>
          )}
          <ChipGroup title="Je n’en veux pas" add="Exclure un mot, ex. chocolat" onAdd={(t) => save({ excludeTerms: [...excluded.filter((x) => !same(x, t)), t] })}>
            {presets.map((p) => {
              const on = p.isPlantBasedToggle ? noPlant : p.terms.every((t) => excluded.some((x) => same(x, t)));
              const rest = excluded.filter((x) => !p.terms.some((t) => same(x, t)));
              return (
                <VtChip
                  key={p.id}
                  pressed={on}
                  onClick={() => save(p.isPlantBasedToggle ? { excludePlantBased: !on } : { excludeTerms: on ? rest : [...rest, ...p.terms] })}
                >
                  {p.label}
                </VtChip>
              );
            })}
            {excluded
              .filter((t) => !presets.some((p) => p.terms.some((x) => same(x, t))))
              .map((t) => (
                <VtChip key={t} pressed onClick={() => save({ excludeTerms: excluded.filter((x) => x !== t) })}>
                  {t}
                </VtChip>
              ))}
          </ChipGroup>
          {(kept.length > 0 || excluded.length > 0) && (
            <button type="button" className="vt-link" onClick={() => onUpdate(fav.id, { filters: { scope: "general" } })}>
              Remettre à zéro
            </button>
          )}
        </div>
      </details>
      <NameForm key={`${fav.label}|${fav.query}|${row.category}`} row={row} onUpdate={onUpdate} />
    </section>
  );
}

function ChipGroup({ title, add, onAdd, children }: { title: string; add?: string; onAdd?: (value: string) => void; children: ReactNode }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return;
    onAdd?.(text.trim());
    setText("");
  };
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="vt-chips">{children}</div>
      {add && (
        <form onSubmit={submit}>
          <label className="vt-field">
            <Plus aria-hidden="true" />
            <input type="text" autoComplete="off" enterKeyHint="done" value={text} onChange={(e) => setText(e.target.value)} aria-label={add} placeholder={add} />
          </label>
          {text.trim().length > 1 && (
            <button type="submit" className="vt-btn">
              Ajouter
            </button>
          )}
        </form>
      )}
    </fieldset>
  );
}

function NameForm({ row, onUpdate }: { row: EvaluatedWatchRow; onUpdate: NonNullable<FavoritesViewProps["onUpdateFavoriteProduct"]> }) {
  const { fav, plan } = row;
  const [name, setName] = useState(fav.label);
  const [query, setQuery] = useState(fav.query);
  const [category, setCategory] = useState<FavoriteProductCategory>(row.category);
  const wide = plan.broadFamilyQuery && !same(query, plan.broadFamilyQuery) ? plan.broadFamilyQuery : null;
  const unchanged = name.trim() === fav.label && query.trim() === fav.query && category === row.category;
  return (
    <details className="vt-fold">
      <summary>Changer le nom ou les mots cherchés</summary>
      <form
        className="vt-form vt-watch-name"
        onSubmit={(e) => {
          e.preventDefault();
          onUpdate(fav.id, { label: name.trim() || fav.label, query: query.trim() || fav.query, category });
        }}
      >
        <label className="vt-amount">
          <span>Nom affiché</span>
          <input type="text" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="vt-amount">
          <span>Mots cherchés dans les circulaires</span>
          <input type="text" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {wide && (
          <button type="button" className="vt-link" onClick={() => setQuery(wide)}>
            Chercher plus large : « {wide} »
          </button>
        )}
        <VtSelect<FavoriteProductCategory>
          label="Catégorie"
          value={category}
          options={PANTRY_CATEGORIES.map((c) => ({ id: c.id, label: c.id }))}
          onChange={setCategory}
        />
        <button type="submit" className="vt-btn vt-primary" disabled={unchanged || !name.trim() || !query.trim()}>
          Enregistrer
        </button>
      </form>
    </details>
  );
}
