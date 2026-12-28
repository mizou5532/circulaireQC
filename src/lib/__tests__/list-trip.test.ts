import assert from "node:assert/strict";
import test from "node:test";
import { describeListItem } from "../list-display";
import {
  afterTrip,
  buyingStore,
  groupListItems,
  itemsAtStop,
  parseMoney,
  proofItems,
  storeBreakdown,
  summarizeTrip,
  tripBudgetEntry,
  tripQueue,
  tripStops,
} from "../list-trip";
import type { ShoppingListItem } from "../types";

const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
let n = 0;
const item = (over: Partial<ShoppingListItem> = {}): ShoppingListItem => ({
  id: `i${++n}`,
  name: "Beurre Saputo 454 g",
  merchant: "Metro",
  flyerId: 1,
  flyerItemId: n,
  price: 5,
  originalPrice: 7,
  unitBadge: null,
  quantity: 1,
  aisle: "Produits laitiers & œufs",
  checked: false,
  isPriceMatch: false,
  priceMatchTargetStore: null,
  cutoutImageUrl: null,
  validFrom: iso(-2),
  validTo: iso(3),
  saleStory: null,
  notes: null,
  createdAt: iso(-1),
  ...over,
});
const manual = (over: Partial<ShoppingListItem> = {}) =>
  item({ merchant: "Ajout manuel", price: null, originalPrice: null, validFrom: null, validTo: null, flyerId: null, flyerItemId: null, name: "Papier mouchoir", ...over });

test("un prix égalé s'achète au magasin Imbattable, un ajout manuel n'importe où", () => {
  assert.equal(buyingStore(item(), "Maxi"), "Metro");
  assert.equal(buyingStore(item({ isPriceMatch: true }), "Maxi"), "Maxi");
  assert.equal(buyingStore(manual(), "Maxi"), null);
});

test("les groupes suivent l'ordre des rayons choisi, les articles pris vont à la fin", () => {
  const a = item({ aisle: "Boissons", checked: true });
  const b = item({ aisle: "Boissons" });
  const c = item({ aisle: "Fruits & légumes" });
  const g = groupListItems([a, b, c], "aisle", { aisleOrder: ["Boissons"], priceMatchStore: "Maxi" });
  assert.deepEqual(g.map((x) => x.group), ["Boissons", "Fruits & légumes"]);
  assert.deepEqual(g[0].items.map((x) => x.id), [b.id, a.id]);
});

test("« par arrêt » range le prix égalé au magasin Imbattable ; « par magasin » garde la circulaire", () => {
  const list = [item({ merchant: "IGA", isPriceMatch: true }), item({ merchant: "Maxi" })];
  const opts = { priceMatchStore: "Maxi" };
  assert.deepEqual(groupListItems(list, "stop", opts).map((g) => [g.group, g.items.length]), [["Maxi", 2]]);
  assert.deepEqual(groupListItems(list, "store", opts).map((g) => g.group), ["IGA", "Maxi"]);
  assert.deepEqual(groupListItems(list, "pricematch", opts).map((g) => g.group), ["Circulaire IGA"]);
});

test("les arrêts comptent ce qui reste ; un article écrit à la main suit partout", () => {
  const list = [item({ merchant: "Maxi" }), item({ merchant: "Maxi", checked: true }), item({ merchant: "IGA" }), manual()];
  assert.deepEqual(tripStops(list, "Maxi"), [
    { store: "Maxi", left: 1, total: 2 },
    { store: "IGA", left: 1, total: 1 },
  ]);
  assert.equal(itemsAtStop(list, "IGA", "Maxi").length, 2);
  assert.equal(itemsAtStop(list, null, "Maxi").length, 4);
});

test("la file suit les rayons ; « Plus tard » envoie à la fin, dans l'ordre où on l'a dit", () => {
  const veg = item({ aisle: "Fruits & légumes" });
  const meat = item({ aisle: "Viandes & poissons" });
  const drink = item({ aisle: "Boissons" });
  const done = item({ aisle: "Fruits & légumes", checked: true });
  const ids = (later: string[]) => tripQueue([drink, meat, veg, done], undefined, later).map((i) => i.id);
  assert.deepEqual(ids([]), [veg.id, meat.id, drink.id]);
  assert.deepEqual(ids([veg.id]), [meat.id, drink.id, veg.id]);
  assert.deepEqual(ids([veg.id, meat.id]), [drink.id, veg.id, meat.id]);
  // Repoussé deux fois : c'est la dernière fois qui compte.
  assert.deepEqual(ids([veg.id, meat.id, veg.id]), [drink.id, meat.id, veg.id]);
});

