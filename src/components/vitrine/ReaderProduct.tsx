"use client";

/**
 * Le produit touché dans une circulaire : prix, ajout à la liste et prix ailleurs, sans quitter la page.
 * Le reste (historique, conditions, preuve) est dans la fiche complète.
 */
import { useState } from "react";
import { ArrowRight, Check, Plus, Scale, Star, TrendingDown } from "lucide-react";
import { defaultFavoriteTarget, isPriceMatchEligible, isUnpricedItem } from "@/lib/item-actions";
import {
  compareOfferToReference,
  offerPeekFromComparable,
  offerPeekFromFlyerItem,
  type OfferPeek,
} from "@/lib/offer-navigation";
import { offerScoreText } from "@/lib/offer-score";
import { formatUnitBadge } from "@/lib/pricing";
import type { ComparableOffer, FlyerItem, WeightDisplayUnit } from "@/lib/types";
import { calmText, prettyUnitBadge, validityLabel } from "@/lib/vitrine-format";
import { useProductSheet } from "../product/useProductSheet";
import { AddButton, MerchantLogo, Price, ProductPhoto, describeOffer, sceneStyle } from "./parts";

const SHOWN = 5;

export function ReaderProduct({
  item,
  postalCode,
  priceMatchStore,
  weightUnit,
  isInList,
  isWatched,
  onAddToList,
  onRemoveFromList,
  onAddComparableToList,
  onToggleWatch,
  onOpenFull,
  onPeekOffers,
}: {
  item: FlyerItem;
  postalCode: string;
  priceMatchStore: string;
  weightUnit: WeightDisplayUnit;
  isInList: (flyerItemId: number) => boolean;
  isWatched: (name: string) => boolean;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onRemoveFromList: (flyerItemId: number) => void;
  onAddComparableToList?: (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenFull: (item: FlyerItem) => void;
  onPeekOffers?: (offers: OfferPeek[], index: number) => void;
}) {
  const sheet = useProductSheet({ item, postalCode, weightUnit, isInList, isWatched });
  const [all, setAll] = useState(false);
  if (!sheet) return null;
  const offer = describeOffer(item, weightUnit);
  const validity = validityLabel(item);
  const unit = prettyUnitBadge(formatUnitBadge(sheet.effectiveItemUnit, weightUnit));
  const added = isInList(item.id);
  const watched = isWatched(item.name);
  const score = offerScoreText(item);
  const reference = offerPeekFromFlyerItem(item);
  const elsewhere = sheet.storeOffers.filter((o) => !(o.flyerId === item.flyerId && o.id === item.id));
  const peeks = elsewhere.map(offerPeekFromComparable);
  const summary = calmText(sheet.shownVerdictSummary);
  return (
    <div className="vt-rp">
      <div className="vt-rp-photo" style={sceneStyle(offer.name, item.aisle)}>
        <ProductPhoto item={item} eager />
      </div>
      <div className="vt-rp-price">
        <Price display={item.priceDisplay} price={item.price} originalPrice={sheet.effectiveRegularPrice ?? item.originalPrice} />
        <button
          type="button"
          className="vt-round vt-fav"
          aria-pressed={watched}
          aria-label={watched ? "Retirer de mes favoris" : "Ajouter à mes favoris"}
          onClick={() => onToggleWatch(item, defaultFavoriteTarget(item))}
        >
          <Star aria-hidden="true" />
        </button>
      </div>
      <p className="vt-rp-facts">
        {[offer.format, unit, offer.condition].filter(Boolean).map((f) => (
          <span key={f}>{f}</span>
        ))}
        {score !== "—" && <span>Note {score} sur 10</span>}
        {validity && <span className={validity.tone === "normal" ? "" : "vt-urgent"}>{validity.text}</span>}
      </p>

      <div className="vt-rp-buttons">
        <button
          type="button"
          className="vt-btn vt-primary"
          aria-pressed={added}
          onClick={() => (added ? onRemoveFromList(item.id) : onAddToList(item))}
        >
          {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {added ? "Dans ma liste" : isUnpricedItem(item) ? "Ajouter comme rappel" : "Ajouter à ma liste"}
        </button>
        {isPriceMatchEligible(item, priceMatchStore) && (
          <button type="button" className="vt-btn" onClick={() => onAddToList(item, { isPriceMatch: true })}>
            <Scale aria-hidden="true" />
            L’avoir au même prix chez {priceMatchStore}
          </button>
        )}
      </div>

      {sheet.loading && !sheet.analytics && !sheet.failed ? (
        <div className="vt-rp-wait" role="status">
          <span className="sr-only">Comparaison des prix en cours</span>
          <i className="vt-ghost" />
          <i className="vt-ghost" />
          <i className="vt-ghost" />
        </div>
      ) : (
        <section aria-label="Ailleurs cette semaine">
          <h3>Ailleurs cette semaine</h3>
          {summary && !sheet.failed && (
            <p className="vt-rp-summary">
              {sheet.isBestInQuebec && <TrendingDown aria-hidden="true" />}
              {summary}
            </p>
          )}
          {sheet.failed ? (
            <p className="vt-rp-summary">Les prix des autres magasins n’ont pas pu être chargés. Réessaie dans un instant.</p>
          ) : elsewhere.length === 0 ? (
            !summary && <p className="vt-rp-summary">Aucun autre magasin n’annonce ce produit cette semaine.</p>
          ) : (
            <ul className="vt-rp-offers">
              {elsewhere.slice(0, all ? undefined : SHOWN).map((o, i) => {
                const gap = compareOfferToReference(peeks[i], reference, weightUnit);
                const facts = [
                  gap.verdict === "cheaper" || gap.verdict === "pricier" ? calmText(gap.label) : null,
                  o.formatLabel ? `${o.formatLabel}${o.formatDiffers ? " (format différent)" : ""}` : null,
                ].filter(Boolean);
                return (
                  <li key={`${o.flyerId}-${o.id}`} data-testid="inspector-comparable">
                    <button
                      type="button"
                      disabled={!onPeekOffers}
                      onClick={() => onPeekOffers?.(peeks, i)}
                      aria-label={`Voir l’offre de ${o.merchant}, ${o.priceDisplay}`}
                    >
                      <span>
                        <MerchantLogo merchant={o.merchant} />
                        <small className={gap.verdict === "cheaper" ? "vt-low" : ""}>{facts.join(", ") || o.name}</small>
                      </span>
                      <Price display={o.priceDisplay} price={o.price} />
                    </button>
                    {onAddComparableToList && (
                      <AddButton
                        name={`l’offre de ${o.merchant}`}
                        inList={isInList(o.id)}
                        onToggle={() => (isInList(o.id) ? onRemoveFromList(o.id) : onAddComparableToList(o))}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {elsewhere.length > SHOWN && (
            <button type="button" className="vt-link" onClick={() => setAll((v) => !v)}>
              {all ? "Montrer moins de magasins" : `Voir les ${elsewhere.length} offres`}
            </button>
          )}
        </section>
      )}

      <button type="button" className="vt-btn vt-rp-full" onClick={() => onOpenFull(item)}>
        Voir la fiche complète
        <ArrowRight aria-hidden="true" />
      </button>
    </div>
  );
}
