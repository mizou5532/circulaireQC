import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import { filterPlannerOffers } from "../planner-engine";
import { buildStarterStaples, detectStarterPack } from "../planner-packs";
import { costAtStore, simulateTrips, tripLines } from "../planner-trips";
import type { FlyerItem, LoyaltyProgram, PlannerStapleResult } from "../types";

let nextId = 1;
function offer(merchant: string, price: number, o: { name?: string; unit?: string; netPrice?: number } = {}): FlyerItem {
  const name = o.name ?? "Beurre 454 g";
  return {
    id: nextId++,
    flyerId: 1,
    merchant,
    name,
    description: null,
    price,
    priceDisplay: formatPriceDisplay(price, null, o.unit ?? null),
    postPriceText: o.unit ?? null,
    unitInfo: parseNormalizedUnit(price, name, null, o.unit ?? null),
    loyaltyInfo: o.netPrice === undefined ? null : { program: "moi", netPrice: o.netPrice },
  } as unknown as FlyerItem;
}
function line(label: string, offers: FlyerItem[], quantity = 1): PlannerStapleResult {
  return {
    staple: { id: label, query: label, label, halalOnly: false, quantity },
    bestActive: offers[0] ?? null,
    bestPreview: null,
    timingAdvice: "neutral",
    timingMessage: "",
    alternativeOffers: offers,
  };
}
const none = new Set<LoyaltyProgram>();
const cents = (n: number) => Math.round(n * 100) / 100;

describe("Planificateur : trois façons de faire l'épicerie", () => {
  const basket = () => [
    line("beurre", [offer("IGA", 4.99), offer("Maxi", 5.49), offer("Metro", 5.99)]),
    line("lait", [offer("Metro", 3.99, { name: "Lait 2 L" }), offer("IGA", 4.49, { name: "Lait 2 L" })]),
    line("café", [offer("Super C", 9.99, { name: "Café 340 g" })]),
    line("riz", []),
  ];

  it("calcule chaque total et compte seulement les articles qui ont un prix", () => {
    const { simulations, optimalTotal } = simulateTrips(basket(), none, "Maxi");
    assert.equal(optimalTotal, 18.97); // 4,99 + 3,99 + 9,99
    const pm = simulations.find((s) => s.mode === "price_match_one_stop")!;
    assert.equal(pm.estimatedTotal, 18.97);
    assert.equal(pm.priceMatchCount, 3);
    assert.equal(pm.totalItems, 3);
    const one = simulations.find((s) => s.mode === "single_store")!;
    assert.deepEqual(one.stores, ["Super C"]);
    assert.equal(one.estimatedTotal, cents(5.89 + 4.71 + 9.99)); // beurre et lait estimés : + 18 %
    assert.equal(one.coveredItems, 1);
    assert.equal(simulations[0], pm);
  });

  it("dit où prendre chaque article, et la somme des lignes est exactement le total affiché", () => {
    const results = basket();
    const { simulations } = simulateTrips(results, none, "Maxi");
    for (const sim of simulations) {
      const lines = tripLines(results, sim, none);
      assert.equal(lines.length, 3, sim.mode);
      assert.equal(cents(lines.reduce((s, l) => s + l.cost, 0)), sim.estimatedTotal, sim.mode);
      assert.ok(lines.every((l) => sim.stores.includes(l.store)));
      assert.equal(lines.filter((l) => l.isPriceMatch).length, sim.priceMatchCount, sim.mode);
      assert.equal(lines.filter((l) => l.offer !== null).length, sim.coveredItems, sim.mode);
    }
  });

  it("garde la somme juste sur 300 paniers au hasard, et Imbattable n'est jamais le plus cher", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const stores = ["Maxi", "IGA", "Metro", "Super C", "Walmart", "Adonis", "Provigo", "Tigre Géant"];
    for (let n = 0; n < 300; n++) {
      const results = Array.from({ length: 1 + Math.floor(rnd() * 9) }, (_, i) =>
        line(
          `a${i}`,
          stores.filter(() => rnd() < 0.4).map((m) =>
            rnd() < 0.3
              ? offer(m, cents(2 + rnd() * 9), { name: "Bœuf haché", unit: "/lb" })
              : offer(m, cents(1 + rnd() * 14), { netPrice: rnd() < 0.2 ? 0.99 : undefined })
          ),
          1 + Math.floor(rnd() * 3)
        )
      );
      const loyalty = new Set<LoyaltyProgram>(rnd() < 0.5 ? ["moi"] : []);
      const { simulations, optimalTotal } = simulateTrips(results, loyalty, "Maxi");
      for (const sim of simulations) {
        const total = cents(tripLines(results, sim, loyalty).reduce((s, l) => s + l.cost, 0));
        assert.equal(total, sim.estimatedTotal, `${n} ${sim.mode}`);
        assert.ok(sim.estimatedTotal >= optimalTotal, `${n} ${sim.mode}`);
      }
    }
  });

  it("à prix égal, préfère le magasin qui a vraiment l'article en circulaire", () => {
    const r = line("lait", [offer("IGA", 5, { name: "Lait 2 L" }), offer("Metro", 5.9, { name: "Lait 2 L" })]);
    assert.deepEqual(costAtStore(r, "Maxi", none), { offer: null, cost: 5.9 });
    const [l] = tripLines([r], { mode: "two_stores", stores: ["Maxi", "Metro"] }, none);
    assert.equal(l.store, "Metro");
    assert.equal(l.offer?.merchant, "Metro");
  });

  it("déduit les points seulement avec la carte cochée", () => {
    const results = [line("beurre", [offer("Metro", 5.99, { netPrice: 4.99 })])];
    assert.equal(simulateTrips(results, none, "Maxi").loyaltySavings, 0);
    const withCard = simulateTrips(results, new Set<LoyaltyProgram>(["moi"]), "Maxi");
    assert.equal(withCard.loyaltySavings, 1);
    assert.equal(withCard.optimalTotal, 4.99);
  });

  it("ne propose rien pour un panier sans aucune offre", () => {
    assert.deepEqual(simulateTrips([line("riz", [])], none, "Maxi").simulations, []);
  });
});

