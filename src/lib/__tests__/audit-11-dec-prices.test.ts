import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { classifyAisle, parseNormalizedUnit } from "../pricing";
import { analyzeProductAnatomy } from "../product-anatomy";
import { buildProductHistoryVerdict, formatHistoryVerdictDetail, savingsPercentVsBestPast } from "../price-history";
import { isStrictlyRelevantToQuery } from "../query-relevance";
import { compareOfferToReference, offerPeekFromFlyerItem } from "../offer-navigation";
import type { FlyerItem, GroceryAisle } from "../types";

/**
 * Audit du 11 déc. 2026 : prix, formats et recherches. Textes recopiés des vraies offres Flipp
 * (Maxi, Metro, Costco) de la semaine du 10 déc. 2026.
 */

const NBSP = "\u00a0";
const money = (s: string) => s.replace(/ \$/g, `${NBSP}$`);

function offer(name: string, description: string | null, price: number, aisle: GroceryAisle) {
  return { name, description, price, aisle, unitInfo: parseNormalizedUnit(price, name, description) };
}

describe("audit 11 déc. — recherches", () => {
  it("I2 : le poulet en conserve n'est pas de la poitrine de poulet", () => {
    const canned = offer("Poitrine de poulet en conserve Kirkland Signature", "6 × 354 g", 20.99, "Garde-manger");
    const cannedEn = offer("Kirkland Signature canned chicken breast", "6 x 354 g", 20.99, "Autres");
    const fresh = offer("POITRINES DE POULET", "désossées, sans peau, format club, fraîches 10,37/kg", 4.98, "Viandes & poissons");
    assert.equal(isStrictlyRelevantToQuery(canned, "poitrine de poulet"), false);
    assert.equal(isStrictlyRelevantToQuery(cannedEn, "poitrine de poulet"), false);
    assert.equal(isStrictlyRelevantToQuery(canned, "poulet"), false);
    assert.equal(isStrictlyRelevantToQuery(fresh, "poitrine de poulet"), true);
  });

  it("I2 : un paquet de 6 × 354 g compte 2,124 kg, pas un seul article", () => {
    const u = parseNormalizedUnit(20.99, "Poitrine de poulet en conserve Kirkland Signature", "6 × 354 g");
    assert.ok(u);
    assert.equal(u.quantity, 2124);
    assert.equal(u.packCount, 6);
  });

  it("I8 : « café instantané 3 en 1 ou gruau » n'est pas du café", () => {
    const combo = offer("Café instantané 3 en 1 Nescafé ou gruau Quaker", null, 4.99, "Garde-manger");
    const ground = offer("Café moulu Maxwell House", "925 g", 12.99, "Garde-manger");
    assert.equal(isStrictlyRelevantToQuery(combo, "café"), false);
    assert.equal(isStrictlyRelevantToQuery(ground, "café"), true);
  });

  it("I9 : le lait glacé n'est pas du lait", () => {
    const iceMilk = offer("Lait glacé Natrel", "1,89 L", 4.49, "Produits laitiers & œufs");
    const milk = offer("Lait 2 % Natrel", "4 L", 6.99, "Produits laitiers & œufs");
    assert.equal(isStrictlyRelevantToQuery(iceMilk, "lait"), false);
    assert.equal(isStrictlyRelevantToQuery(milk, "lait"), true);
  });
});

