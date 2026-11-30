import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getStorageAdvice } from "../storage-guide";
import { getMonthlyQcHighlights, getProductSeasonality } from "../seasonality-qc";

describe("storage-guide.ts (#7 Quebec storage & freezing advisor)", () => {
  it("provides accurate freezing & storage tips for key Quebec grocery staples", () => {
    const chicken = getStorageAdvice("Poitrine de poulet désossée fraîche", "Viandes & poissons");
    assert.ok(chicken);
    assert.equal(chicken.freezable, true);
    assert.ok(chicken.freezerMonths?.includes("mois"));

    const butter = getStorageAdvice("Beurre salé Lactantia 454 g", "Produits laitiers & œufs");
    assert.ok(butter);
    assert.equal(butter.freezable, true);
    assert.ok(butter.stockUpTip.includes("4,99"));

    const cheddar = getStorageAdvice("Fromage cheddar fort en bloc 400 g");
    assert.ok(cheddar);
    assert.equal(cheddar.freezable, true);

    const strawberries = getStorageAdvice("Fraises du Québec 454 g", "Fruits & légumes");
    assert.ok(strawberries);
    assert.equal(strawberries.freezable, true);

    const coffee = getStorageAdvice("Café en grains Van Houtte 900 g", "Boissons");
    assert.ok(coffee);
    assert.ok(coffee.pantryMonths);

    const bread = getStorageAdvice("Pain tranché blé entier 675 g", "Boulangerie");
    assert.ok(bread);
    assert.equal(bread.freezable, true);
  });

  it("returns null cleanly for non-food items (toilet paper, detergent, Costco electronics)", () => {
    assert.equal(getStorageAdvice("Papier hygiénique Royale 24 rouleaux", "Pharmacie & maison"), null);
    assert.equal(getStorageAdvice("Détergent à lessive Tide 3 L", "Autres"), null);
    assert.equal(getStorageAdvice("Téléviseur Samsung 65 pouces 4K", "Autres"), null);
    assert.equal(getStorageAdvice("Piles Duracell AA 24 un.", "Autres"), null);
  });
});

describe("seasonality-qc.ts (#8 Quebec 12-month seasonal calendar)", () => {
  it("identifies strawberries as peak_season in July and off_season in January", () => {
    const july = getProductSeasonality("Fraises fraîches 454 g", 7);
    assert.ok(july);
    assert.equal(july.status, "peak_season");
    assert.ok(july.bestMonths.includes("Juin"));
    assert.ok(july.bestMonths.includes("Juillet"));

    const jan = getProductSeasonality("Fraises fraîches 454 g", 1);
    assert.ok(jan);
    assert.equal(jan.status, "off_season");
  });

  it("identifies Quebec apples as peak_season in September and October", () => {
    assert.equal(getProductSeasonality("Pommes McIntosh du Québec 4 lb", 9)?.status, "peak_season");
    assert.equal(getProductSeasonality("Pommes Cortland 5 lb", 10)?.status, "peak_season");
    assert.equal(getProductSeasonality("Pommes Cortland 5 lb", 6)?.status, "off_season");
  });

  it("returns 6 valid clickable seasonal highlights for every month 1..12", () => {
    for (let m = 1; m <= 12; m++) {
      const res = getMonthlyQcHighlights(m);
      assert.equal(res.month, m);
      assert.ok(res.monthName.length >= 3);
      assert.equal(res.highlights.length, 6, `Expected 6 highlights for month ${m}`);
      for (const h of res.highlights) {
        assert.ok(h.query.trim().length > 0);
        assert.ok(h.label.trim().length > 0);
      }
    }
  });
});
