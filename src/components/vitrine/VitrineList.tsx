"use client";

/**
 * Ma liste, style Vitrine : ce qu'elle coûte, les articles par rayon ou par magasin, et l'épicerie en
 * magasin. Mêmes calculs que la vue classique (`useListModel`, `list-trip`).
 */
import { useState, type ReactNode } from "react";
import { Check, CreditCard, ListPlus, Pencil, Plus, ScanBarcode, ShieldCheck, ShoppingBasket, Ticket } from "lucide-react";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { describeListItem } from "@/lib/list-display";
import { buyingStore, isManualItem, MANUAL_MERCHANT, proofItems, type ListGroup } from "@/lib/list-trip";
import type { OfferPeek } from "@/lib/offer-navigation";
import { classifyAisle, formatCAD } from "@/lib/pricing";
import { computeItemNetPricing, computeListMetrics, isExpiredListItem } from "@/lib/shopping-helpers";
import type { ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { useListModel } from "../list/useListModel";
import type { ShoppingListViewProps } from "../ShoppingListView";
import { MerchantLogo, ProductPhoto, sceneStyle, VtChip, VtSegment } from "./parts";
import { AisleOrderSheet, FinishSheet, ItemSheet, ManageListsSheet, NewListSheet, ResetSheet, Stepper } from "./VitrineListSheets";
import { VitrineTrip } from "./VitrineTrip";
import "../../app/vitrine-list.css";

export interface VitrineListProps
  extends Omit<ShoppingListViewProps, "compact" | "onClearChecked" | "onOpenPriceMatch" | "onArchiveBasket" | "walletCardCount" | "onOpenWallet" | "onOpenScanner" | "onOpenInFlyer"> {
  weightUnit: WeightDisplayUnit;
  /** Ouvre la preuve à montrer à la caisse. */
  onOpenProof: (item: ShoppingListItem) => void;
  onOpenWallet: () => void;
  onOpenScanner: () => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onPeek: (offer: OfferPeek) => void;
  onBrowseDeals: () => void;
  /** Envoie l'épicerie dans Budget ; `keepItems` garde les articles, décochés. */
  onFinishTrip: (paid: number | null, keepItems: boolean) => void;
}

type Sheet = { kind: "item"; id: string } | { kind: "new" | "manage" | "aisles" | "reset" | "finish" };

const plural = (n: number, word: string) => `${n}\u00a0${word}${n > 1 ? "s" : ""}`;
const GROUP_KEY = "circulaireqc_list_group_v1";
type Grouping = "aisle" | "stop";

function readGrouping(): Grouping {
  try {
    return localStorage.getItem(GROUP_KEY) === "stop" ? "stop" : "aisle";
  } catch {
    return "aisle";
  }
}

/** Une seule ligne sous le titre : combien d'articles, ce qui est pris, ce qui n'est pas compté. */
function listSentence(items: ShoppingListItem[], stats: { checkedCount: number; totalSavings: number; expiredCount: number }): string {
  const taken = stats.checkedCount > 0 ? `, dont ${stats.checkedCount} déjà pris` : "";
  const saved = stats.totalSavings > 0 ? ` Tu économises ${formatCAD(stats.totalSavings)}.` : "";
  return `${plural(items.length, "article")}${taken}.${saved}`;
}

function uncountedSentence(items: ShoppingListItem[], expired: number): string | null {
  const unpriced = items.filter((i) => i.price === null).length;
  const parts = [
    unpriced > 0 ? `${plural(unpriced, "article")} sans prix` : null,
    expired > 0 ? `${plural(expired, "offre")} terminée${expired > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Pas dans le total : ${parts.join(" et ")}.` : null;
}

export function VitrineList(props: VitrineListProps) {
  const { priceMatchStore, weightUnit, customAisleOrder, aisleOrderByStore } = props;
  const model = useListModel(props, readGrouping);
  const { activeList, items, visibleLists, hiddenLists, otherLists, stats, grouped, groupBy, route } = model;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [shopping, setShopping] = useState(false);
  const [draft, setDraft] = useState("");

  const left = items.filter((i) => !i.checked);
  const taken = items.filter((i) => i.checked);
  const toPay = computeListMetrics(left).netTotal;
  const proofs = proofItems(left);
  const matchable = left.filter((i) => !isManualItem(i) && !isExpiredListItem(i) && isPriceMatchEligible(i, priceMatchStore));
  const allMatched = matchable.length > 0 && matchable.every((i) => i.isPriceMatch);
  const groups = grouped.map((g) => ({ ...g, items: g.items.filter((i) => !i.checked) })).filter((g) => g.items.length > 0);
  const stops = stats.storeBreakdown.filter((s) => s.store !== MANUAL_MERCHANT);
  const opened = sheet?.kind === "item" ? items.find((i) => i.id === sheet.id) : undefined;
  const close = () => setSheet(null);
  const uncounted = uncountedSentence(items, stats.expiredCount);

  const setGrouping = (next: Grouping) => {
    model.setGroupBy(next);
    try {
      localStorage.setItem(GROUP_KEY, next);
    } catch {
      // Le choix vaut pour cette visite seulement.
    }
  };
  const matchAll = () => {
    for (const i of matchable) if (i.isPriceMatch === allMatched) props.onTogglePriceMatch(i.id);
  };

  const title =
    items.length === 0 ? "Ta liste est vide." : stats.netTotal > 0 ? `Ta liste revient à ${formatCAD(stats.netTotal)}.` : `${plural(items.length, "article")} à prendre.`;

  const row = (it: ShoppingListItem) => (
    <ListRow
      key={it.id}
      item={it}
      weightUnit={weightUnit}
      priceMatchStore={priceMatchStore}
      underStore={groupBy === "stop" ? buyingStore(it, priceMatchStore) : null}
      onCheck={() => props.onToggleChecked(it.id)}
      onOpen={() => setSheet({ kind: "item", id: it.id })}
      onChangeQty={(delta) => (delta < 0 && it.quantity <= 1 ? props.onRemoveItem(it.id) : props.onChangeQty(it.id, delta))}
    />
  );

  return (
    <div className="vt-page vt-list" data-testid="vitrine-list">
      <div className="vt-title">
        <div>
          <h1>{title}</h1>
          <p>
            {items.length > 0 ? listSentence(items, stats) : "Touche le + d’une offre, ou écris un article ici."}
            {uncounted && ` ${uncounted}`}
          </p>
        </div>
      </div>

      <div className="vt-chips vt-list-tabs" role="group" aria-label="Mes listes">
        {visibleLists.map((l) => {
          const n = l.items.filter((i) => !i.checked).length;
          return (
            <VtChip key={l.id} pressed={l.id === activeList.id} onClick={() => props.onSelectList(l.id)}>
              <i className="vt-list-dot" style={{ background: l.color }} />
              {l.name}
              {n > 0 && (
                <span className="vt-count" title={`${n} à acheter sur ${l.items.length}`}>
                  {n}
                </span>
              )}
            </VtChip>
          );
        })}
        <VtChip onClick={() => setSheet({ kind: "manage" })}>
          <Pencil aria-hidden="true" />
          Modifier
        </VtChip>
        <VtChip onClick={() => setSheet({ kind: "new" })}>
          <ListPlus aria-hidden="true" />
          Nouvelle liste
        </VtChip>
      </div>

      <div className={`vt-bag ${items.length === 0 ? "vt-bag-empty" : ""}`}>
        <div className="vt-bag-main">
          <form
            className="vt-list-add"
            onSubmit={(e) => {
              e.preventDefault();
              const text = draft.trim();
              if (!text) return;
              props.onAddManualItem(text, classifyAisle(text));
              setDraft("");
            }}
          >
            <span className="vt-field">
              <Plus aria-hidden="true" />
              <input
                type="text"
                value={draft}
                maxLength={120}
                enterKeyHint="done"
                autoComplete="off"
                placeholder="Écrire un article"
                aria-label={`Écrire un article dans ${activeList.name}`}
                onChange={(e) => setDraft(e.target.value)}
              />
            </span>
            <button type="submit" className="vt-btn" disabled={!draft.trim()}>
              Ajouter
            </button>
          </form>

          {items.length === 0 && (
            <div className="vt-empty">
              <button type="button" className="vt-btn vt-primary" onClick={props.onBrowseDeals}>
                Voir les aubaines
              </button>
            </div>
          )}
          {items.length > 0 && left.length === 0 && (
            <p className="vt-list-over">
              <Check aria-hidden="true" />
              Tout est dans le panier.
            </p>
          )}
          {groups.map((g) => (
            <ListSection key={g.group} group={g} byStop={groupBy === "stop"}>
              {g.items.map(row)}
            </ListSection>
          ))}
          {taken.length > 0 && (
            <details className="vt-fold vt-taken" open={left.length === 0 || undefined}>
              <summary>
                Déjà dans le panier <span className="vt-count">{taken.length}</span>
              </summary>
              <ul className="vt-items">{taken.map(row)}</ul>
            </details>
          )}
        </div>

        {items.length > 0 && (
          <aside className="vt-sum" aria-label="Résumé de la liste">
            <h2>En magasin</h2>
            <dl>
              <div>
                <dt>Reste à payer</dt>
                <dd>{formatCAD(toPay)}</dd>
              </div>
              {stats.flyerSavings > 0 && (
                <div>
                  <dt>Rabais</dt>
                  <dd>{formatCAD(stats.flyerSavings)}</dd>
                </div>
              )}
              {stats.couponSavings > 0 && (
                <div>
                  <dt>Coupons</dt>
                  <dd>{formatCAD(stats.couponSavings)}</dd>
                </div>
              )}
              {proofs.length > 0 && (
                <div>
                  <dt>À faire égaler chez {priceMatchStore}</dt>
                  <dd>{proofs.length}</dd>
                </div>
              )}
              <div className="vt-sum-total">
                <dt>Total</dt>
                <dd>{formatCAD(stats.netTotal)}</dd>
              </div>
            </dl>
            <div className="vt-sum-actions">
              {left.length > 0 ? (
                <button type="button" className="vt-btn vt-primary" onClick={() => setShopping(true)}>
                  <ShoppingBasket aria-hidden="true" />
                  {taken.length > 0 ? "Continuer l’épicerie" : "Commencer l’épicerie"}
                </button>
              ) : (
                <button type="button" className="vt-btn vt-primary" onClick={() => setSheet({ kind: "finish" })}>
                  Terminer l’épicerie
                </button>
              )}
              {proofs.length > 0 && (
                <button type="button" className="vt-btn" onClick={() => props.onOpenProof(proofs[0])}>
                  <ShieldCheck aria-hidden="true" />
                  <span>
                    Preuves<span className="vt-sum-word"> Imbattable</span>
                  </span>
                </button>
              )}
              <button type="button" className="vt-btn vt-sum-half" onClick={props.onOpenScanner}>
                <ScanBarcode aria-hidden="true" />
                Scanner
              </button>
              <button type="button" className="vt-btn vt-sum-half" onClick={props.onOpenWallet}>
                <CreditCard aria-hidden="true" />
                Cartes
              </button>
            </div>

            {stops.length > 1 && (
              <div className="vt-stops">
                <h3>{plural(stops.length, "arrêt")}</h3>
                <ul>
                  {stops.map((s) => (
                    <li key={s.store}>
                      <span>{s.store.replace(/ \(Imbattable\)$/, ", prix égalés")}</span>
                      <span>{formatCAD(s.subtotal)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {matchable.length > 0 && (
              <button type="button" className="vt-link vt-match-all" onClick={matchAll}>
                {allMatched ? "Reprendre chaque article à son magasin" : `Tout faire égaler chez ${priceMatchStore}`}
              </button>
            )}

            <VtSegment
              label="Classer la liste"
              value={groupBy === "stop" ? "stop" : "aisle"}
              options={[
                { id: "aisle", label: "Par rayon" },
                { id: "stop", label: "Par magasin" },
              ]}
              onChange={setGrouping}
            />
            <div className="vt-sum-links">
              <button type="button" className="vt-link" onClick={() => setSheet({ kind: "aisles" })}>
                Ordre des rayons
              </button>
              {left.length > 0 && (
                <button type="button" className="vt-link" onClick={() => setSheet({ kind: "finish" })}>
                  Terminer l’épicerie
                </button>
              )}
              <button type="button" className="vt-link vt-link-quiet" onClick={() => setSheet({ kind: "reset" })}>
                Vider
              </button>
            </div>
          </aside>
        )}
      </div>

      {opened && (
        <ItemSheet
          key={opened.id}
          item={opened}
          weightUnit={weightUnit}
          priceMatchStore={priceMatchStore}
          otherLists={otherLists}
          onChangeQty={(delta) => {
            if (delta < 0 && opened.quantity <= 1) {
              close();
              props.onRemoveItem(opened.id);
            } else props.onChangeQty(opened.id, delta);
          }}
          onTogglePriceMatch={() => props.onTogglePriceMatch(opened.id)}
          onUpdateCoupons={(patch) => props.onUpdateItemCoupons?.(opened.id, patch)}
          onOpenProof={() => {
            close();
            props.onOpenProof(opened);
          }}
          onOpenInFlyer={(offer) => {
            close();
            props.onOpenInFlyer(offer);
          }}
          onPeek={(offer) => {
            close();
            props.onPeek(offer);
          }}
          onMove={(listId) => {
            close();
            props.onMoveItemToList(opened.id, listId);
          }}
          onRemove={() => {
            close();
            props.onRemoveItem(opened.id);
          }}
          onClose={close}
        />
      )}
      {sheet?.kind === "new" && (
        <NewListSheet
          onClose={close}
          onCreate={(name, color) => {
            close();
            props.onCreateList(name, color);
          }}
        />
      )}
      {sheet?.kind === "manage" && (
        <ManageListsSheet
          key={activeList.id}
          list={activeList}
          visibleCount={visibleLists.length}
          hiddenLists={hiddenLists}
          onUpdateMeta={props.onUpdateListMeta}
          onDelete={props.onDeleteList}
          onShow={(id) => {
            close();
            props.onUpdateListMeta(id, { hidden: false });
            props.onSelectList(id);
          }}
          onClose={close}
        />
      )}
      {sheet?.kind === "aisles" && <AisleOrderSheet route={route} onClose={close} />}
      {sheet?.kind === "reset" && (
        <ResetSheet
          items={items}
          onReset={(mode) => {
            close();
            props.onResetList?.(mode);
          }}
          onClose={close}
        />
      )}
      {shopping && (
        <VitrineTrip
          items={items}
          priceMatchStore={priceMatchStore}
          weightUnit={weightUnit}
          customAisleOrder={customAisleOrder}
          aisleOrderByStore={aisleOrderByStore}
          onToggleChecked={props.onToggleChecked}
          onOpenProof={props.onOpenProof}
          onOpenWallet={props.onOpenWallet}
          onFinish={() => setSheet({ kind: "finish" })}
          onClose={() => setShopping(false)}
        />
      )}
      {sheet?.kind === "finish" && (
        <FinishSheet
          items={items}
          onFinish={(paid, keepItems) => {
            close();
            setShopping(false);
            props.onFinishTrip(paid, keepItems);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}

function ListSection({ group, byStop, children }: { group: ListGroup; byStop: boolean; children: ReactNode }) {
  const total = computeListMetrics(group.items).netTotal;
  const manual = group.group === MANUAL_MERCHANT;
  return (
    <section className="vt-list-group" aria-label={manual ? "Sans magasin" : group.group}>
      <div className="vt-list-head">
        <h2>{byStop && !manual ? <MerchantLogo merchant={group.group} /> : manual ? "Sans magasin" : group.group}</h2>
        {total > 0 && <span>{formatCAD(total)}</span>}
      </div>
      <ul className="vt-items">{children}</ul>
    </section>
  );
}

function ListRow({
  item,
  weightUnit,
  priceMatchStore,
  underStore,
  onCheck,
  onOpen,
  onChangeQty,
}: {
  item: ShoppingListItem;
  weightUnit: WeightDisplayUnit;
  priceMatchStore: string;
  /** Magasin déjà écrit au-dessus de la rangée. */
  underStore: string | null;
  onCheck: () => void;
  onOpen: () => void;
  onChangeQty: (delta: 1 | -1) => void;
}) {
  const d = describeListItem(item, weightUnit);
  const pricing = computeItemNetPricing(item);
  const manual = isManualItem(item);
  const over = d.validity?.tone === "over";
  /** Une seule unité sans coupon : le prix comme à la circulaire. Sinon, le total de la ligne. */
  const asWritten = item.quantity === 1 && !pricing.hasCoupons;
  const alert = over ? "Offre terminée" : d.validity && d.validity.tone !== "normal" ? d.validity.text : null;
  return (
    <li className={`vt-item ${item.checked ? "vt-done" : ""}`} style={sceneStyle(d.name, item.aisle)}>
      <button type="button" className="vt-check" role="checkbox" aria-checked={item.checked} aria-label={`${d.name} : dans le panier`} onClick={onCheck}>
        <span className="vt-check-mark">
          <Check aria-hidden="true" />
        </span>
      </button>
      <button type="button" className="vt-row-open" onClick={onOpen} aria-label={`Modifier ${d.name}`}>
        <span className="vt-row-photo">
          <ProductPhoto item={item} />
        </span>
        <span className="vt-item-text">
          <b>{d.name}</b>
          {!manual && (
            <small>
              {[item.merchant === underStore ? null : item.merchant, d.condition ?? d.format, d.unit].filter(Boolean).join(", ")}
            </small>
          )}
          {(alert || item.isPriceMatch || pricing.hasCoupons) && (
            <small className="vt-item-marks">
              {alert && <span className="vt-urgent">{alert}</span>}
              {item.isPriceMatch && !over && (
                <span className="vt-low">
                  <ShieldCheck aria-hidden="true" />À faire égaler chez {priceMatchStore}
                </span>
              )}
              {pricing.hasCoupons && (
                <span className="vt-low">
                  <Ticket aria-hidden="true" />
                  {formatCAD(pricing.unitCouponStack)} de coupon
                </span>
              )}
            </small>
          )}
        </span>
        {!manual && (
          <span className={`vt-price ${over ? "vt-price-over" : ""} ${d.price ? "" : "vt-price-text"}`}>
            {!d.price ? "À vérifier" : asWritten ? d.price : formatCAD(pricing.lineNet)}
            {asWritten && d.priceUnit && <small>{d.priceUnit}</small>}
          </span>
        )}
      </button>
      <Stepper name={d.name} quantity={item.quantity} onChange={onChangeQty} />
    </li>
  );
}
