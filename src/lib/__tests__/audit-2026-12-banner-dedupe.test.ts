// Audit déc. 2026 (§5.4) — Un seul « Club Entrepôt » dans le créateur de filtre magasins ; les
// doublons des bannières sœurs (Familiprix, Extra, Clinique, Santé) disparaissent des Aubaines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSelectableBanners } from "../dedupe";
import { promoChainKey } from "../promos-engine";

test("Club Entrepôt : circulaire « Club Entrepôt et Wholesale Club » + offres « Club Entrepôt » = 1 case", () => {
  const banners = buildSelectableBanners(
    [
      { merchant: "Club Entrepôt et Wholesale Club", merchantLogo: "logo.png", isMajorQuebecGrocery: true },
      { merchant: "Maxi", merchantLogo: null, isMajorQuebecGrocery: true },
    ],
    [{ merchantName: "Club Entrepôt", merchantLogo: null }],
    [{ merchant: "Club Entrepôt" }, { merchant: "Wholesale Club" }, { merchant: "Kim Phat" }]
  );
  assert.deepEqual(
    banners.map((b) => b.name),
    ["Club Entrepôt", "Maxi", "Kim Phat"]
  );
  assert.equal(banners[0].logo, "logo.png");
});

test("Familiprix Extra, Clinique et Santé = même chaîne que Familiprix pour les doublons d'Aubaines", () => {
  const keys = ["Familiprix", "Familiprix Extra", "Familiprix Clinique", "Familiprix Santé"].map(promoChainKey);
  assert.equal(new Set(keys).size, 1);
  assert.notEqual(promoChainKey("Maxi"), promoChainKey("Familiprix"));
  assert.notEqual(promoChainKey("Marché Bonichoix"), promoChainKey("Les Marchés Tradition"));
});
