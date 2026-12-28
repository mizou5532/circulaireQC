"use client";

/** Les fenêtres de Ma liste, style Vitrine : un article, une liste, l'ordre des rayons, vider, terminer. */
import { useId, useState } from "react";
import { ArrowDown, ArrowUp, ArrowRightLeft, BookOpen, CheckCircle2, Eye, EyeOff, Minus, Plus, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { describeListItem } from "@/lib/list-display";
import { countAffected, type ListResetMode } from "@/lib/list-reset";
import { isManualItem, parseMoney, summarizeTrip } from "@/lib/list-trip";
import { offerPeekFromListItem, type OfferPeek } from "@/lib/offer-navigation";
import { formatCAD } from "@/lib/pricing";
import { AISLE_ROUTE_PRESETS, computeItemNetPricing, moveAisleInOrder, reorderAisleOrder } from "@/lib/shopping-helpers";
import type { ShoppingListCollection, ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { DEFAULT_ROUTE, type ListModel } from "../list/useListModel";
import { LIST_COLORS } from "../list/list-colors";
import type { ItemCouponPatch } from "../ShoppingListView";
import { MerchantLogo, ProductPhoto, sceneStyle, VtChip, VtSelect, VtSheet } from "./parts";

const count = (n: number, word: string) => `${n}\u00a0${word}${n > 1 ? "s" : ""}`;

export function Stepper({ name, quantity, onChange }: { name: string; quantity: number; onChange: (delta: 1 | -1) => void }) {
  return (
    <span className="vt-stepper" role="group" aria-label={`Quantité : ${name}`}>
      <button type="button" onClick={() => onChange(-1)} aria-label={quantity > 1 ? `Une unité de moins : ${name}` : `Retirer ${name} de la liste`}>
        {quantity > 1 ? <Minus aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
      </button>
      <output aria-live="polite">{quantity}</output>
      <button type="button" onClick={() => onChange(1)} aria-label={`Une unité de plus : ${name}`}>
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}

/** Champ de montant : on tape « 1,50 » ou « 1.5 », il s'enregistre dès que c'est un montant. */
function MoneyField({ label, value, onCommit }: { label: string; value: number | null | undefined; onCommit: (next: number | null) => void }) {
  const [text, setText] = useState(value ? value.toFixed(2).replace(".", ",") : "");
  const bad = text.trim() !== "" && parseMoney(text) === null;
  return (
    <label className="vt-amount">
      <span>{label}</span>
      <span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={text}
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            const amount = parseMoney(e.target.value);
            if (amount !== null || e.target.value.trim() === "") onCommit(amount || null);
          }}
        />
        $
      </span>
    </label>
  );
}

export function ItemSheet({
  item,
  weightUnit,
  priceMatchStore,
  otherLists,
  onChangeQty,
  onTogglePriceMatch,
  onUpdateCoupons,
  onOpenProof,
  onOpenInFlyer,
  onPeek,
  onMove,
  onRemove,
  onClose,
}: {
  item: ShoppingListItem;
  weightUnit: WeightDisplayUnit;
  priceMatchStore: string;
  otherLists: ShoppingListCollection[];
  onChangeQty: (delta: 1 | -1) => void;
  onTogglePriceMatch: () => void;
  onUpdateCoupons: (patch: ItemCouponPatch) => void;
  onOpenProof: () => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onPeek: (offer: OfferPeek) => void;
  onMove: (listId: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const matchId = useId();
  const [couponKey, setCouponKey] = useState(0);
  const d = describeListItem(item, weightUnit);
  const pricing = computeItemNetPricing(item);
  const manual = isManualItem(item);
  const peek = offerPeekFromListItem(item);
  const eligible = !manual && isPriceMatchEligible(item, priceMatchStore);
  const facts = [d.format, d.condition, d.mention, d.unit, d.validity?.text].filter(Boolean).join(", ");
  return (
    <VtSheet title={d.name} onClose={onClose}>
      <div className="vt-item-head" style={sceneStyle(d.name, item.aisle)}>
        <span className="vt-row-photo">
          <ProductPhoto item={item} />
        </span>
        <div>
          {manual ? (
            <p>Écrit à la main, sans prix.</p>
          ) : (
            <>
              <span className="vt-price">
                {d.price ?? "Prix à vérifier"}
                {d.priceUnit && <small>{d.priceUnit}</small>}
              </span>
              <MerchantLogo merchant={item.merchant} />
              {facts && <p>{facts}</p>}
            </>
          )}
        </div>
      </div>

      <div className="vt-setting">
        <b>Quantité</b>
        <Stepper name={d.name} quantity={item.quantity} onChange={onChangeQty} />
      </div>

      {(eligible || item.isPriceMatch) && (
        <div className="vt-setting">
          <div>
            <b id={matchId}>Faire égaler le prix chez {priceMatchStore}</b>
            <p>Tu montres la preuve à la caisse.</p>
          </div>
          <button type="button" className="vt-switch" role="switch" aria-checked={item.isPriceMatch} aria-labelledby={matchId} onClick={onTogglePriceMatch}>
            <i />
          </button>
        </div>
      )}
      {item.isPriceMatch && item.price !== null && d.validity?.tone !== "over" && (
        <button type="button" className="vt-btn vt-wide" onClick={onOpenProof}>
          <ShieldCheck aria-hidden="true" />
          Voir la preuve
        </button>
      )}

      {!manual && item.price !== null && (
        <details className="vt-fold" open={pricing.hasCoupons || undefined}>
          <summary>
            Coupons et remises
            {pricing.hasCoupons && <span>{formatCAD(pricing.unitCouponStack)} de moins</span>}
          </summary>
          <div className="vt-amounts" key={couponKey}>
            <MoneyField label="Coupon" value={item.couponDiscount} onCommit={(v) => onUpdateCoupons({ couponDiscount: v })} />
            <MoneyField label="Remise d’une appli" value={item.cashbackDiscount} onCommit={(v) => onUpdateCoupons({ cashbackDiscount: v })} />
            <MoneyField label="Points" value={item.loyaltyBonusDollars} onCommit={(v) => onUpdateCoupons({ loyaltyBonusDollars: v })} />
          </div>
          <label className="vt-amount vt-amount-note">
            <span>Note</span>
            <input
              type="text"
              value={item.couponNote ?? ""}
              placeholder="Checkout 51, 2 000 points PC…"
              onChange={(e) => onUpdateCoupons({ couponNote: e.target.value || null })}
            />
          </label>
          <p className="vt-help">
            Montants par unité.{pricing.hasCoupons && ` Prix net : ${formatCAD(pricing.unitNet)} l’unité.`}
          </p>
          {pricing.hasCoupons && (
            <button
              type="button"
              className="vt-link"
              onClick={() => {
                onUpdateCoupons({ couponDiscount: null, cashbackDiscount: null, loyaltyBonusDollars: null, couponNote: null });
                setCouponKey((k) => k + 1);
              }}
            >
              Effacer les coupons
            </button>
          )}
        </details>
      )}

      {otherLists.length > 0 && (
        <details className="vt-fold">
          <summary>
            <ArrowRightLeft aria-hidden="true" />
            Déplacer vers une autre liste
          </summary>
          <div className="vt-chips vt-chips-wrap">
            {otherLists.map((l) => (
              <VtChip key={l.id} onClick={() => onMove(l.id)}>
                <i className="vt-list-dot" style={{ background: l.color }} />
                {l.name}
              </VtChip>
            ))}
          </div>
        </details>
      )}

      <div className="vt-links">
        {peek && (
          <button type="button" className="vt-link" onClick={() => onPeek(peek)}>
            <Eye aria-hidden="true" />
            Voir l’offre et l’historique du prix
          </button>
        )}
        {peek && (
          <button type="button" className="vt-link" onClick={() => onOpenInFlyer(peek)}>
            <BookOpen aria-hidden="true" />
            Voir dans la circulaire
          </button>
        )}
        <button type="button" className="vt-link vt-link-quiet" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
          Retirer de la liste
        </button>
      </div>
    </VtSheet>
  );
}

function ColorDots({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div className="vt-dots" role="group" aria-label="Couleur de la liste">
      {LIST_COLORS.map((c) => (
        <button key={c.hex} type="button" aria-label={c.name} title={c.name} aria-pressed={value === c.hex} onClick={() => onChange(c.hex)}>
          <i style={{ background: c.hex }} />
        </button>
      ))}
    </div>
  );
}

export function NewListSheet({ onCreate, onClose }: { onCreate: (name: string, color: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(LIST_COLORS[0].hex);
  return (
    <VtSheet title="Nouvelle liste" onClose={onClose}>
      <form
        className="vt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onCreate(name.trim(), color);
        }}
      >
        <label className="vt-amount vt-amount-note">
          <span>Nom</span>
          <input type="text" value={name} maxLength={40} data-autofocus placeholder="Costco, souper du 31, chalet…" onChange={(e) => setName(e.target.value)} />
        </label>
        <ColorDots value={color} onChange={setColor} />
        <button type="submit" className="vt-btn vt-primary vt-wide" disabled={!name.trim()}>
          Créer la liste
        </button>
      </form>
    </VtSheet>
  );
}

export function ManageListsSheet({
  list,
  visibleCount,
  hiddenLists,
  onUpdateMeta,
  onDelete,
  onShow,
  onClose,
}: {
  list: ShoppingListCollection;
  visibleCount: number;
  hiddenLists: ShoppingListCollection[];
  onUpdateMeta: (listId: string, patch: Partial<Pick<ShoppingListCollection, "name" | "color" | "hidden">>) => void;
  onDelete: (listId: string) => void;
  onShow: (listId: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(list.name);
  const [deleting, setDeleting] = useState<ShoppingListCollection | null>(null);
  return (
    <VtSheet title="Modifier la liste" onClose={onClose}>
      <form
        className="vt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onUpdateMeta(list.id, { name: name.trim() });
          onClose();
        }}
      >
        <label className="vt-amount vt-amount-note">
          <span>Nom</span>
          <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <ColorDots value={list.color} onChange={(color) => onUpdateMeta(list.id, { color })} />
        <button type="submit" className="vt-btn vt-primary vt-wide" disabled={!name.trim()}>
          Enregistrer
        </button>
      </form>

      {deleting ? (
        <div className="vt-note-box vt-ask" role="alert">
          <div>
            <b>Supprimer « {deleting.name} » ?</b>
            <span>{deleting.items.length > 0 ? `${deleting.items.length > 1 ? `Ses ${count(deleting.items.length, "article")} partent` : "Son article part"} avec elle. On ne pourra pas annuler.` : "Elle est vide."}</span>
          </div>
          <button type="button" className="vt-btn" onClick={() => setDeleting(null)}>
            Garder
          </button>
          <button
            type="button"
            className="vt-btn vt-warn"
            onClick={() => {
              onDelete(deleting.id);
              onClose();
            }}
          >
            Supprimer
          </button>
        </div>
      ) : (
        <div className="vt-links">
          {visibleCount > 1 && (
            <button
              type="button"
              className="vt-link"
              onClick={() => {
                onUpdateMeta(list.id, { hidden: true });
                onClose();
              }}
            >
              <EyeOff aria-hidden="true" />
              Masquer cette liste
            </button>
          )}
          <button type="button" className="vt-link vt-link-quiet" onClick={() => setDeleting(list)}>
            <Trash2 aria-hidden="true" />
            Supprimer cette liste
          </button>
        </div>
      )}

      {hiddenLists.length > 0 && !deleting && (
        <section className="vt-hidden-lists" aria-labelledby="vt-hidden-title">
          <h3 id="vt-hidden-title">Listes masquées</h3>
          <ul>
            {hiddenLists.map((l) => (
              <li key={l.id}>
                <i className="vt-list-dot" style={{ background: l.color }} />
                <span>
                  {l.name}
                  <small>{l.items.length > 0 ? count(l.items.length, "article") : "vide"}</small>
                </span>
                <button type="button" className="vt-btn" aria-label={`Afficher ${l.name}`} onClick={() => onShow(l.id)}>
                  Afficher
                </button>
                <button type="button" className="vt-round" aria-label={`Supprimer ${l.name}`} onClick={() => setDeleting(l)}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </VtSheet>
  );
}

const PRESET_NAMES: Record<string, string> = { qc_classic: "Classique", maxi_superc: "Maxi et Super C", costco: "Costco" };

export function AisleOrderSheet({ route, onClose }: { route: ListModel["route"]; onClose: () => void }) {
  const [dragged, setDragged] = useState<number | null>(null);
  return (
    <VtSheet title="L’ordre des rayons" onClose={onClose}>
      <p className="vt-help">Mets les rayons dans l’ordre où tu les traverses. « En magasin » suit ce parcours.</p>
      <div className="vt-route-tools">
        <VtSelect
          label="Magasin"
          value={route.store}
          onChange={route.setStore}
          options={[{ id: DEFAULT_ROUTE, label: "Tous les magasins" }, ...route.choices.map((s) => ({ id: s, label: s }))]}
        />
      </div>
      <div className="vt-chips vt-chips-wrap" role="group" aria-label="Parcours tout faits">
        {AISLE_ROUTE_PRESETS.map((p) => (
          <VtChip key={p.id} title={p.description} onClick={() => route.commit(p.order)}>
            {PRESET_NAMES[p.id] ?? p.label}
          </VtChip>
        ))}
      </div>
      <ol className="vt-route">
        {route.order.map((aisle, i) => (
          <li
            key={aisle}
            draggable
            className={dragged === i ? "vt-dragged" : ""}
            onDragStart={() => setDragged(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragged !== null && dragged !== i) route.commit(reorderAisleOrder(route.order, dragged, i));
              setDragged(null);
            }}
            onDragEnd={() => setDragged(null)}
          >
            <span>{i + 1}</span>
            <b>{aisle}</b>
            <button type="button" className="vt-round" disabled={i === 0} aria-label={`Monter ${aisle}`} onClick={() => route.commit(moveAisleInOrder(route.order, aisle, -1))}>
              <ArrowUp aria-hidden="true" />
            </button>
            <button
              type="button"
              className="vt-round"
              disabled={i === route.order.length - 1}
              aria-label={`Descendre ${aisle}`}
              onClick={() => route.commit(moveAisleInOrder(route.order, aisle, 1))}
            >
              <ArrowDown aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
    </VtSheet>
  );
}

const RESETS: Array<{ mode: ListResetMode; icon: typeof RotateCcw; label: string; help: string }> = [
  { mode: "uncheck", icon: RotateCcw, label: "Tout décocher", help: "Garde les articles pour refaire la même épicerie." },
  { mode: "checked", icon: CheckCircle2, label: "Retirer les articles pris", help: "Enlève ce qui est déjà dans le panier." },
  { mode: "all", icon: Trash2, label: "Vider la liste", help: "Retire tous les articles. La liste reste." },
];

export function ResetSheet({ items, onReset, onClose }: { items: ShoppingListItem[]; onReset: (mode: ListResetMode) => void; onClose: () => void }) {
  return (
    <VtSheet title="Vider la liste" onClose={onClose}>
      <div className="vt-menu-rows">
        {RESETS.map(({ mode, icon: Icon, label, help }) => {
          const n = countAffected(items, mode);
          return (
            <button key={mode} type="button" disabled={n === 0} onClick={() => onReset(mode)}>
              <Icon aria-hidden="true" />
              <span>
                <b>{label}</b>
                <small>{help}</small>
              </span>
              <span className="vt-count">{n}</span>
            </button>
          );
        })}
      </div>
      <p className="vt-help">Tu pourras annuler pendant quelques secondes.</p>
    </VtSheet>
  );
}

export function FinishSheet({ items, onFinish, onClose }: { items: ShoppingListItem[]; onFinish: (paid: number | null, keepItems: boolean) => void; onClose: () => void }) {
  const { taken, estimate, savings } = summarizeTrip(items);
  const [text, setText] = useState(estimate > 0 ? estimate.toFixed(2).replace(".", ",") : "");
  const paid = parseMoney(text);
  const bad = text.trim() !== "" && paid === null;
  const some = taken.length < items.length;
  return (
    <VtSheet title="Terminer l’épicerie" onClose={onClose}>
      <form
        className="vt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!bad) onFinish(paid, false);
        }}
      >
        <p className="vt-help">
          {some ? `${count(taken.length, "article")} sur ${items.length} dans le panier.` : `${count(taken.length, "article")}.`}
          {savings > 0 && ` Tu économises ${formatCAD(savings)}.`}
        </p>
        <label className="vt-paid">
          <span>Combien as-tu payé ?</span>
          <span>
            <input type="text" inputMode="decimal" autoComplete="off" value={text} placeholder="0,00" aria-invalid={bad} aria-describedby="vt-paid-help" onChange={(e) => setText(e.target.value)} />$
          </span>
        </label>
        <p className="vt-help" id="vt-paid-help">
          {bad ? "Écris un montant, par exemple 84,20." : estimate > 0 ? "C’est notre estimation, avant taxes. Écris plutôt le total du reçu." : "Écris le total du reçu."}
        </p>
        <button type="submit" className="vt-btn vt-primary vt-wide" disabled={bad}>
          Enregistrer dans Budget
        </button>
        <button type="button" className="vt-btn vt-wide" disabled={bad} onClick={() => onFinish(paid, true)}>
          Enregistrer et garder la liste
        </button>
        <p className="vt-help">{some ? "Les articles pris sortent de la liste. Les autres y restent." : "Les articles sortent de la liste."}</p>
      </form>
    </VtSheet>
  );
}
