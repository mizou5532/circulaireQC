"use client";

/** Ma liste en petit, à droite des autres pages sur un grand écran : ce qu'on vient d'ajouter et le total. */
import { Check } from "lucide-react";
import { describeListItem } from "@/lib/list-display";
import { formatCAD } from "@/lib/pricing";
import { computeItemNetPricing, computeListMetrics } from "@/lib/shopping-helpers";
import type { ShoppingListCollection, WeightDisplayUnit } from "@/lib/types";
import { VtSelect } from "./parts";
import { Stepper } from "./VitrineListSheets";
import "../../app/vitrine-list.css";

export function VitrineListPanel({
  lists,
  activeListId,
  weightUnit,
  onSelectList,
  onToggleChecked,
  onChangeQty,
  onRemoveItem,
  onOpenList,
}: {
  lists: ShoppingListCollection[];
  activeListId: string;
  weightUnit: WeightDisplayUnit;
  onSelectList: (id: string) => void;
  onToggleChecked: (id: string) => void;
  onChangeQty: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onOpenList: () => void;
}) {
  const visible = lists.filter((l) => !l.hidden);
  const list = lists.find((l) => l.id === activeListId) ?? visible[0];
  if (!list) return null;
  const { netTotal, totalSavings } = computeListMetrics(list.items);
  const rows = [...list.items].sort((a, b) => Number(a.checked) - Number(b.checked));
  return (
    <section className="vt-panel" aria-label="Ma liste">
      <div className="vt-panel-head">
        {visible.length > 1 ? (
          <VtSelect label="Liste" value={list.id} onChange={onSelectList} options={visible.map((l) => ({ id: l.id, label: l.name }))} />
        ) : (
          <h2>{list.name}</h2>
        )}
        <span className="vt-price">{formatCAD(netTotal)}</span>
      </div>
      {rows.length === 0 ? (
        <p className="vt-help">Touche le + d’une offre : elle arrive ici.</p>
      ) : (
        <>
          {totalSavings > 0 && <p className="vt-help">Tu économises {formatCAD(totalSavings)}.</p>}
          <ul>
            {rows.map((it) => {
              const d = describeListItem(it, weightUnit);
              return (
                <li key={it.id} className={it.checked ? "vt-done" : ""}>
                  <button type="button" className="vt-check" role="checkbox" aria-checked={it.checked} aria-label={`${d.name} : dans le panier`} onClick={() => onToggleChecked(it.id)}>
                    <span className="vt-check-mark">
                      <Check aria-hidden="true" />
                    </span>
                  </button>
                  <div>
                    <b>{d.name}</b>
                    <small>{[d.price ? it.merchant : null, d.price ? formatCAD(computeItemNetPricing(it).lineNet) : "sans prix"].filter(Boolean).join(", ")}</small>
                  </div>
                  <Stepper name={d.name} quantity={it.quantity} onChange={(delta) => (delta < 0 && it.quantity <= 1 ? onRemoveItem(it.id) : onChangeQty(it.id, delta))} />
                </li>
              );
            })}
          </ul>
        </>
      )}
      <button type="button" className="vt-btn vt-wide" onClick={onOpenList}>
        Ouvrir ma liste
      </button>
    </section>
  );
}
