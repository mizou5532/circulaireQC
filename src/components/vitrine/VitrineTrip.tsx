"use client";

/**
 * « En magasin », style Vitrine : plein écran, un produit à la fois dans l'ordre des rayons, ou toute
 * la liste à cocher. Tout se passe sur l'appareil : rien ici n'a besoin du réseau.
 */
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CreditCard, List, ShieldCheck, Square, Undo2, X } from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { describeListItem } from "@/lib/list-display";
import { groupListItems, isManualItem, itemsAtStop, proofItems, summarizeTrip, tripQueue, tripStops } from "@/lib/list-trip";
import { formatCAD } from "@/lib/pricing";
import { computeItemNetPricing } from "@/lib/shopping-helpers";
import type { GroceryAisle, ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { useScreenAwake } from "../list/useInStore";
import { MerchantLogo, ProductPhoto, sceneStyle, useModalFocus, VtChip } from "./parts";
import "../../app/vitrine-list.css";

export interface VitrineTripProps {
  items: ShoppingListItem[];
  priceMatchStore: string;
  weightUnit: WeightDisplayUnit;
  customAisleOrder?: GroceryAisle[];
  aisleOrderByStore?: Record<string, GroceryAisle[]>;
  onToggleChecked: (id: string) => void;
  onOpenProof: (item: ShoppingListItem) => void;
  onOpenWallet: () => void;
  onFinish: () => void;
  onClose: () => void;
}

const VIEW_KEY = "circulaireqc_trip_view_v1";
type TripView = "one" | "all";

function readView(): TripView {
  try {
    return localStorage.getItem(VIEW_KEY) === "all" ? "all" : "one";
  } catch {
    return "one";
  }
}

const AISLE_SCENE: Pick<ShoppingListItem, "name" | "aisle"> = { name: "", aisle: "Garde-manger" };

export function VitrineTrip({
  items,
  priceMatchStore,
  weightUnit,
  customAisleOrder,
  aisleOrderByStore,
  onToggleChecked,
  onOpenProof,
  onOpenWallet,
  onFinish,
  onClose,
}: VitrineTripProps) {
  const [ref, keepFocus] = useModalFocus();
  const [view, setView] = useState<TripView>(readView);
  const [stop, setStop] = useState<string | null>(null);
  const [later, setLater] = useState<string[]>([]);
  const [taken, setTaken] = useState<string[]>([]);
  useScreenAwake();
  useBackToClose(onClose);

  const stops = useMemo(() => tripStops(items, priceMatchStore), [items, priceMatchStore]);
  const at = stops.some((s) => s.store === stop) ? stop : null;
  const here = useMemo(() => itemsAtStop(items, at, priceMatchStore), [items, at, priceMatchStore]);
  // Un seul arrêt : son propre ordre de rayons sert même sans l'avoir choisi.
  const routeStore = at ?? (stops.length === 1 ? stops[0].store : null);
  const order = (routeStore && aisleOrderByStore?.[routeStore]) || customAisleOrder;
  const queue = useMemo(() => tripQueue(here, order, later), [here, order, later]);
  const groups = useMemo(() => groupListItems(here, "aisle", { aisleOrder: order, priceMatchStore }), [here, order, priceMatchStore]);
  const current = queue[0] ?? null;
  const done = here.length - queue.length;
  const nextStop = queue.length === 0 ? stops.find((s) => s.left > 0) : undefined;

  const chooseView = (next: TripView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Le choix vaut pour cette fois seulement.
    }
  };
  const lastTap = useRef(0);
  const take = (item: ShoppingListItem) => {
    if (!item.checked) setTaken((t) => [...t, item.id]);
    onToggleChecked(item.id);
  };
  const lastTaken = [...taken].reverse().find((id) => items.some((i) => i.id === id && i.checked));
  const undoLast = () => {
    if (!lastTaken) return;
    setTaken((t) => t.filter((id) => id !== lastTaken));
    setLater((l) => l.filter((id) => id !== lastTaken));
    onToggleChecked(lastTaken);
  };

  const scene = view === "one" && current ? current : AISLE_SCENE;
  return createPortal(
    <div
      ref={ref}
      className="vt-trip"
      data-view={view}
      role="dialog"
      aria-modal="true"
      aria-label="En magasin"
      tabIndex={-1}
      style={sceneStyle(scene.name, scene.aisle)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        } else keepFocus(e);
      }}
    >
      <div className="vt-trip-top">
        <button type="button" className="vt-trip-round" onClick={onClose} aria-label="Quitter le mode en magasin">
          <X aria-hidden="true" />
        </button>
        <div className="vt-trip-bar" role="img" aria-label={`${done} sur ${here.length} dans le panier`}>
          {here.length <= 24 ? (
            here.map((it, i) => <i key={it.id} className={i < done ? "vt-on" : ""} />)
          ) : (
            <i className="vt-on" style={{ flex: "none", width: `${(done / here.length) * 100}%` }} />
          )}
        </div>
        <b aria-live="polite">{queue.length > 0 ? `${queue.length} restant${queue.length > 1 ? "s" : ""}` : "Terminé"}</b>
        <button
          type="button"
          className="vt-trip-round"
          onClick={() => chooseView(view === "one" ? "all" : "one")}
          aria-label={view === "one" ? "Voir toute la liste" : "Voir un produit à la fois"}
          title={view === "one" ? "Voir toute la liste" : "Voir un produit à la fois"}
        >
          {view === "one" ? <List aria-hidden="true" /> : <Square aria-hidden="true" />}
        </button>
      </div>

      {stops.length > 1 && (
        <div className="vt-trip-stops" role="group" aria-label="Où es-tu ?">
          <VtChip pressed={at === null} onClick={() => setStop(null)}>
            Tout
          </VtChip>
          {stops.map((s) => (
            <VtChip key={s.store} pressed={at === s.store} onClick={() => setStop(s.store)}>
              {s.store}
              {s.left > 0 ? <span className="vt-count">{s.left}</span> : <Check aria-label="terminé" />}
            </VtChip>
          ))}
        </div>
      )}

      {queue.length === 0 && view === "one" ? (
        <TripDone
          items={items}
          store={at}
          nextStop={nextStop}
          onNextStop={(s) => setStop(s)}
          onOpenProof={onOpenProof}
          onOpenWallet={onOpenWallet}
          onFinish={onFinish}
          onUndo={lastTaken ? undoLast : undefined}
        />
      ) : view === "one" && current ? (
        <OneItem
          item={current}
          weightUnit={weightUnit}
          priceMatchStore={priceMatchStore}
          isLast={queue.length === 1}
          onTake={() => {
            // Un double toucher ne prend pas aussi le produit suivant.
            const now = Date.now();
            if (now - lastTap.current < 250) return;
            lastTap.current = now;
            take(current);
          }}
          onLater={() => setLater((l) => [...l, current.id])}
          onOpenProof={() => onOpenProof(current)}
          onUndo={lastTaken ? undoLast : undefined}
        />
      ) : (
        <>
          <div className="vt-trip-list">
            {groups.map((g) => (
              <section key={g.group} aria-label={g.group}>
                <h2>{g.group}</h2>
                <ul>
                  {g.items.map((it) => (
                    <TripRow key={it.id} item={it} weightUnit={weightUnit} priceMatchStore={priceMatchStore} onToggle={() => take(it)} onOpenProof={() => onOpenProof(it)} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="vt-trip-actions">
            <button type="button" className="vt-btn vt-trip-soft" onClick={onOpenWallet}>
              <CreditCard aria-hidden="true" />
              Cartes
            </button>
            <button type="button" className="vt-btn vt-primary" onClick={onFinish}>
              Terminer l’épicerie
            </button>
          </div>
        </>
      )}
    </div>,
    document.fullscreenElement ?? document.body
  );
}

function OneItem({
  item,
  weightUnit,
  priceMatchStore,
  isLast,
  onTake,
  onLater,
  onOpenProof,
  onUndo,
}: {
  item: ShoppingListItem;
  weightUnit: WeightDisplayUnit;
  priceMatchStore: string;
  isLast: boolean;
  onTake: () => void;
  onLater: () => void;
  onOpenProof: () => void;
  onUndo?: () => void;
}) {
  const d = describeListItem(item, weightUnit);
  const manual = isManualItem(item);
  const facts = [d.format, d.unit].filter(Boolean).join(", ");
  const over = d.validity?.tone === "over";
  return (
    <>
      <div className="vt-trip-one">
        <p className="vt-trip-aisle">{item.aisle}</p>
        <div className="vt-trip-photo" key={item.id}>
          <ProductPhoto item={item} eager />
        </div>
        <h1 aria-live="polite">
          {item.quantity > 1 && <span className="vt-trip-qty">{item.quantity} × </span>}
          {d.name}
        </h1>
        {facts && <p className="vt-trip-facts">{facts}</p>}
        <div className="vt-trip-price">
          {d.price ? (
            <span className="vt-price">
              {d.price}
              {d.priceUnit && <small>{d.priceUnit}</small>}
            </span>
          ) : (
            !manual && <span className="vt-price vt-price-text">Prix à vérifier</span>
          )}
          {!manual && <MerchantLogo merchant={item.merchant} />}
        </div>
        {(d.condition || over || d.validity?.tone === "soon") && (
          <p className="vt-trip-warn">
            {over ? "Offre terminée : vérifie le prix." : [d.condition, d.validity?.tone === "soon" ? d.validity.text : null].filter(Boolean).join(", ")}
          </p>
        )}
      </div>
      <div className="vt-trip-extra">
        {item.isPriceMatch && item.price !== null && !over && (
          <button type="button" className="vt-chip vt-trip-soft" onClick={onOpenProof}>
            <ShieldCheck aria-hidden="true" />
            Preuve pour {priceMatchStore}
          </button>
        )}
        {onUndo && (
          <button type="button" className="vt-chip vt-trip-soft" onClick={onUndo}>
            <Undo2 aria-hidden="true" />
            Précédent
          </button>
        )}
      </div>
      <div className="vt-trip-actions">
        <button type="button" className="vt-btn vt-trip-soft" onClick={onLater} disabled={isLast}>
          Plus tard
        </button>
        <button type="button" className="vt-btn vt-primary" onClick={onTake}>
          <Check aria-hidden="true" />
          Dans le panier
        </button>
      </div>
    </>
  );
}

function TripRow({
  item,
  weightUnit,
  priceMatchStore,
  onToggle,
  onOpenProof,
}: {
  item: ShoppingListItem;
  weightUnit: WeightDisplayUnit;
  priceMatchStore: string;
  onToggle: () => void;
  onOpenProof: () => void;
}) {
  const d = describeListItem(item, weightUnit);
  const showProof = item.isPriceMatch && item.price !== null && d.validity?.tone !== "over";
  return (
    <li className={item.checked ? "vt-done" : ""}>
      <button type="button" className="vt-trip-check" role="checkbox" aria-checked={item.checked} onClick={onToggle}>
        <span className="vt-check-mark">
          <Check aria-hidden="true" />
        </span>
        <span className="vt-trip-name">
          <b>
            {item.quantity > 1 && `${item.quantity} × `}
            {d.name}
          </b>
          <small>
            {[isManualItem(item) ? null : item.merchant, d.condition ?? d.format, d.validity?.tone === "over" ? "offre terminée" : null]
              .filter(Boolean)
              .join(", ")}
          </small>
        </span>
        {d.price && (
          <span className="vt-price">
            {d.price}
            {d.priceUnit && <small>{d.priceUnit}</small>}
          </span>
        )}
      </button>
      {showProof && (
        <button type="button" className="vt-trip-round" onClick={onOpenProof} aria-label={`Preuve pour ${priceMatchStore} : ${d.name}`}>
          <ShieldCheck aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function TripDone({
  items,
  store,
  nextStop,
  onNextStop,
  onOpenProof,
  onOpenWallet,
  onFinish,
  onUndo,
}: {
  items: ShoppingListItem[];
  store: string | null;
  nextStop?: { store: string; left: number };
  onNextStop: (store: string) => void;
  onOpenProof: (item: ShoppingListItem) => void;
  onOpenWallet: () => void;
  onFinish: () => void;
  onUndo?: () => void;
}) {
  const { estimate, savings } = summarizeTrip(items);
  const proofs = proofItems(items);
  const byWeight = items.some((i) => i.checked && computeItemNetPricing(i).lineNet > 0 && /\/\s?(lb|kg|100)/.test(i.priceDisplay ?? ""));
  return (
    <>
      <div className="vt-trip-one">
        <span className="vt-trip-tick">
          <Check aria-hidden="true" />
        </span>
        <h1>{nextStop && store ? `C’est tout chez ${store}.` : "Tout est dans le panier."}</h1>
        {estimate > 0 && (
          <p className="vt-trip-facts">
            Total estimé : <b>{formatCAD(estimate)}</b>, avant taxes{byWeight ? " et pesée" : ""}.{savings > 0 && ` Tu économises ${formatCAD(savings)}.`}
          </p>
        )}
      </div>
      <div className="vt-trip-extra">
        {proofs.length > 0 && (
          <button type="button" className="vt-chip vt-trip-soft" onClick={() => onOpenProof(proofs[0])}>
            <ShieldCheck aria-hidden="true" />
            {proofs.length > 1 ? `Montrer mes ${proofs.length} preuves` : "Montrer ma preuve"}
          </button>
        )}
        <button type="button" className="vt-chip vt-trip-soft" onClick={onOpenWallet}>
          <CreditCard aria-hidden="true" />
          Mes cartes
        </button>
        {onUndo && (
          <button type="button" className="vt-chip vt-trip-soft" onClick={onUndo}>
            <Undo2 aria-hidden="true" />
            Précédent
          </button>
        )}
      </div>
      <div className={`vt-trip-actions ${nextStop ? "" : "vt-single"}`}>
        {nextStop && (
          <button type="button" className="vt-btn vt-trip-soft" onClick={onFinish}>
            Terminer
          </button>
        )}
        {nextStop ? (
          <button type="button" className="vt-btn vt-primary" onClick={() => onNextStop(nextStop.store)}>
            Continuer chez {nextStop.store} ({nextStop.left})
          </button>
        ) : (
          <button type="button" className="vt-btn vt-primary" onClick={onFinish}>
            Terminer l’épicerie
          </button>
        )}
      </div>
    </>
  );
}
