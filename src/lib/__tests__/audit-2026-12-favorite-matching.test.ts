// Audit déc. 2026 (§9.3) — Un favori ne ramasse plus de produits sans rapport : « framboises »
// ne capte plus les bûches, l'eau pétillante, le thé glacé ni un lot mêlé de légumes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOnlyMentionedIn, selectAlertMatches } from "../alert-matching";
import type { FlyerItem } from "../types";

let nextId = 1;
function item(name: string, price: number, extra: Partial<FlyerItem> = {}): FlyerItem {
  return {
    id: nextId++,
    flyerId: 1,
    name,
    price,
    priceDisplay: `${price} $`,
    merchant: "Épicerie test",
    aisle: "Fruits & légumes",
    unitInfo: null,
    description: null,
    ...extra,
  } as unknown as FlyerItem;
}

const FRAMBOISES_POOL = [
  item("Citrons, carottes, tomates et framboise", 1.99, { description: "Québec 2,27 kg 5 lbs" }),
  item("FRAMBOISES, 170 g", 1.98),
  item("FRAMBOISES OU MÛRES | RASPBERRIES OR BLACKBERRIES", 1.99),
  item("FRAMBOISES DRISCOLL'S", 3.99),
  item("Framboises Mexique", 2.5),
  item("framboises bios", 2.99),
  item("FRAMBOISES (170 g), MÛRES (170 g)", 3.99),
  item("Fraises, framboises ou bleuets", 3.49),
  item("BÛCHE JESSICA Pistache Framboise", 25.99),
  item("Tranche de bûche choco-framboises", 3.99),
  item("Eau pétillante framboise et hibiscus PC Menu Bleu", 5.75, { aisle: "Boissons" }),
  item("Bûche citron-framboises", 7.95),
  item("CROISSANT FOURRÉ AUX FRAMBOISES", 7.99, { aisle: "Boulangerie" }),
  item("THÉ GLACÉ (FRAMBOISE/CITRON/ANANAS ET MANGUE)", 7.99, { aisle: "Boissons" }),
  item("BÛCHE GLACÉE RICARDO Chocolat et framboise, Caramel", 19.99),
  item("Bûche à la vanille et aux framboises", 22.99),
  item("Mousse chocolat et framboises «Maison»", 24.99),
  item("BÛCHE FRAMBOISES- PISTACHES", 29.99),
];

test("« framboises » : seulement des framboises, jamais de bûche, d'eau, de thé ni de lot mêlé", () => {
  const names = selectAlertMatches(FRAMBOISES_POOL, "framboises", 40).map((i) => i.name);
  assert.deepEqual(new Set(names), new Set([
    "FRAMBOISES, 170 g",
    "FRAMBOISES OU MÛRES | RASPBERRIES OR BLACKBERRIES",
    "FRAMBOISES DRISCOLL'S",
    "Framboises Mexique",
    "framboises bios",
    "FRAMBOISES (170 g), MÛRES (170 g)",
    "Fraises, framboises ou bleuets",
  ]));
});

test("le meilleur prix des framboises n'est plus le lot « citrons, carottes, tomates et framboise »", () => {
  const best = selectAlertMatches(FRAMBOISES_POOL, "framboises", 1)[0];
  assert.equal(best.name, "FRAMBOISES, 170 g");
});

test("« bleuets » : les muffins aux bleuets ne sont pas des bleuets", () => {
  const pool = [
    item("bleuets | blueberries", 1.97),
    item("BLEUETS OU BLEUETS JUMBO", 3.99),
    item("PC Muffins protéinés aux bleuets ou à la banane", 6, { aisle: "Boulangerie" }),
    item("Yogourt grec aux bleuets", 4.99, { aisle: "Produits laitiers & œufs" }),
    item("Confiture de bleuets sauvages", 5.49, { aisle: "Garde-manger" }),
  ];
  const names = selectAlertMatches(pool, "bleuets", 40).map((i) => i.name);
  assert.deepEqual(names.sort(), ["BLEUETS OU BLEUETS JUMBO", "bleuets | blueberries"]);
});

test("« souvlaki » garde brochettes et bâtonnets de souvlaki (le mot n'est pas une saveur)", () => {
  const pool = [
    item("Souvlaki de poulet mariné", 1.69, { aisle: "Viandes & poissons" }),
    item("pork souvlaki", 4.49, { aisle: "Viandes & poissons" }),
    item("BROCHETTES OU SOUVLAKI DE PORC MARINÉES", 6.6, { aisle: "Viandes & poissons" }),
    item("BATONNETTES DE SOUVLAKI DE POITRINE DE POULET FRAÎCHE MARINÉE", 7.97, { aisle: "Viandes & poissons" }),
    item("BROCHETTES DE SOUVLAKI MARCANGEL | SOUVLAKI KABOBS, 480/640 G", 10, { aisle: "Viandes & poissons" }),
    item("brochettes souvlakis Irrésistible", 6.99, { aisle: "Viandes & poissons" }),
  ];
  assert.equal(selectAlertMatches(pool, "souvlaki", 40).length, 6);
});