test("preuves : seulement les prix égalés, connus et encore valides", () => {
  const ok = item({ isPriceMatch: true });
  const list = [ok, item(), item({ isPriceMatch: true, price: null }), item({ isPriceMatch: true, validFrom: iso(-9), validTo: iso(-2) })];
  assert.deepEqual(proofItems(list).map((i) => i.id), [ok.id]);
});

test("le coût par arrêt ignore les offres expirées", () => {
  const list = [item({ quantity: 2 }), item({ validFrom: iso(-9), validTo: iso(-2) }), item({ merchant: "IGA", isPriceMatch: true })];
  assert.deepEqual(storeBreakdown(list, "Maxi"), [
    { store: "Metro", count: 1, subtotal: 10 },
    { store: "Maxi (Imbattable)", count: 1, subtotal: 5 },
  ]);
});

test("montant payé : virgule, point, espaces et signe de dollar ; le reste est refusé", () => {
  assert.equal(parseMoney("84,20"), 84.2);
  assert.equal(parseMoney("84.2 $"), 84.2);
  assert.equal(parseMoney("1\u00a0084,205 $"), 1084.21);
  assert.equal(parseMoney("0"), 0);
  for (const bad of ["", "abc", "-4", "4,5,6", "12 pommes"]) assert.equal(parseMoney(bad), null, bad);
});

test("bilan : les articles pris seulement, et le montant du reçu passe avant l'estimation", () => {
  const taken = item({ checked: true, quantity: 2 });
  const left = item();
  const now = new Date("2026-12-28T15:00:00Z");
  const e = tripBudgetEntry([taken, left], "Semaine", null, now);
  assert.deepEqual([e.totalSpent, e.totalSavings, e.itemCount, e.label], [10, 4, 1, "Semaine"]);
  assert.equal(tripBudgetEntry([taken, left], "Semaine", 11.45, now).totalSpent, 11.45);
  assert.equal(tripBudgetEntry([taken, left], "Semaine", 0, now).totalSpent, 0);
  assert.deepEqual(afterTrip([taken, left]).map((i) => i.id), [left.id]);
});

test("bilan : rien de coché, toute la liste compte", () => {
  const list = [item(), item()];
  assert.equal(summarizeTrip(list).estimate, 10);
  assert.equal(afterTrip(list).length, 0);
});

test("affichage : unité du prix, condition d'achat et mention séparées", () => {
  const meat = describeListItem(item({ name: "BŒUF HACHÉ MAIGRE", price: 4.99, priceDisplay: "4,99 $/lb", unitBadge: "1,10 $/100g" }), "100g");
  assert.deepEqual([meat.name, meat.price, meat.priceUnit, meat.byWeight, meat.unit], ["Bœuf haché maigre", "4,99\u00a0$", "/lb", true, "1,10\u00a0$\u00a0/\u00a0100\u00a0g"]);
  const multi = describeListItem(item({ price: 2.5, priceDisplay: "2,50 $ ch. (2 pour 5 $)", saleStory: "2 pour 5 $ (2,50 $/unité) · FRAÎCHEUR GARANTIE" }), "100g");
  assert.match(multi.condition ?? "", /^2 pour 5\s\$$/);
  assert.equal(multi.mention, "Fraîcheur garantie");
  assert.equal(multi.byWeight, false);
});

test("affichage : sans prix, « 2 pour 1 », ancienne liste et ajout manuel", () => {
  assert.equal(describeListItem(item({ price: null, priceDisplay: "Voir en magasin" }), "100g").price, null);
  assert.match(describeListItem(item({ price: 5, priceDisplay: "2 pour 1" }), "100g").price ?? "", /^5,00\s\$$/);
  assert.match(describeListItem(item({ price: 5 }), "100g").price ?? "", /^5,00\s\$$/);
  const m = describeListItem(manual({ name: "papier 12 rouleaux" }), "100g");
  assert.deepEqual([m.name, m.price, m.validity], ["papier 12 rouleaux", null, null]);
});
