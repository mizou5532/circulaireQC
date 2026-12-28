/**
 * Géométrie de la courbe de prix Vitrine : positions en vrais pixels (le texte garde sa taille au
 * téléphone), dates espacées selon le temps réel, graduations rondes.
 */
export interface ChartInputPoint {
  date: string;
  price: number;
}

export interface ChartBox {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PriceChartGeometry {
  points: Array<{ x: number; y: number }>;
  ticks: Array<{ value: number; y: number }>;
  line: string;
  area: string;
  yOf: (value: number) => number;
}

/** Pas rond (0,05 ; 0,1 ; 0,25 ; 0,5 ; 1 ; 2…) pour avoir de 3 à 5 graduations. */
function niceStep(span: number): number {
  const raw = span / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) {
    const step = m * pow;
    if (step >= raw - 1e-9) return Math.max(0.05, step);
  }
  return Math.max(0.05, 10 * pow);
}

export function buildPriceChart(
  input: ChartInputPoint[],
  extra: Array<number | null | undefined>,
  box: ChartBox,
  stepLine = false
): PriceChartGeometry | null {
  const pts = input.filter((p) => Number.isFinite(p.price) && p.price > 0);
  if (!pts.length || box.width <= box.left + box.right) return null;

  const values = [...pts.map((p) => p.price), ...extra.filter((v): v is number => v != null && v > 0)];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const step = niceStep(Math.max(hi - lo, hi * 0.12, 0.15));
  let min = Math.floor(lo / step + 1e-9) * step;
  let max = Math.ceil(hi / step - 1e-9) * step;
  if (max - min < step / 2) {
    max += step;
    min = Math.max(0, min - step);
  }
  const plotW = box.width - box.left - box.right;
  const plotH = box.height - box.top - box.bottom;
  const yOf = (v: number) => box.top + ((max - v) / (max - min)) * plotH;

  const times = pts.map((p) => Date.parse(p.date));
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const timed = times.every(Number.isFinite) && t1 > t0;
  const points = pts.map((p, i) => ({
    x:
      pts.length === 1
        ? box.left + plotW / 2
        : box.left + (timed ? (times[i] - t0) / (t1 - t0) : i / (pts.length - 1)) * plotW,
    y: yOf(p.price),
  }));

  const n = (v: number) => v.toFixed(1);
  // Un seul relevé : un trait plat, pas une fausse tendance.
  const line =
    points.length === 1
      ? `M${n(box.left)} ${n(points[0].y)}H${n(box.left + plotW)}`
      : points.map((p, i) => (i === 0 ? `M${n(p.x)} ${n(p.y)}` : stepLine ? `H${n(p.x)}V${n(p.y)}` : `L${n(p.x)} ${n(p.y)}`)).join("");
  const x0 = points.length === 1 ? box.left : points[0].x;
  const x1 = points.length === 1 ? box.left + plotW : points[points.length - 1].x;
  const base = box.top + plotH;

  const ticks: PriceChartGeometry["ticks"] = [];
  for (let v = min; v <= max + step / 100; v += step) ticks.push({ value: Math.round(v * 100) / 100, y: yOf(v) });
  return { points, ticks, line, area: `${line}L${n(x1)} ${n(base)}L${n(x0)} ${n(base)}Z`, yOf };
}

/** Le relevé le plus proche du doigt ou de la souris. */
export function nearestPoint(points: Array<{ x: number }>, x: number): number {
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) best = i;
  }
  return best;
}

/** Dates écrites sous la courbe : la première, la dernière, et celles du milieu qui ont la place. */
export function pickDateLabels(points: Array<{ x: number }>, minGap: number): number[] {
  const last = points.length - 1;
  if (last <= 0) return points.length ? [0] : [];
  const kept = [0];
  for (let i = 1; i < last; i++) {
    if (points[i].x - points[kept[kept.length - 1]].x >= minGap && points[last].x - points[i].x >= minGap) kept.push(i);
  }
  if (points[last].x - points[0].x >= minGap) kept.push(last);
  return kept;
}

/** Petite courbe sans axes, dans un carré de 100 sur 100 étiré par la page. Rien sous deux relevés. */
export function sparkPath(input: ChartInputPoint[]): { line: string; area: string; last: { x: number; y: number } } | null {
  const pts = input.filter((p) => Number.isFinite(p.price) && p.price > 0);
  if (pts.length < 2) return null;
  const prices = pts.map((p) => p.price);
  const lo = Math.min(...prices);
  // Un prix qui bouge de quelques cents ne doit pas ressembler à une chute.
  const span = Math.max(Math.max(...prices) - lo, lo * 0.12, 0.01);
  const times = pts.map((p) => Date.parse(p.date));
  const from = Math.min(...times);
  const long = Math.max(...times) - from;
  const points = pts.map((p, i) => ({
    x: long > 0 ? ((times[i] - from) / long) * 100 : (i / (pts.length - 1)) * 100,
    y: 88 - ((p.price - lo) / span) * 76,
  }));
  const n = (v: number) => v.toFixed(1);
  // Courbe douce qui ne dépasse jamais un relevé : le prix ne descend pas plus bas que ce qu'on a vu.
  const line = points
    .map((p, i) => {
      if (i === 0) return `M${n(p.x)} ${n(p.y)}`;
      const mid = n((points[i - 1].x + p.x) / 2);
      return `C${mid} ${n(points[i - 1].y)} ${mid} ${n(p.y)} ${n(p.x)} ${n(p.y)}`;
    })
    .join("");
  return { line, area: `${line}L${n(points[points.length - 1].x)} 100L${n(points[0].x)} 100Z`, last: points[points.length - 1] };
}
