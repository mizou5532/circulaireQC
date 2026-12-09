"use client";

import type { WeightDisplayUnit } from "@/lib/types";

interface WeightUnitToggleProps {
  value: WeightDisplayUnit;
  onChange: (next: WeightDisplayUnit) => void;
  size?: "xs" | "sm";
  showPrefix?: boolean;
}

const OPTIONS: Array<{ id: WeightDisplayUnit; label: string; title: string }> = [
  {
    id: "100g",
    label: "$/100g",
    title: "Afficher toutes les comparaisons au poids en $/100 g",
  },
  {
    id: "lb",
    label: "$/lb",
    title: "Afficher toutes les comparaisons au poids à la livre ($/lb)",
  },
];

export function WeightUnitToggle({
  value,
  onChange,
  size = "sm",
  showPrefix = false,
}: WeightUnitToggleProps) {
  const pad = size === "xs" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]";
  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {showPrefix && (
        <span className="text-[11px] font-bold text-[#7F8782] whitespace-nowrap">Unité :</span>
      )}
      <div
        className="inline-flex items-center rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-0.5 font-mono font-bold"
        role="group"
        aria-label="Unité de comparaison au poids"
        data-testid="weight-unit-toggle"
      >
        {OPTIONS.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={active}
              title={opt.title}
              className={`rounded-lg transition cursor-pointer whitespace-nowrap ${pad} ${
                active
                  ? "bg-[#114B3C] text-white shadow-2xs"
                  : "text-[#535C57] hover:text-[#181C1A]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