describe("audit 11 déc. — prix unitaires et formats", () => {
  it("I3 : « 12 × 341/355 ml » = 12 bouteilles, pas une seule de 341 ml", () => {
    const u = parseNormalizedUnit(27.99, "Bière Molson Canadian", "12 × 341/355 ml");
    assert.ok(u);
    assert.equal(u.packCount, 12);
    assert.equal(u.quantity, 4092);
    assert.equal(u.displayBadge, money("0,66–0,68 $/100ml"));
    assert.equal(u.formatSummary, "12 × 341–355 ml");
    assert.equal(u.perContainerBadge, money("2,33 $/can."));
  });

  it("I3 : Corona « 12 x 330/355 ml » et Heineken « 24 x 355 ml »", () => {
    assert.equal(parseNormalizedUnit(27.99, "Corona", "12 x 330/355 ml")?.quantity, 3960);
    assert.equal(parseNormalizedUnit(44.99, "Heineken", "24 x 355 ml")?.quantity, 8520);
  });

  it("M1 : prunes au lb OU mûres 170 g à l'unité : les deux prix, aucun $/100 g inventé", () => {
    const u = parseNormalizedUnit(
      1.99,
      "PRUNES NOIRES OU MÛRES, 170 G",
      "produit d'Italie, catégorie no 1 *1,99$/lb-4,39$/kg produit du Mexique ou des É.-U., 170 g *1,99$ ch."
    );
    assert.ok(u);
    assert.equal(u.displayBadge, money("1,99 $/lb ou 1,99 $ ch."));
    assert.equal(u.per100g, null);
    assert.equal(u.perLb, null);
  });

  it("M2 : pâte de tomates ou fèves : garde-manger, et la fourchette des deux formats", () => {
    const name = "PÂTE DE TOMATES UNICO 156 ML OU FÈVES CLARK 398 ML";
    assert.equal(classifyAisle(name), "Garde-manger");
    const u = parseNormalizedUnit(1.29, name);
    assert.ok(u);
    assert.equal(u.secondaryBadge, "format variable 156–398 ml");
  });

  it("M3 : « Festin 2 L OU Drumsticks 4 un. » n'est jamais « 4 × 500 ml »", () => {
    const a = analyzeProductAnatomy({
      name: "CRÈME GLACÉE FESTIN, 2 L OU FRIANDISES GLACÉES DRUMSTICKS, 4 UN.",
      description: "Certaines variétés",
      price: 4.99,
    });
    assert.equal(a.packCount, 1);
    assert.notEqual(a.formatSummary, "4 × 500 ml");
    assert.equal(a.totalSizeLabel, "2 L");
  });

  it("rayons : prunes aux fruits, poulet pané « babeurre » aux viandes", () => {
    assert.equal(classifyAisle("PRUNES NOIRES | BLACK PLUMS", "importées du Chili"), "Fruits & légumes");
    assert.equal(
      classifyAisle("PC Poitrines de poulet assaisonnées panées et croustillantes babeurre style maison (4)"),
      "Viandes & poissons"
    );
  });
});

describe("audit 11 déc. — « Déjà vu moins cher » (I4)", () => {
  it("un lait 4 L ne se compare pas au prix brut d'un lait sans format connu", () => {
    const verdict = buildProductHistoryVerdict({
      currentPrice: 9.19,
      currentUnitInfo: parseNormalizedUnit(9.19, "Lait 2 % Natrel", "4 L"),
      currentWeekKey: "2026-W50",
      snapshots: [{ price: 4.57, merchant_name: "Walmart", product_name: "Lait Natrel", observed_week: "2026-W48" }],
    });
    assert.notEqual(verdict.status, "cheaper_before");
  });

  it("le pourcentage « moins cher » est calculé sur le prix actuel (jamais 101 %)", () => {
    assert.equal(savingsPercentVsBestPast(101), 50);
    assert.equal(savingsPercentVsBestPast(64), 39);
    assert.equal(savingsPercentVsBestPast(5000), 98);
    assert.equal(savingsPercentVsBestPast(null), 0);
    const verdict = buildProductHistoryVerdict({
      currentPrice: 8.99,
      currentUnitInfo: parseNormalizedUnit(8.99, "POITRINES DE POULET FRAIS DÉSOSSÉES", null, "/lb"),
      currentWeekKey: "2026-W50",
      snapshots: [
        { price: 5.49, merchant_name: "Marché Richelieu", product_name: "Poitrines de poulet", observed_week: "2026-W48", per_lb: 5.49, per_100g: 1.21 },
      ],
    });
    assert.equal(verdict.status, "cheaper_before");
    const detail = formatHistoryVerdictDetail(verdict, "lb") ?? "";
    assert.match(detail, /^Déjà vu 39\u00A0% moins cher/);
  });
});

describe("audit 11 déc. — « Ailleurs cette semaine » (I5)", () => {
  it("un prix au 100 g ne se compare pas à un prix au 100 ml", () => {
    const peek = (id: number, merchant: string, price: number, name: string, description: string) =>
      offerPeekFromFlyerItem({
        id,
        flyerId: id,
        merchant,
        name,
        description,
        price,
        originalPrice: null,
        priceDisplay: "",
        aisle: "Produits laitiers & œufs",
        unitInfo: parseNormalizedUnit(price, name, description),
      } as unknown as FlyerItem);
    const reference = peek(1, "Maxi", 3.2, "Yogourt grec", "500 ml");
    const other = peek(2, "Marché Salaberry", 3.49, "Yogourt grec", "750 g");
    const cmp = compareOfferToReference({ ...other, formatDiffers: false }, reference);
    assert.equal(cmp.verdict, "unknown");
    assert.notEqual(cmp.basis, "price");
  });
});
