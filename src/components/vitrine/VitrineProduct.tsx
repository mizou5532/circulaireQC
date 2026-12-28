"use client";

/**
 * Fiche produit Vitrine : la photo d'un côté, tout ce qu'il faut pour décider de l'autre. Mêmes
 * données et mêmes calculs que la fiche classique (`useProductSheet`).
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  BellRing,
  Check,
  CreditCard,
  ExternalLink,
  MapPin,
  PackageMinus,
  Plus,
  ShieldCheck,
  Snowflake,
  Sprout,
  Star,
  Tag,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { defaultFavoriteTarget, isPriceMatchEligible, isUnpricedItem } from "@/lib/item-actions";
import { formatInstantRebateLabel } from "@/lib/offer-pricing";
import { isNavigableOffer, offerPeekFromComparable, offerPeekFromFlyerItem } from "@/lib/offer-navigation";
import { detectFlyerTraps, formatCAD, formatSecondaryUnitBadge, formatUnitBadge } from "@/lib/pricing";
import { getProductSeasonality } from "@/lib/seasonality-qc";
import { getStorageAdvice } from "@/lib/storage-guide";
import type { FlyerItem, FlyerTrapWarning, WeightDisplayUnit } from "@/lib/types";
import { calmText, prettyUnitBadge, saleMention, validityLabel } from "@/lib/vitrine-format";
import { isOfferQuickLookOpen } from "../product/useQuickLook";
import { useProductSheet, type ProductSheetData, type ProductSheetProps } from "../product/useProductSheet";
import { describeOffer, MerchantLogo, Price, ProductPhoto, sceneStyle, useModalFocus } from "./parts";
import { ProductHistory, StoreOffers } from "./VitrineProductSections";

export function VitrineProduct(props: ProductSheetProps) {
  const { item, postalCode, weightUnit = "100g", isInList, isWatched } = props;
  const sheet = useProductSheet({ item, postalCode, weightUnit, isInList, isWatched });
  if (!item || !sheet || typeof document === "undefined") return null;
  return createPortal(
    <ProductPage {...props} item={item} weightUnit={weightUnit} sheet={sheet} />,
    document.fullscreenElement ?? document.body
  );
}

export type ProductPageProps = ProductSheetProps & {
  item: FlyerItem;
  weightUnit: WeightDisplayUnit;
  sheet: ProductSheetData;
};

function ProductPage(props: ProductPageProps) {
  const { item, sheet, weightUnit, priceMatchStore, onClose, onAddToList } = props;
  const [ref, keepFocus] = useModalFocus();
  useBackToClose(onClose);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || isOfferQuickLookOpen()) return;
      // Une fenêtre ouverte par-dessus (preuve Imbattable) se ferme avant la fiche.
      const open = document.querySelectorAll('[aria-modal="true"]');
      if (open[open.length - 1] === ref.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, ref]);

  const { enriched, added, watched, effectiveItemUnit, effectiveRegularPrice, cheapestOffer } = sheet;
  const offer = describeOffer(item, weightUnit);
  const validity = validityLabel(item);
  const unit = prettyUnitBadge(formatUnitBadge(effectiveItemUnit, weightUnit));
  const unit2 = prettyUnitBadge(formatSecondaryUnitBadge(effectiveItemUnit, weightUnit));
  const tags = new Set([...(item.dietaryTags ?? []), ...(enriched?.dietaryTags ?? [])]);
  const brand = enriched?.brand ?? item.brand ?? null;
  const description = calmText(enriched?.description || item.description);
  const said = `${offer.name} ${description}`.toLowerCase();
  const details = [
    offer.format && !description.toLowerCase().includes(offer.format.toLowerCase()) ? offer.format : null,
    brand && !said.includes(brand.toLowerCase()) ? brand : null,
    description,
    saleMention(item.saleStory),
    calmText(enriched?.disclaimerText),
  ].filter(Boolean);
  const discount = sheet.discountPctAbs !== null && sheet.discountPctAbs >= 10 ? Math.round(sheet.discountPctAbs) : null;
  const addLabel = added ? "Dans ma liste" : isUnpricedItem(item) ? "Ajouter comme rappel" : "Ajouter à ma liste";
  const toggleWatch = () => props.onToggleWatch(item, defaultFavoriteTarget(item));

  return (
    <div
      ref={ref}
      className="vt-product"
      role="dialog"
      aria-modal="true"
      aria-label={`Fiche produit : ${offer.name}`}
      tabIndex={-1}
      onKeyDown={keepFocus}
    >
      <div className="vt-product-in">
        <div className="vt-scene" style={sceneStyle(offer.name, item.aisle)}>
          <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer la fiche produit">
            <ArrowLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="vt-round vt-fav"
            aria-pressed={watched}
            aria-label={watched ? "Retirer de mes favoris" : "Ajouter à mes favoris"}
            onClick={toggleWatch}
          >
            <Star aria-hidden="true" />
          </button>
          <ProductPhoto item={item} eager />
        </div>

        <div className="vt-detail">
          <p className="vt-detail-store">
            <MerchantLogo merchant={item.merchant} />
            {validity && <span className={validity.tone === "normal" ? "" : "vt-urgent"}>{validity.text}</span>}
          </p>
          <h1>{offer.name}</h1>
          {details.length > 0 && <p className="vt-detail-line">{details.join(", ")}</p>}

          <div className="vt-detail-price">
            <Price display={item.priceDisplay} price={item.price} originalPrice={effectiveRegularPrice} />
            {(unit || discount !== null) && (
              <p>
                {discount !== null && <b>{discount} % de rabais</b>}
                {unit && <span>{unit2 && unit2 !== unit ? `${unit}, ou ${unit2}` : unit}</span>}
              </p>
            )}
          </div>
          {(sheet.isBestInQuebec || tags.has("halal") || tags.has("quebec")) && (
            <p className="vt-flags">
              {sheet.isBestInQuebec && (
                <span className="vt-low">
                  <TrendingDown aria-hidden="true" />
                  {cheapestOffer && item.price !== null && (cheapestOffer.price ?? 0) < item.price - 0.004 && !sheet.hasFormatDifferences
                    ? "Parmi les meilleurs prix de la semaine"
                    : "Meilleur prix de la semaine"}
                </span>
              )}
              {tags.has("halal") && <span>Halal</span>}
              {tags.has("quebec") && <span>Aliments du Québec</span>}
            </p>
          )}

          <div className="vt-detail-buttons">
            <button type="button" className="vt-btn vt-primary vt-buy-main" aria-pressed={added} onClick={() => onAddToList(item)}>
              {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {addLabel}
            </button>
            {props.onOpenInFlyer && isNavigableOffer(item) && (
              <button type="button" className="vt-btn" onClick={() => props.onOpenInFlyer?.(offerPeekFromFlyerItem(item))}>
                <MapPin aria-hidden="true" />
                Voir dans la circulaire
              </button>
            )}
          </div>

          {sheet.hasCheaperElsewhere && cheapestOffer && <CheaperElsewhere {...props} />}
          <Conditions item={item} sheet={sheet} />

          <StoreOffers {...props} />
          <ProductHistory {...props} />

          <section className="vt-detail-sec" aria-labelledby="vt-useful">
            <h2 id="vt-useful">Pour aller plus loin</h2>
            <PriceAlert {...props} />
            <Advice item={item} />
            <div className="vt-links">
              {isPriceMatchEligible(item, priceMatchStore) && (
                <button
                  type="button"
                  className="vt-link"
                  onClick={() =>
                    props.onOpenPriceMatch({
                      name: item.name,
                      merchant: item.merchant,
                      price: item.price,
                      priceDisplay: item.priceDisplay,
                      cutoutImageUrl: item.cutoutImageUrl,
                      validFrom: item.validFrom,
                      validTo: item.validTo,
                      saleStory: item.saleStory,
                      unitBadge: formatUnitBadge(effectiveItemUnit, weightUnit),
                    })
                  }
                >
                  <ShieldCheck aria-hidden="true" />
                  Préparer la preuve Imbattable pour {priceMatchStore}
                </button>
              )}
              {sheet.storeLink && (
                <a className="vt-link" href={sheet.storeLink.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  {sheet.storeLink.isDirect ? `Ce produit sur le site de ${item.merchant}` : `Chercher sur le site de ${item.merchant}`}
                </a>
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="vt-buy">
        <Price display={item.priceDisplay} />
        <button type="button" className="vt-btn vt-primary" aria-pressed={added} onClick={() => onAddToList(item)}>
          {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {addLabel}
        </button>
      </div>
    </div>
  );
}

/** Le même produit moins cher dans un autre magasin : le montant, puis les trois gestes utiles. */
function CheaperElsewhere({
  item,
  sheet,
  weightUnit,
  priceMatchStore,
  isInList,
  onPeekOffers,
  onOpenPriceMatch,
  onAddComparableToList,
}: ProductPageProps) {
  const { cheapestOffer: best, storeOffers, hasFormatDifferences, effectiveItemUnit } = sheet;
  if (!best) return null;
  const bestUnit = prettyUnitBadge(formatUnitBadge(best.unitInfo, weightUnit));
  const hereUnit = prettyUnitBadge(formatUnitBadge(effectiveItemUnit, weightUnit));
  const byUnit = hasFormatDifferences && bestUnit && hereUnit;
  const canMatch = isPriceMatchEligible(best, priceMatchStore);
  const inList = isInList(best.id);
  return (
    <div className="vt-note-box vt-cheaper">
      <TrendingDown aria-hidden="true" />
      <div>
        <b>
          {byUnit ? "Meilleur prix au format" : "Moins cher"} chez {best.merchant} : {best.priceDisplay}
        </b>
        <span>
          {byUnit
            ? `${bestUnit}${best.formatLabel ? ` (${best.formatLabel})` : ""}, contre ${hereUnit} ici.`
            : item.price !== null && best.price !== null
              ? `${formatCAD(item.price - best.price)} de moins que chez ${item.merchant}.`
              : null}
        </span>
      </div>
      <div className="vt-note-buttons">
        <button
          type="button"
          className="vt-btn"
          disabled={inList}
          onClick={() => onAddComparableToList(best, { isPriceMatch: canMatch })}
        >
          {inList ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {inList ? "Dans ma liste" : "Prendre ce prix"}
        </button>
        {onPeekOffers && (
          <button
            type="button"
            className="vt-btn"
            onClick={() => {
              const at = storeOffers.findIndex((o) => o.id === best.id && o.flyerId === best.flyerId);
              onPeekOffers(
                at >= 0 ? storeOffers.map(offerPeekFromComparable) : [offerPeekFromComparable(best)],
                Math.max(0, at),
                offerPeekFromFlyerItem(item)
              );
            }}
          >
            Voir l’offre
          </button>
        )}
        {canMatch && (
          <button
            type="button"
            className="vt-btn"
            onClick={() =>
              onOpenPriceMatch({
                name: best.name,
                merchant: best.merchant,
                price: best.price,
                priceDisplay: best.priceDisplay,
                cutoutImageUrl: best.cutoutImageUrl,
                validFrom: best.validFrom,
                validTo: best.validTo,
                saleStory: best.saleStory,
                unitBadge: formatUnitBadge(best.unitInfo, weightUnit),
              })
            }
          >
            <ShieldCheck aria-hidden="true" />
            Preuve Imbattable
          </button>
        )}
      </div>
    </div>
  );
}

/** Ce qu'il faut savoir avant d'aller en magasin : achat multiple, carte membre, limite, points, format. */
function Conditions({ item, sheet }: { item: FlyerItem; sheet: ProductSheetData }) {
  const { enriched, analytics, isRebateOnly } = sheet;
  const traps = new Map<string, FlyerTrapWarning>();
  for (const t of [...(item.trapWarnings ?? detectFlyerTraps(item)), ...(enriched?.trapWarnings ?? [])]) traps.set(t.type, t);
  const loyalty = enriched?.loyaltyInfo ?? item.loyaltyInfo;
  const shrink = enriched?.shrinkflation ?? analytics?.shrinkflation ?? item.shrinkflation;
  const notes = [
    isRebateOnly && {
      icon: Tag,
      title: formatInstantRebateLabel(item.instantRebateAmount) ?? "Rabais à la caisse",
      text: "Sur chaque paquet. Le prix total dépend du poids et n’est pas publié : compare les prix au poids des autres magasins plus bas.",
    },
    ...[...traps.values()].map((t) => ({
      icon: t.type === "member_only" ? CreditCard : TriangleAlert,
      title: calmText(t.title),
      text: calmText(t.detail),
    })),
    loyalty && {
      icon: CreditCard,
      title: `${loyalty.points.toLocaleString("fr-CA")} points ${loyalty.programLabel.replace(/^Programme /, "")}`,
      text: `Ils valent ${formatCAD(loyalty.dollarValue)}${loyalty.netPrice !== null ? ` : le produit te revient à ${formatCAD(loyalty.netPrice)}` : ""}.`,
    },
    shrink?.detected && { icon: PackageMinus, title: "Le format a rapetissé", text: calmText(shrink.message) },
  ].filter((n) => !!n);
  if (!notes.length) return null;
  return (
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
  );
}

/** Prix cible : le produit entre dans les favoris, ou garde sa place si on ne change que la cible. */
function PriceAlert({ item, sheet, onToggleWatch }: ProductPageProps) {
  const { watched, targetPriceInput, setTargetPriceInput } = sheet;
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="vt-alert"
      onSubmit={(e) => {
        e.preventDefault();
        const target = Number.parseFloat(targetPriceInput.replace(",", "."));
        onToggleWatch(item, Number.isFinite(target) && target > 0 ? target : null, { keep: true });
        setSaved(true);
      }}
    >
      <BellRing aria-hidden="true" />
      <label>
        <b>Prix qui t’intéresse</b>
        <span>{watched ? "Ce produit est dans tes favoris." : "Le produit s’ajoute à tes favoris."}</span>
        <span className="vt-money">
          <input
            inputMode="decimal"
            value={targetPriceInput.replace(".", ",")}
            placeholder="4,99"
            onChange={(e) => {
              setTargetPriceInput(e.target.value.replace(/[^\d.,]/g, ""));
              setSaved(false);
            }}
          />
          $
        </span>
      </label>
      <button type="submit" className="vt-btn">
        {saved && watched ? "Enregistré" : "Enregistrer"}
      </button>
    </form>
  );
}

function Advice({ item }: { item: FlyerItem }) {
  const season = getProductSeasonality(item.name);
  const storage = getStorageAdvice(item.name, item.aisle);
  if (!season && !storage) return null;
  const keep = storage
    ? [
        storage.fridgeDays && `Au frigo ${storage.fridgeDays}`,
        storage.freezerMonths ? `au congélateur ${storage.freezerMonths}` : !storage.freezable && "à ne pas congeler",
        storage.pantryMonths && `au garde-manger ${storage.pantryMonths}`,
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  return (
    <ul className="vt-notes">
      {season && (
        <li>
          <Sprout aria-hidden="true" />
          <div>
            <b>{calmText(season.statusLabel).replace(/ QC$/, " au Québec")}</b>
            <span>
              {calmText(season.message)} Meilleurs mois : {season.bestMonths.join(", ")}.
            </span>
          </div>
        </li>
      )}
      {storage && (
        <li>
          <Snowflake aria-hidden="true" />
          <div>
            <b>{keep ? keep.charAt(0).toUpperCase() + keep.slice(1) : "Bien le conserver"}</b>
            <span>{calmText(storage.stockUpTip)}</span>
          </div>
        </li>
      )}
    </ul>
  );
}
