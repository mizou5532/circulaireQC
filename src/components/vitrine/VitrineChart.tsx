"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatCAD } from "@/lib/pricing";
import type { PriceHistoryPoint } from "@/lib/types";
import { buildPriceChart, nearestPoint, pickDateLabels, type ChartBox } from "@/lib/vitrine-chart";

type Point = PriceHistoryPoint & { rawPrice?: number };

const HEIGHT = 232;

const SOURCE: Record<string, string> = {
  statcan_qc: "moyenne du Québec, Statistique Canada",
  shelf_regular: "prix régulier en rayon",
  regular_price: "prix régulier affiché",
};

/**
 * Courbe du prix. Un doigt, la souris ou les flèches du clavier promènent le repère ; la ligne du haut
 * dit la date, le prix et le magasin.
 */
export function VitrineChart({
  history,
  median,
  regular,
  current,
  unitSuffix = "",
  stepLine = false,
}: {
  history: Point[];
  median: number | null;
  regular: number | null;
  current: number | null;
  unitSuffix?: string;
  stepLine?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = history.filter((p) => Number.isFinite(p.price) && p.price > 0);
  const money = (v: number) => `${formatCAD(v)}${unitSuffix}`;
  if (!pts.length) return <p className="vt-empty">Pas encore de relevé pour cette période.</p>;

  const box: ChartBox = { width, height: HEIGHT, left: 58, right: 14, top: 22, bottom: 30 };
  const g = width ? buildPriceChart(pts, [median, regular, current], box, stepLine) : null;
  const shown = Math.min(active ?? pts.length - 1, pts.length - 1);
  const p = pts[shown];
  const right = width - box.right;

  // Repères trop proches : le nom du plus bas passe sous sa ligne.
  const lines = g
    ? ([
        ["Prix régulier", regular],
        ["Habituel", median],
      ] as const).filter((l): l is readonly [typeof l[0], number] => l[1] != null && l[1] > 0)
    : [];
  const crowded = lines.length === 2 && g ? Math.abs(g.yOf(lines[0][1]) - g.yOf(lines[1][1])) < 18 : false;
  const lowest = Math.min(...lines.map((l) => l[1]));
  const lowestAt = lines.findIndex((l) => l[1] === lowest);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (g) setActive(nearestPoint(g.points, e.clientX - e.currentTarget.getBoundingClientRect().left));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: pts.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setActive(Math.max(0, Math.min(pts.length - 1, to)));
  };

  return (
    <div className="vt-chart">
      <p className="vt-chart-read" aria-live="polite">
        <b>{money(p.price)}</b> <span>{p.label}, {p.merchant}</span>
        {p.sourceType && SOURCE[p.sourceType] && <span>{SOURCE[p.sourceType]}</span>}
        {unitSuffix && p.rawPrice != null && Math.abs(p.rawPrice - p.price) > 0.02 && (
          <span>{formatCAD(p.rawPrice)} en magasin</span>
        )}
      </p>
      <div
        ref={ref}
        className="vt-chart-box"
        style={{ height: HEIGHT }}
        tabIndex={0}
        role="group"
        aria-label={`Courbe du prix, ${pts.length} relevé${pts.length > 1 ? "s" : ""}, de ${money(Math.min(...pts.map((x) => x.price)))} à ${money(Math.max(...pts.map((x) => x.price)))}. Les flèches passent d’un relevé à l’autre.`}
        onKeyDown={onKeyDown}
      >
        {g && (
          <svg width={width} height={HEIGHT} aria-hidden="true" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setActive(null)}>
            {g.ticks.map((t) => (
              <g key={t.value}>
                <line className="vt-chart-grid" x1={box.left} x2={right} y1={t.y} y2={t.y} />
                <text x={box.left - 10} y={t.y + 4} textAnchor="end">{formatCAD(t.value)}</text>
              </g>
            ))}
            {lines.map(([name, value], i) => (
              <g key={name} className="vt-chart-ref">
                <line x1={box.left} x2={right} y1={g.yOf(value)} y2={g.yOf(value)} />
                <text x={right} y={g.yOf(value) + (crowded && i === lowestAt ? 16 : -6)} textAnchor="end">
                  {name}
                </text>
              </g>
            ))}
            <path className="vt-chart-area" d={g.area} />
            <path className="vt-chart-line" d={g.line} />
            {active !== null && (
              <line className="vt-chart-cross" x1={g.points[shown].x} x2={g.points[shown].x} y1={box.top} y2={HEIGHT - box.bottom} />
            )}
            {g.points.map((q, i) => (
              <circle key={i} cx={q.x} cy={q.y} r={i === shown ? 6.5 : 4} className={i === shown ? "vt-on" : ""} />
            ))}
            {pickDateLabels(g.points, 62).map((i) => (
              <text
                key={i}
                x={g.points[i].x}
                y={HEIGHT - 6}
                textAnchor={pts.length === 1 ? "middle" : i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"}
              >
                {pts[i].label}
              </text>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}
