import test from "node:test";
import assert from "node:assert/strict";
import { getFoodEmoji } from "../search-taxonomy";

/** Le dessin qui remplace une photo absente. Les circulaires écrivent presque toujours au pluriel. */
test("un nom au pluriel donne le même dessin qu'au singulier", () => {
  for (const [one, many] of [
    ["Fraise du Québec", "Fraises"],
    ["Banane", "Bananes"],
    ["Pomme Gala", "Pommes Gala"],
    ["Tomate", "Tomates en grappe"],
    ["Fromage", "Fromages fins"],
    ["Crevette", "Crevettes crues"],
    ["Jus", "Jus Oasis"],
    ["Saucisse", "Saucisses fumées"],
  ]) {
    assert.equal(getFoodEmoji(many, "Fruits & légumes"), getFoodEmoji(one, "Fruits & légumes"), many);
    assert.notEqual(getFoodEmoji(many), "🛒", many);
  }
  assert.equal(getFoodEmoji("Fraises", "Fruits & légumes"), "🍓");
});

test("les cas qui se ressemblent ne se mélangent pas", () => {
  assert.equal(getFoodEmoji("Gros œufs blancs"), "🥚");
  assert.equal(getFoodEmoji("Pommes de terre jaunes"), "🥬");
  assert.equal(getFoodEmoji("Pomme de terre"), "🥬");
  assert.equal(getFoodEmoji("Bœuf haché mi-maigre"), "🥩");
  assert.equal(getFoodEmoji("Objet inconnu"), "🛒");
  assert.equal(getFoodEmoji("Objet inconnu", "Boulangerie"), "🥖");
});
