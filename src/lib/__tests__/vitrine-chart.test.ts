import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPriceChart, nearestPoint, pickDateLabels, sparkPath } from "../vitrine-chart";

const BOX = { width: 400, height: 220, left: 50, right: 10, top: 10, bottom: 30 };
const pt = (date: string, price: number) => ({ date, price });

test("rien à tracer : pas de courbe inventée", () => {
  assert.equal(buildPriceChart([], [4], BOX), null);
  assert.equal(buildPriceChart([pt("2026-12-01", 0), pt("2026-12-08", Number.NaN)], [], BOX), null);
  assert.equal(buildPriceChart([pt("2026-12-01", 2)], [], { ...BOX, width: 40 }), null);
});

test("un seul relevé donne un trait plat", () => {
  const g = buildPriceChart([pt("2026-12-01", 3)], [], BOX)!;
  assert.equal(g.points.length, 1);
  assert.match(g.line, /^M50\.0 [\d.]+H390\.0$/);
});

test("les dates sont espacées selon le temps réel", () => {
  const g = buildPriceChart([pt("2026-10-01", 3), pt("2026-10-08", 4), pt("2026-10-29", 3.5)], [], BOX)!;
  assert.equal(g.points[0].x, 50);
  assert.equal(g.points[2].x, 390);
  assert.ok(Math.abs(g.points[1].x - (50 + 340 / 4)) < 0.01);
});

test("dates illisibles ou identiques : écart régulier plutôt qu'une erreur", () => {
  for (const d of ["?", "2026-10-01"]) {
    const g = buildPriceChart([pt(d, 3), pt(d, 4), pt(d, 5)], [], BOX)!;
    assert.deepEqual(g.points.map((p) => p.x), [50, 220, 390]);
  }
});

test("tout reste dans le cadre, repères compris, et un prix plus haut est plus haut", () => {
  for (const [prices, extra] of [
    [[1.99, 3.97, 1.92], [3.88, 1.99]],
    [[0.44, 0.46], [null]],
    [[12, 12, 12], [undefined, 29.99]],
    [[199.99, 249.5], []],
  ] as Array<[number[], Array<number | null | undefined>]>) {
    const g = buildPriceChart(prices.map((p, i) => pt(`2026-11-0${i + 1}`, p)), extra, BOX)!;
    for (const v of [...prices, ...extra.filter((x): x is number => x != null)]) {
      const y = g.yOf(v);
      assert.ok(y >= BOX.top - 0.01 && y <= BOX.height - BOX.bottom + 0.01, `${v} sort du cadre`);
    }
    assert.ok(g.ticks.length >= 2 && g.ticks.length <= 6, `${g.ticks.length} graduations`);
    assert.ok(g.yOf(Math.max(...prices)) <= g.yOf(Math.min(...prices)));
    assert.ok(g.ticks.every((t) => t.value >= 0));
  }
});

test("courbe en escalier : le prix tient jusqu'au relevé suivant", () => {
  const g = buildPriceChart([pt("2026-10-01", 3), pt("2026-10-08", 4)], [], BOX, true)!;
  assert.match(g.line, /^M[\d.]+ [\d.]+H[\d.]+V[\d.]+$/);
});

test("le relevé le plus proche du doigt, et des dates qui ne se touchent pas", () => {
  const pts = [{ x: 0 }, { x: 20 }, { x: 60 }, { x: 95 }, { x: 100 }];
  assert.equal(nearestPoint(pts, 52), 2);
  assert.equal(nearestPoint(pts, -10), 0);
  assert.deepEqual(pickDateLabels(pts, 38), [0, 2, 4]);
  assert.deepEqual(pickDateLabels([{ x: 5 }], 38), [0]);
  assert.deepEqual(pickDateLabels([], 38), []);
  assert.deepEqual(pickDateLabels([{ x: 0 }, { x: 10 }], 38), [0]);
});

test("petite courbe : le plus cher en haut, le moins cher en bas, sans exagérer un écart de quelques cents", () => {
  assert.equal(sparkPath([]), null);
  assert.equal(sparkPath([pt("2026-12-01", 4)]), null);
  assert.equal(sparkPath([pt("2026-12-01", 4), pt("2026-12-08", 0)]), null, "un prix inconnu ne compte pas");
  const drop = sparkPath([pt("2026-12-01", 8), pt("2026-12-08", 4)]);
  assert.ok(drop?.line.startsWith("M0.0 12.0"));
  assert.deepEqual(drop?.last, { x: 100, y: 88 });
  const flat = sparkPath([pt("2026-12-01", 5), pt("2026-12-08", 5.05)]);
  assert.ok(flat && flat.last.y > 80, "5 cents de plus ne montent pas la courbe jusqu'en haut");
});
