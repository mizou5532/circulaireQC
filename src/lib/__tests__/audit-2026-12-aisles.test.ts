// Audit déc. 2026 (§5.4) — Rayons absurdes : crème cosmétique en « Produits laitiers », veau de lait
// en « Produits laitiers », quiche en « Fruits & légumes », melon d'eau en « Boissons », bûche de Noël
// en « Fruits & légumes » ou « Garde-manger », lait au chocolat en « Garde-manger ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyAisle } from "../pricing";

const cases: Array<[string, string | null, string]> = [
  ["Tirtir crème céramique 2 x 75 ml", "Article Costco #2067174 · En entrepôt Québec", "Pharmacie & maison"],
  ["osso buco de veau de lait | milk-fed frozen veal osso buco", "surgelé 25,95/kg", "Surgelés"],
  ["Osso buco de veau de lait", "33,05$/kg", "Viandes & poissons"],
  ["SANDWICHS À LA CRÈME BASKIN ROBBINS | BASKIN ROBBINS ICE CREAM SANDWIC", "4/125 ml, choix varié", "Surgelés"],
  ["Quiche Fraîche Lorraine ou aux épinards «St-Hubert»", "525g / 530g", "Autres"],
  ["MINI MELON D'EAU SANS PÉPINS", "Produit du Brésil ou du Mexique", "Fruits & légumes"],
  ["MELON D'EAU SANS PÉPINS | SEEDLESS WATERMELON", null, "Fruits & légumes"],
  ["VIN AROMATISÉ MÛRE, MELON D'EAU, PÊCHE OU LIMONADE MXM, 750 ml", null, "Boissons"],
  ["BÛCHE DE NOËL CHOCOLAT PISTACHE", "15 personnes", "Boulangerie"],
  ["Bûche citron-framboises", null, "Boulangerie"],
  ["bûche de Noël traditionnelle Petit‑Pré", "800 g", "Boulangerie"],
  ["BÛCHE GLACÉE RICARDO Chocolat et framboise, Caramel", "700 mL", "Surgelés"],
  ["LAIT AU CHOCOLAT QUÉBON, BEATRICE, SEALTEST", "1 L, choix varié", "Produits laitiers & œufs"],
  ["LAIT OU LAIT AU CHOCOLAT LACTANTIA ULTRA PUR", "1,5 L", "Produits laitiers & œufs"],
  ["Lait sans lactose écrémé, 1%, 2%, 3,25% ou au chocolat «Natrel»", "2L", "Produits laitiers & œufs"],
  ["Paq. de 3 figurines Pop! Spider-Man de Marvel", "Le paq.", "Pharmacie & maison"],
];

for (const [name, description, expected] of cases) {
  test(`${name} → ${expected}`, () => {
    assert.equal(classifyAisle(name, description), expected);
  });
}

test("inchangés : chocolat au lait, lait de coco, lait d'amande, veau haché", () => {
  assert.equal(classifyAisle("Toblerone chocolat au lait"), "Garde-manger");
  assert.equal(classifyAisle("Lait de coco Thai Kitchen 400 ml"), "Garde-manger");
  assert.equal(classifyAisle("Boisson Lait d'amande Silk"), "Boissons");
  assert.equal(classifyAisle("Veau haché"), "Viandes & poissons");
  assert.equal(classifyAisle("Fraises 454 g"), "Fruits & légumes");
});

test("bûche surgelée reste aux surgelés ; figurines en chocolat restent de la nourriture ; lasagne inchangée", () => {
  assert.equal(classifyAisle("bûche de Noël Irrésistible | Irrésistible frozen Christmas log"), "Surgelés");
  assert.equal(classifyAisle("Bûche sans gluten surgelée"), "Surgelés");
  assert.equal(classifyAisle("Hamlet figurines en chocolat"), "Garde-manger");
  assert.equal(classifyAisle("Lasagne à la viande de luxe"), "Viandes & poissons");
});

test("Vedettes alimentaires : figurines « Pop! » écartées, figurines en chocolat gardées", async () => {
  const { isNonFoodProductText } = await import("../food-guard");
  assert.equal(isNonFoodProductText("Paq. de 3 figurines Pop! Spider-Man de Marvel"), true);
  assert.equal(isNonFoodProductText("Funko Pop! Harry Potter"), true);
  assert.equal(isNonFoodProductText("Hamlet figurines en chocolat"), false);
});
