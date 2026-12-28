"use client";

import type { CSSProperties } from "react";
import type { PromosAspectTab } from "../promos/usePromosModel";

export const VITRINE_AISLES: Array<{ id: PromosAspectTab; label: string; emoji: string; hue: number }> = [
  { id: "fruits_legumes", label: "Fruits et légumes", emoji: "🥬", hue: 104 },
  { id: "proteines", label: "Viandes et poissons", emoji: "🥩", hue: 12 },
  { id: "essentiels", label: "Laitiers et garde-manger", emoji: "🧀", hue: 46 },
  { id: "boissons_collations", label: "Boissons et collations", emoji: "🥤", hue: 190 },
  { id: "page1", label: "En première page", emoji: "🗞️", hue: 222 },
  { id: "fidelite_eclair", label: "Points et offres éclair", emoji: "🎁", hue: 322 },
  { id: "duel", label: "Duel des magasins", emoji: "🏆", hue: 34 },
  { id: "surprises", label: "Tout voir", emoji: "🛒", hue: 268 },
];

/** Les huit portes d'entrée des aubaines. `current` : rayon ouvert, s'il y en a un. */
export function AisleTiles({
  current,
  onSelect,
}: {
  current?: PromosAspectTab;
  onSelect: (aspect: PromosAspectTab) => void;
}) {
  return (
    <div className="vt-aisles">
      {VITRINE_AISLES.map((a) => (
        <button
          key={a.id}
          type="button"
          style={{ "--vt-h": a.hue } as CSSProperties}
          aria-pressed={current === undefined ? undefined : current === a.id}
          onClick={() => onSelect(a.id)}
        >
          <span aria-hidden="true">{a.emoji}</span>
          {a.label}
        </button>
      ))}
    </div>
  );
}
