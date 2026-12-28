"use client";

/**
 * Preuve Imbattable, style Vitrine : une page claire et très lisible, à tendre à la caisse. Ouverte
 * depuis Ma liste, elle passe d'une preuve à l'autre ; ailleurs, elle montre une seule offre.
 */
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { describeListItem } from "@/lib/list-display";
import { proofItems } from "@/lib/list-trip";
import { offerPeekFromListItem, type OfferPeek } from "@/lib/offer-navigation";
import { convertWeightBadgeText, formatCAD } from "@/lib/pricing";
import type { ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { calmText, displayProductName, prettyUnitBadge, proofValidity, splitPriceDisplay } from "@/lib/vitrine-format";
import { useBackToClose } from "../list/useInStore";
import type { PriceMatchProofData } from "../PriceMatchSheet";
import { MerchantLogo, ProductPhoto, useModalFocus } from "./parts";
import "../../app/vitrine-list.css";

export interface VitrineProofProps {
  proof: PriceMatchProofData;
  /** Articles de la liste ouverte : les autres preuves à montrer. */
  items: ShoppingListItem[];
  targetStore: string;
  weightUnit: WeightDisplayUnit;
  onAccepted: (item: ShoppingListItem) => void;
  onRefused: (item: ShoppingListItem) => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onClose: () => void;
}

interface Shown {
  item: ShoppingListItem | null;
  merchant: string;
  name: string;
  cutoutImageUrl: string | null;
  price: string;
  priceUnit: string | null;
  facts: string[];
  validity: string | null;
}

function fromItem(item: ShoppingListItem, weightUnit: WeightDisplayUnit): Shown {
  const d = describeListItem(item, weightUnit);
  return {
    item,
    merchant: item.merchant,
    name: d.name,
    cutoutImageUrl: item.cutoutImageUrl,
    price: d.price ?? (item.price !== null ? formatCAD(item.price) : "Voir la circulaire"),
    priceUnit: d.priceUnit,
    facts: [d.format, d.condition, d.mention, d.unit].filter((t): t is string => Boolean(t)),
    validity: proofValidity(item.validFrom, item.validTo),
  };
}
function fromProof(proof: PriceMatchProofData, weightUnit: WeightDisplayUnit): Shown {
  const p = splitPriceDisplay(proof.priceDisplay);
  return {
    item: null,
    merchant: proof.merchant,
    name: displayProductName({ name: proof.name, brand: null }),
    cutoutImageUrl: proof.cutoutImageUrl,
    price: p.main,
    priceUnit: p.unit,
    facts: [p.note, calmText(proof.saleStory), prettyUnitBadge(convertWeightBadgeText(proof.unitBadge, weightUnit))].filter((t): t is string => Boolean(t)),
    validity: proofValidity(proof.validFrom, proof.validTo),
  };
}

export function VitrineProof({ proof, items, targetStore, weightUnit, onAccepted, onRefused, onOpenInFlyer, onClose }: VitrineProofProps) {
  const [ref, keepFocus] = useModalFocus();
  useBackToClose(onClose);
  const [itemId, setItemId] = useState<string | null>(proof.listItemId ?? null);
  const waiting = proofItems(items);
  const at = waiting.findIndex((i) => i.id === itemId);
  // Article marqué pendant qu'on regarde : on reste dessus, même s'il n'est plus dans les preuves.
  const single = at < 0 ? items.find((i) => i.id === itemId) : undefined;
  const shown = at >= 0 ? fromItem(waiting[at], weightUnit) : single ? fromItem(single, weightUnit) : fromProof(proof, weightUnit);
  const many = at >= 0 && waiting.length > 1;
  const go = (step: 1 | -1) => setItemId(waiting[(at + step + waiting.length) % waiting.length].id);

  const scroller = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [itemId]);

  const answer = (accepted: boolean) => {
    const item = at >= 0 ? waiting[at] : null;
    if (!item) return onClose();
    const next = waiting.length > 1 ? waiting[(at + 1) % waiting.length] : null;
    if (accepted) onAccepted(item);
    else onRefused(item);
    // Après la dernière preuve de la rangée, retour à la liste.
    if (!next || at === waiting.length - 1) onClose();
    else setItemId(next.id);
  };

  const peek = shown.item ? offerPeekFromListItem(shown.item) : null;
  return createPortal(
    <div
      ref={ref}
      className="vt-proof"
      role="dialog"
      aria-modal="true"
      aria-label="Preuve Imbattable"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        } else if (many && (e.key === "ArrowRight" || e.key === "ArrowLeft")) go(e.key === "ArrowRight" ? 1 : -1);
        else keepFocus(e);
      }}
    >
      <div className="vt-proof-top">
        <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer la preuve">
          <X aria-hidden="true" />
        </button>
        <div>
          <h1>Preuve Imbattable</h1>
          <p>À montrer à la caisse chez {targetStore}</p>
        </div>
        {many && (
          <div className="vt-proof-nav">
            <button type="button" className="vt-round" onClick={() => go(-1)} aria-label="Preuve précédente">
              <ChevronLeft aria-hidden="true" />
            </button>
            <span aria-live="polite">
              {at + 1} sur {waiting.length}
            </span>
            <button type="button" className="vt-round" onClick={() => go(1)} aria-label="Preuve suivante">
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="vt-proof-in" ref={scroller}>
        <article className="vt-proof-card">
          <header>
            <MerchantLogo merchant={shown.merchant} />
            <span>{shown.validity ?? "Dates à vérifier dans la circulaire"}</span>
          </header>
          <div className="vt-proof-photo">
            <ProductPhoto item={{ name: shown.name, aisle: shown.item?.aisle ?? "Garde-manger", cutoutImageUrl: shown.cutoutImageUrl }} eager />
          </div>
          <span className="vt-price">
            {shown.price}
            {shown.priceUnit && <small>{shown.priceUnit}</small>}
          </span>
          <h2>{shown.name}</h2>
          {shown.facts.length > 0 && <p className="vt-proof-facts">{shown.facts.join(", ")}</p>}
          <p className="vt-proof-help">Circulaire {shown.merchant}. Prends la même marque et le même format.</p>
        </article>
        {peek && (
          <button type="button" className="vt-link" onClick={() => onOpenInFlyer(peek)}>
            <BookOpen aria-hidden="true" />
            Voir la page de la circulaire
          </button>
        )}
      </div>

      <div className="vt-proof-actions">
        {at >= 0 ? (
          <>
            <button type="button" className="vt-btn" onClick={() => answer(false)}>
              Refusé
            </button>
            <button type="button" className="vt-btn vt-primary" onClick={() => answer(true)}>
              <Check aria-hidden="true" />
              Prix égalé
            </button>
          </>
        ) : (
          <button type="button" className="vt-btn vt-primary" onClick={onClose}>
            Fermer
          </button>
        )}
      </div>
    </div>,
    document.fullscreenElement ?? document.body
  );
}
