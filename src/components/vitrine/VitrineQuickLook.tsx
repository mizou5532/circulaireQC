"use client";

/**
 * Aperçu d'une offre dans le style Vitrine : la photo en grand, le prix, l'écart avec le produit de
 * départ, et le passage d'un magasin à l'autre. Mêmes calculs que l'aperçu classique (`useQuickLook`).
 */
import { useEffect, useRef, useState, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { BarChart3, Check, ChevronLeft, ChevronRight, ExternalLink, MapPin, Plus, Star, Store, Tag, TriangleAlert, X } from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { defaultFavoriteTarget } from "@/lib/item-actions";
import { offerPeekToFlyerItem, stepCarouselIndex } from "@/lib/offer-navigation";
import { formatInstantRebateLabel } from "@/lib/offer-pricing";
import { formatCAD } from "@/lib/pricing";
import { calmText, displayProductName, formatNote, plainLabel, prettyUnitBadge, saleMention, validityLabel } from "@/lib/vitrine-format";
import { useQuickLook, type OfferQuickLookProps } from "../product/useQuickLook";
import { MerchantLogo, Price, ProductPhoto, sceneStyle, useModalFocus } from "./parts";

type Look = NonNullable<ReturnType<typeof useQuickLook>>;

export function VitrineQuickLook(props: OfferQuickLookProps) {
  const look = useQuickLook(props);
  if (!look || typeof document === "undefined") return null;
  return createPortal(<QuickLookSheet {...props} look={look} />, document.fullscreenElement ?? document.body);
}

function QuickLookSheet({
  look,
  onClose,
  onChangeIndex,
  onOpenInFlyer,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onToggleWatch,
  onOpenFullAnalysis,
}: OfferQuickLookProps & { look: Look }) {
  const { offers, total, index, offer, reference, itemDetail, pageInfo, fmt, comparison, match, inList, watched, storeLink } = look;
  const [ref, keepFocus] = useModalFocus();
  const strip = useRef<HTMLDivElement | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const isZoomed = zoomed === offer.key;
  useBackToClose(onClose);

  useEffect(() => {
    strip.current?.children[index]?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [index]);

  const go = (step: number) => onChangeIndex(stepCarouselIndex(index, step, total));
  const onTouchEnd = (e: TouchEvent) => {
    const from = touch.current;
    const to = e.changedTouches[0];
    touch.current = null;
    if (!from || !to || total < 2 || isZoomed) return;
    const dx = to.clientX - from.x;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(to.clientY - from.y) * 1.4) go(dx < 0 ? 1 : -1);
  };

  const asItem = offerPeekToFlyerItem(offer);
  const name = displayProductName(asItem);
  const validity = validityLabel(offer);
  const unit = prettyUnitBadge(fmt.unitPriceBadge);
  const each = fmt.perContainerBadge && fmt.perContainerBadge !== fmt.unitPriceBadge ? prettyUnitBadge(fmt.perContainerBadge) : null;
  const facts = [
    fmt.isUnknown ? "Format à vérifier sur la photo" : plainLabel(fmt.headline),
    fmt.brand && !name.toLowerCase().includes(fmt.brand.toLowerCase()) ? fmt.brand : null,
    ...fmt.variants,
    offer.dietaryTags.includes("halal") ? "halal" : null,
  ].filter(Boolean);
  const mentions = [calmText(offer.description), saleMention(offer.saleStory), calmText(itemDetail?.disclaimerText)]
    .filter(Boolean)
    .map((m) => m.charAt(0).toUpperCase() + m.slice(1).replace(/\.$/, ""));
  const compared = reference && reference.key !== offer.key;
  const notes = [
    offer.isRebateOnly && {
      icon: Tag,
      title: formatInstantRebateLabel(offer.instantRebateAmount) ?? "Rabais à la caisse",
      text: "Sur chaque paquet. Le prix total dépend du poids et n’est pas publié.",
    },
    ...offer.trapWarnings.map((t) => ({ icon: TriangleAlert, title: calmText(t.title), text: calmText(t.detail) })),
    itemDetail?.inStoreOnly && { icon: Store, title: "En magasin seulement", text: "Cette offre ne s’applique pas en ligne." },
  ].filter((n) => !!n);

  return (
    <div className="vt-peek-back" onClick={onClose}>
      <div
        ref={ref}
        className="vt-peek"
        role="dialog"
        aria-modal="true"
        aria-label={`Aperçu de l’offre : ${name} chez ${offer.merchant}`}
        data-testid="offer-quicklook"
        tabIndex={-1}
        onKeyDown={keepFocus}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={onTouchEnd}
      >
        <button type="button" className="vt-round vt-peek-close" onClick={onClose} aria-label="Fermer l’aperçu">
          <X aria-hidden="true" />
        </button>
        <div className="vt-peek-scroll">
          <div className="vt-peek-scene" style={sceneStyle(name, offer.aisle)}>
            <button
              type="button"
              className={`vt-peek-photo ${isZoomed ? "vt-zoomed" : ""}`}
              aria-pressed={isZoomed}
              aria-label={isZoomed ? "Réduire la photo" : "Agrandir la photo"}
              disabled={!offer.cutoutImageUrl}
              onClick={() => setZoomed(isZoomed ? null : offer.key)}
            >
              <ProductPhoto key={offer.key} item={asItem} eager />
            </button>
            {total > 1 && (
              <div className="vt-peek-steps">
                <button type="button" className="vt-round" onClick={() => go(-1)} aria-label="Offre précédente">
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span aria-live="polite">
                  {index + 1} sur {total}
                </span>
                <button type="button" className="vt-round" onClick={() => go(1)} aria-label="Offre suivante">
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="vt-peek-text">
            <p className="vt-detail-store">
              <MerchantLogo merchant={offer.merchant} />
              {validity && <span className={validity.tone === "normal" ? "" : "vt-urgent"}>{validity.text}</span>}
            </p>
            <h2>{name}</h2>
            <p className="vt-detail-line">{facts.join(", ")}</p>
            <div className="vt-detail-price">
              <Price display={offer.priceDisplay} price={offer.price} originalPrice={offer.originalPrice} />
              <p>
                {look.savings !== null && <b>{formatCAD(look.savings)} de rabais</b>}
                {(unit || each) && <span>{[unit, each].filter(Boolean).join(", ")}</span>}
                {look.scoreKnown && <span>Note {formatNote(look.score10)} sur 10</span>}
              </p>
            </div>

            {compared && comparison.label && (
              <div className={`vt-peek-versus ${comparison.verdict === "cheaper" ? "vt-best" : ""}`}>
                <b>{calmText(comparison.label)}</b>
                <span>
                  à côté de {reference.merchant}, {reference.priceDisplay}
                </span>
                {match && (
                  <details>
                    <summary>{calmText(match.levelLabel)}</summary>
                    <ul>
                      {match.reasons.map((r) => (
                        <li key={r.label}>{calmText(r.label)}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            {notes.length > 0 && (
              <ul className="vt-notes" aria-label="Conditions à connaître">
                {notes.map((n) => (
                  <li key={n.title}>
                    <n.icon aria-hidden="true" />
                    <div>
                      <b>{n.title}</b>
                      <span>{n.text}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {look.itemLoading ? (
              <p className="vt-peek-mentions" role="status">Lecture des détails de la circulaire…</p>
            ) : (
              mentions.length > 0 && <p className="vt-peek-mentions">{mentions.join(". ")}.</p>
            )}

            <div className="vt-links">
              <button type="button" className="vt-link" onClick={() => onOpenFullAnalysis(asItem)}>
                <BarChart3 aria-hidden="true" />
                Prix dans le temps et autres magasins
              </button>
              <button type="button" className="vt-link vt-fav" aria-pressed={watched} onClick={() => onToggleWatch(asItem, defaultFavoriteTarget(asItem))}>
                <Star aria-hidden="true" />
                {watched ? "Dans mes favoris" : "Ajouter à mes favoris"}
              </button>
              {storeLink && (
                <a className="vt-link" href={storeLink.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  Chercher sur le site de {offer.merchant}
                </a>
              )}
            </div>
          </div>
        </div>

        {total > 1 && (
          <div ref={strip} className="vt-peek-strip" role="group" aria-label="Autres offres comparées">
            {offers.map((o, i) => (
              <button key={o.key} type="button" aria-pressed={i === index} aria-label={`${o.merchant}, ${o.priceDisplay}`} onClick={() => onChangeIndex(i)}>
                <MerchantLogo merchant={o.merchant} />
                <b>{o.priceDisplay}</b>
              </button>
            ))}
          </div>
        )}

        <div className="vt-peek-actions">
          <button
            type="button"
            className="vt-btn"
            disabled={!look.navigable}
            data-testid="quicklook-open-in-flyer"
            onClick={() => onOpenInFlyer(offer)}
          >
            <MapPin aria-hidden="true" />
            {pageInfo ? `Voir à la page ${pageInfo.idx + 1}` : <span><span className="vt-peek-verb">Voir </span>dans la circulaire</span>}
          </button>
          <button
            type="button"
            className="vt-btn vt-primary"
            aria-pressed={inList}
            onClick={() => (inList ? onRemoveFromListByFlyerItemId(offer.id) : onAddToList(asItem))}
          >
            {inList ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {inList ? "Dans ma liste" : "Ajouter à ma liste"}
          </button>
        </div>
      </div>
    </div>
  );
}