describe("Planificateur : paniers de départ et bons produits", () => {
  it("ne prend pas un rehausseur ou un colorant à café pour du café", () => {
    const offers = [
      offer("Walmart", 4.97, { name: "Rehausseur de café 946 ml ou mousse froide 369 – 396 g International Delight ou beurre salé ou non salé Great Value" }),
      offer("Maxi", 3.99, { name: "Colorants à café Coffee-mate" }),
      offer("Costco", 29.99, { name: "Café protéiné à torréfaction foncée brüst" }),
      offer("Metro", 2.99, { name: "CHAMPIGNONS CAFE OU BLANC BIOLOGIQUES" }),
      offer("IGA", 8.99, { name: "Café moulu Van Houtte 340 g" }),
    ].map((o) => ({ ...o, aisle: "Garde-manger", dietaryTags: [] }) as unknown as FlyerItem);
    assert.deepEqual(filterPlannerOffers("cafe", offers, { halal: false }).map((o) => o.merchant), ["IGA"]);
  });

  it("reconnaît un panier de départ, et un panier personnel dès qu'on y touche", () => {
    const classic = buildStarterStaples("classic");
    const halal = buildStarterStaples("halal");
    assert.equal(classic.length, 10);
    assert.equal(detectStarterPack(classic), "classic");
    assert.equal(detectStarterPack([...halal].reverse()), "halal");
    assert.equal(detectStarterPack(classic.slice(1)), null);
    assert.equal(detectStarterPack([]), null);
    assert.equal(new Set([...classic, ...halal].map((s) => s.id)).size >= 10, true);
  });
});
