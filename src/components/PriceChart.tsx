"use client";

import { useState } from "react";
import { formatCAD } from "@/lib/pricing";
import type { PriceHistoryPoint } from "@/lib/types";

interface PriceChartProps {
  history: PriceHistoryPoint[];
  medianPrice: number | null;
  currentPrice: number | null;
}

export function PriceChart({ history, medianPrice, currentPrice }: PriceChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!history.length) {
    return (
      <div className="h-44 flex items-center justify-center rounded-xl bg-[#F7F5F0] text-sm text-[#7F8782]">
        Aucune donnée d&apos;historique disponible pour cette période.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padLeft = 52;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;

  const prices = history.map((h) => h.price);
  if (medianPrice !== null) prices.push(medianPrice);
  if (currentPrice !== null) prices.push(currentPrice);

  const rawMin = Math.min(...prices);
  const rawMax = Math.max(...prices);
  const spread = Math.max(0.5, rawMax - rawMin);
  const minVal = Math.max(0, rawMin - spread * 0.15);
  const maxVal = rawMax + spread * 0.15;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xAt = (idx: number) =>
    history.length === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (history.length - 1)) * plotW;

  const yAt = (val: number) => padTop + ((maxVal - val) / (maxVal - minVal || 1)) * plotH;

  const points = history.map((h, i) => ({
    ...h,
    x: xAt(i),
    y: yAt(h.price),
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padTop + plotH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const yTicks = [minVal, (minVal + maxVal) / 2, maxVal];
  const xLabelStep = Math.max(1, Math.ceil(history.length / 6));

  const activePoint =
    hoveredIdx !== null && points[hoveredIdx]
      ? points[hoveredIdx]
      : points[points.length - 1];

  return (
    <div className="relative select-none">
      {/* Live readout strip above SVG */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#181C1A]">
          <span className="font-semibold">{activePoint.label}</span>
          <span className="font-mono font-bold text-[#114B3C] text-sm tabular-nums">
            {formatCAD(activePoint.price)}
          </span>
          <span className="text-[#535C57]">chez {activePoint.merchant}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
            activePoint.isRealSnapshot
              ? "bg-[#E6F2EE] text-[#114B3C]"
              : "bg-[#EFEAE0] text-[#535C57]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              activePoint.isRealSnapshot ? "bg-[#114B3C]" : "bg-[#8A8F89]"
            }`}
          />
          {activePoint.isRealSnapshot ? "Relevé réel" : "Référence estimée QC"}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Graphique d'évolution du prix"
      >
        <defs>
          <linearGradient id="qcPriceArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#114B3C" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#114B3C" stopOpacity="0.01" />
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
                stroke="#E5DFD3"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#7F8782] text-[11px] font-mono"
              >
                {tick.toFixed(2).replace(".", ",")}$
              </text>
            </g>
          );
        })}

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
              Médiane {formatCAD(medianPrice)}
            </text>
          </g>
        )}

        {/* Area fill & line */}
        <path d={areaPath} fill="url(#qcPriceArea)" />
        <path
          d={linePath}
          fill="none"
          stroke="#114B3C"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Hover vertical hairline */}
        <line
          x1={activePoint.x}
          x2={activePoint.x}
          y1={padTop}
          y2={padTop + plotH}
          stroke="#114B3C"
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
                r={isHovered ? 6 : isLast ? 5 : p.isRealSnapshot ? 3.5 : 2.5}
                fill={isLast ? "#D94E28" : p.isRealSnapshot ? "#114B3C" : "#FFFFFF"}
                stroke={isLast ? "#FFFFFF" : "#114B3C"}
                strokeWidth={isLast || isHovered ? 2.5 : 1.75}
              />
              {/* Invisible wide touch/hover column */}
              <rect
                x={p.x - Math.max(10, plotW / Math.max(history.length * 2, 1))}
                y={padTop}
                width={Math.max(20, plotW / Math.max(history.length, 1))}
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
                  textAnchor={idx === 0 ? "start" : isLast ? "end" : "middle"}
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
