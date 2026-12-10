"use client";

import { useState } from "react";
import { formatCAD } from "@/lib/pricing";
import type { PriceHistoryPoint } from "@/lib/types";

interface PriceChartProps {
  history: Array<PriceHistoryPoint & { rawPrice?: number }>;
  medianPrice: number | null;
  currentPrice: number | null;
  regularPrice?: number | null;
  variant?: "smooth" | "step";
  unitSuffix?: string;
  basisLabel?: string | null;
}

export function PriceChart({
  history,
  medianPrice,
  currentPrice,
  regularPrice = null,
  variant = "smooth",
  unitSuffix = "",
  basisLabel = null,
}: PriceChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!history.length) {
    return (
      <div className="h-44 flex items-center justify-center rounded-xl bg-[#F7F5F0] text-sm text-[#7F8782]">
        Aucune donnée d&apos;historique disponible pour cette période.
      </div>
    );
  }

  const width = 640;
  const height = 215;
  const padLeft = unitSuffix ? 86 : 56;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 34;

  const prices = history.map((h) => h.price);
  if (medianPrice !== null) prices.push(medianPrice);
  if (currentPrice !== null) prices.push(currentPrice);
  if (regularPrice !== null && regularPrice > 0) prices.push(regularPrice);

  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const minSpread = unitSuffix ? 0.12 : 0.6;
  const spread = Math.max(minSpread, rawMax - rawMin);
  const minVal = Math.max(0, rawMin - spread * 0.16);
  const maxVal = rawMax + spread * 0.16;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xAt = (idx: number) =>
    history.length === 1
      ? padLeft + plotW / 2
      : history.length === 2
        ? padLeft + (idx === 0 ? plotW * 0.22 : plotW * 0.78)
        : padLeft + (idx / (history.length - 1)) * plotW;

  const yAt = (val: number) => padTop + ((maxVal - val) / (maxVal - minVal || 1)) * plotH;

  const points = history.map((h, i) => ({
    ...h,
    x: xAt(i),
    y: yAt(h.price),
  }));

  // Build smooth polyline or Keepa-style horizontal-then-vertical step path
  const linePath =
    points.length === 1
      ? `M ${(padLeft + plotW * 0.15).toFixed(1)} ${points[0].y.toFixed(1)} L ${(
          padLeft +
          plotW * 0.85
        ).toFixed(1)} ${points[0].y.toFixed(1)}`
      : variant === "step"
        ? points
            .map((p, i) => {
              if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
              return `H ${p.x.toFixed(1)} V ${p.y.toFixed(1)}`;
            })
            .join(" ")
        : points
            .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(" ");

  const firstX = points.length === 1 ? padLeft + plotW * 0.15 : points[0].x;
  const lastX = points.length === 1 ? padLeft + plotW * 0.85 : points[points.length - 1].x;
  const areaPath = `${linePath} L ${lastX.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${firstX.toFixed(
    1
  )} ${(padTop + plotH).toFixed(1)} Z`;

  const yTicks = [minVal, (minVal + maxVal) / 2, maxVal];
  const xLabelStep = Math.max(1, Math.ceil(history.length / 6));

  const activePoint =
    hoveredIdx !== null && points[hoveredIdx]
      ? points[hoveredIdx]
      : points[points.length - 1];

  const strokeColor = variant === "step" ? "var(--brand-ink, #1E40AF)" : "var(--brand-ink, #114B3C)";
  const gradientId = variant === "step" ? "qcPriceAreaStep" : "qcPriceAreaSmooth";
  const formatVal = (v: number | null) => `${formatCAD(v)}${unitSuffix}`;

  const sourceBadge =
    activePoint.sourceType === "statcan_qc"
      ? {
          cls: "bg-[#E8F4F8] text-[#0E5A6F]",
          dot: "bg-[#0E5A6F]",
          label: "Statistique Canada · Moy. QC",
        }
      : activePoint.sourceType === "shelf_regular"
        ? {
            cls: "bg-[#FCECE7] text-[#B83B19]",
            dot: "bg-[#D94E28]",
            label: "Prix rég. rayon",
          }
        : activePoint.sourceType === "regular_price"
          ? {
              cls: "bg-[#FCECE7] text-[#B83B19]",
              dot: "bg-[#D94E28]",
              label: "Tarif régulier",
            }
          : activePoint.isRealSnapshot
            ? {
                cls: "bg-[#E6F2EE] text-[#114B3C]",
                dot: "bg-[#114B3C]",
                label: "Relevé CirculaireQC",
              }
            : {
                cls: "bg-[#EFEAE0] text-[#535C57]",
                dot: "bg-[#8A8F89]",
                label: "Prix observé",
              };

  const showRawPackHint = Boolean(
    unitSuffix &&
      typeof activePoint.rawPrice === "number" &&
      Number.isFinite(activePoint.rawPrice) &&
      Math.abs(activePoint.rawPrice - activePoint.price) > 0.02
  );

  return (
    <div className="relative select-none" data-testid="price-chart">
      {/* Live readout strip above SVG */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#181C1A]">
          <span className="font-semibold">{activePoint.label}</span>
          <span
            data-testid="price-chart-readout"
            className="font-mono font-bold text-sm tabular-nums"
            style={{ color: strokeColor }}
          >
            {formatVal(activePoint.price)}
          </span>
          {showRawPackHint && (
            <span className="text-[11px] font-mono text-[#7F8782]">
              ({formatCAD(activePoint.rawPrice)})
            </span>
          )}
          <span className="text-[#535C57]">· {activePoint.merchant}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {basisLabel && (
            <span
              data-testid="price-chart-basis"
              className="inline-flex items-center rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]"
            >
              Comparé {basisLabel}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${sourceBadge.cls}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${sourceBadge.dot}`} />
            {sourceBadge.label}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={
          basisLabel
            ? `Graphique d'évolution du prix (${basisLabel})`
            : "Graphique d'évolution du prix"
        }
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {yTicks.map((tick, idx) => {
          const y = yAt(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border-warm, #E5DFD3)"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#7F8782] text-[10px] font-mono"
              >
                {tick.toFixed(2).replace(".", ",")}${unitSuffix}
              </text>
            </g>
          );
        })}

        {/* Regular price reference line */}
        {regularPrice !== null && regularPrice > 0 && (
          <g>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={yAt(regularPrice)}
              y2={yAt(regularPrice)}
              stroke="#D94E28"
              strokeWidth="1.25"
              strokeDasharray="3 3"
              strokeOpacity="0.7"
            />
            <text
              x={padLeft + 4}
              y={yAt(regularPrice) - 5}
              textAnchor="start"
              className="fill-[#D94E28] text-[10px] font-semibold"
            >
              Prix rég. {formatVal(regularPrice)}
            </text>
          </g>
        )}

        {/* Median reference line */}
        {medianPrice !== null && (
          <g>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={yAt(medianPrice)}
              y2={yAt(medianPrice)}
              stroke="#B87A14"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            <text
              x={width - padRight}
              y={yAt(medianPrice) - 5}
              textAnchor="end"
              className="fill-[#B87A14] text-[10px] font-semibold"
            >
              Médiane {formatVal(medianPrice)}
            </text>
          </g>
        )}

        {/* Area fill & line */}
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinejoin={variant === "step" ? "miter" : "round"}
          strokeLinecap="round"
        />

        {/* Hover vertical hairline */}
        <line
          x1={activePoint.x}
          x2={activePoint.x}
          y1={padTop}
          y2={padTop + plotH}
          stroke={strokeColor}
          strokeOpacity="0.22"
          strokeWidth="1"
        />

        {/* Data points & hit zones */}
        {points.map((p, idx) => {
          const isLast = idx === points.length - 1;
          const isHovered = hoveredIdx === idx;
          return (
            <g key={`${p.date}-${idx}`}>
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 6 : isLast ? 5 : 4}
                fill={
                  isLast
                    ? "#D94E28"
                    : p.sourceType === "statcan_qc"
                      ? "#0E5A6F"
                      : p.sourceType === "shelf_regular"
                        ? "#D94E28"
                        : p.sourceType === "regular_price"
                          ? "#B87A14"
                          : strokeColor
                }
                stroke="var(--bg-card, #FFFFFF)"
                strokeWidth={isLast || isHovered ? 2.5 : 1.75}
              />
              {/* Invisible wide touch/hover column */}
              <rect
                x={p.x - Math.max(14, plotW / Math.max(history.length * 2, 1))}
                y={padTop}
                width={Math.max(28, plotW / Math.max(history.length, 1))}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(idx)}
              />
              {/* X-axis labels */}
              {(idx % xLabelStep === 0 || isLast) && (
                <text
                  x={p.x}
                  y={height - 8}
                  textAnchor={
                    points.length === 1
                      ? "middle"
                      : idx === 0
                        ? "start"
                        : isLast
                          ? "end"
                          : "middle"
                  }
                  className="fill-[#7F8782] text-[10px]"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