test("un favori qui nomme lui-même le produit porteur le garde (« eau pétillante framboise », « muffins aux bleuets »)", () => {
  assert.equal(selectAlertMatches(FRAMBOISES_POOL, "eau pétillante framboise", 40).length, 1);
  const muffins = [item("PC Muffins protéinés aux bleuets ou à la banane", 6, { aisle: "Boulangerie" })];
  assert.equal(selectAlertMatches(muffins, "muffins aux bleuets", 40).length, 1);
});

test("isOnlyMentionedIn : saveur, ingrédient ou lot mêlé", () => {
  assert.equal(isOnlyMentionedIn("Pizza au pepperoni", "pepperoni"), true);
  assert.equal(isOnlyMentionedIn("Croustilles saveur ketchup", "ketchup"), true);
  assert.equal(isOnlyMentionedIn("Sauce tomates et basilic", "tomates"), true);
  assert.equal(isOnlyMentionedIn("Tomates italiennes", "tomates"), false);
  assert.equal(isOnlyMentionedIn("Pommes Cortland ou McIntosh", "mcintosh"), false);
  assert.equal(isOnlyMentionedIn("Brocoli, chou-fleur et carottes", "carottes"), true);
  assert.equal(isOnlyMentionedIn("Carottes, oignons ou pommes de terre", "pommes de terre"), false);
});

test("une marque suivie n'est jamais une saveur (« Boisson énergisante Red Bull »)", () => {
  assert.equal(isOnlyMentionedIn("Boisson énergisante Red Bull 4 x 250 ml", "Red Bull"), false);
});

test("un choix « A ou B » ou une liste n'est pas une saveur ; une mention réelle suffit", () => {
  assert.equal(isOnlyMentionedIn("BAGELS OU MUFFINS ANGLAIS POM", "muffins"), false);
  assert.equal(isOnlyMentionedIn("BOISSON D'EAU PÉTILLANTE COMPLIMENTS", "eau pétillante"), false);
  assert.equal(isOnlyMentionedIn("BARRES DE FROMAGE OU FROMAGE RÂPÉ MOZZARELLISSIMA", "fromage"), false);
  assert.equal(isOnlyMentionedIn("TRANCHES DE FROMAGE COMPLIMENTS", "fromage"), false);
  assert.equal(isOnlyMentionedIn("TARTINADE DE FROMAGE OU DIPPERS LA VACHE QUI RIT OU FROMAGE À LA CRÈME KIRI", "fromage"), false);
  assert.equal(isOnlyMentionedIn("Crème sure sans lactose 450ml, Fromage cottage 0%", "fromage"), false);
  assert.equal(isOnlyMentionedIn("CONFITURE, GELÉE CRÈME DE CITRON, TARTINADE OU MARMELADE", "citrons"), true);
  assert.equal(isOnlyMentionedIn("TARTE AUX POMMES, CANNEBERGES ET ORANGES CONFITES", "oranges"), true);
  assert.equal(isOnlyMentionedIn("THÉ GLACÉ (FRAMBOISE/CITRON/ANANAS ET MANGUE)", "mangues"), true);
});

test("cas réels gardés : boisson à l'eau pétillante, café instantané d'un lot, pains (12) ou bagels", () => {
  assert.equal(isOnlyMentionedIn("MAISON PERRIER Boisson à l'eau pétillante", "eau pétillante"), false);
  assert.equal(
    isOnlyMentionedIn("NESCAFÉ ESPRESSO Concentré 500 mL, CRÉMEUX ET SUCRÉ Sachets 18 or GOLD café instantané 95 g", "café"),
    false
  );
  assert.equal(isOnlyMentionedIn("PAINS À HOT-DOG COMPLIMENTS (12) BAGELS OU MUFFINS ANGLAIS COMPLIMENTS (6)", "bagels"), false);
  assert.equal(isOnlyMentionedIn("MICHE PAYSANNE TRANCHÉE OU RUSTIQUE AUX GRAINS TRANCHÉE AU PAIN DORÉ", "pain"), false);
  assert.equal(isOnlyMentionedIn("mini pizza bagels Irrésistible", "bagels"), true);
});

test("le représentant ne dépend pas de l'ordre de réception des offres (même prix → même gagnant)", () => {
  const twins = [
    item("PILONS DE POULET", 1.69, { aisle: "Viandes & poissons", merchant: "Marché C & T" }),
    item("Pilons de poulet", 1.68, { aisle: "Viandes & poissons", merchant: "Marché Sheng Tai" }),
    item("Pilons de poulet frais", 1.68, { aisle: "Viandes & poissons", merchant: "Marché Ami" }),
  ];
  const forward = selectAlertMatches(twins, "pilons de poulet", 40).map((i) => i.id);
  const backward = selectAlertMatches([...twins].reverse(), "pilons de poulet", 40).map((i) => i.id);
  assert.deepEqual(forward, backward);
  assert.equal(selectAlertMatches(twins, "pilons de poulet", 1)[0].merchant, "Marché Sheng Tai");
});
