import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calmText,
  displayProductName,
  formatNote,
  formatPostalCode,
  plainLabel,
  keepRanges,
  prettyUnitBadge,
  productHue,
  proofValidity,
  saleMention,
  shortDay,
  splitPriceDisplay,
  validityLabel,
  weekSentence,
} from "../vitrine-format";

const name = (n: string, brand: string | null = null) => displayProductName({ name: n, brand });

describe("Vitrine : nom affiché", () => {
  it("garde la partie française, peu importe son rang", () => {
    assert.equal(name("Pork leg | Fesse de porc"), "Fesse de porc");
    assert.equal(name("Côtes levées de porc | Pork riblets"), "Côtes levées de porc");
    assert.equal(name("Chicken drumstick | Pilon de poulet"), "Pilon de poulet");
    assert.equal(name("Fromage en tranches Kraft Singles |Cheese Slices", "Kraft"), "Fromage en tranches Kraft Singles");
  });
  it("choisit aussi le français pour les noms très courts", () => {
    assert.equal(name("Cucumber | Concombre"), "Concombre");
    assert.equal(name("Avocados bag | Sac d'avocats"), "Sac d'avocats");
    assert.equal(name("Spring Mix Lettuce | Laitues Spring mix"), "Laitues Spring mix");
  });
  it("retire les marques de commerce collées au nom", () => {
    assert.equal(name("POMMES NATURELLEMENT IMPARFAITSMC | APPLES, SAC DE/BAG OF 6 LB"), "Pommes naturellement imparfaits");
    assert.equal(name("CHAMPIGNONS ENTIERS BLANCS PC®"), "Champignons entiers blancs PC");
  });
  it("adoucit les noms tout en majuscules et garde la marque", () => {
    assert.equal(name("PIZZA CROÛTE MINCE RISTORANTE | RISTORANTE THIN CRUST PIZZA"), "Pizza croûte mince ristorante");
    assert.equal(name("BOUILLON CAMPBELL'S Concentré", "Campbell's"), "Bouillon Campbell's Concentré");
    assert.equal(name("MÉLANGE À SAUCE St-Hubert", "St-Hubert"), "Mélange à sauce St-Hubert");
    assert.equal(name("SAUCISSES CUITES METRO SUISSE"), "Saucisses cuites Metro suisse");
  });
  it("enlève le format répété à la fin, jamais au milieu", () => {
    assert.equal(name("MÛRES, 170 G"), "Mûres");
    assert.equal(name("BŒUF HACHE MAIGRE, 450 G"), "Bœuf hache maigre");
    assert.equal(name("MARGARINE, 400/454 G OU BEURRE VÉGÉTAL, 454 G"), "Margarine, 400/454 g ou beurre végétal");
    assert.equal(name("Lait 2 %"), "Lait 2 %");
  });
  it("ne touche pas aux noms déjà bien écrits, sauf la majuscule du début", () => {
    assert.equal(name("cubes de boeuf bourguignon"), "Cubes de boeuf bourguignon");
    assert.equal(name("Café IGA Compliments"), "Café IGA Compliments");
    assert.equal(name("Riz PC 2 kg"), "Riz PC");
  });
  it("ne renvoie jamais un nom vide", () => {
    assert.equal(name("7UP"), "7UP");
    assert.equal(name("500 g"), "500 g");
    assert.equal(name("|"), "|");
  });
});

describe("Vitrine : prix découpé", () => {
  const split = (t: string) => {
    const p = splitPriceDisplay(t);
    return [p.main, p.unit, p.note];
  };
  it("sépare montant, unité et condition", () => {
    assert.deepEqual(split("3,47\u00a0$"), ["3,47\u00a0$", null, null]);
    assert.deepEqual(split("4,99\u00a0$/lb"), ["4,99\u00a0$", "/lb", null]);
    assert.deepEqual(split("1,25\u00a0$/ch."), ["1,25\u00a0$", "ch.", null]);
    assert.deepEqual(split("2,99\u00a0$ CHAQUE"), ["2,99\u00a0$", "ch.", null]);
    assert.deepEqual(split("2,99\u00a0$ l'unite"), ["2,99\u00a0$", "ch.", null]);
    assert.deepEqual(split("6,99\u00a0$ +TX"), ["6,99\u00a0$", null, "plus taxes"]);
    assert.deepEqual(split("4,49\u00a0$ pqt"), ["4,49\u00a0$", "le paquet", null]);
    assert.deepEqual(split("9,99\u00a0$/907\u00a0g"), ["9,99\u00a0$", "/907\u00a0g", null]);
    assert.deepEqual(split("2,50\u00a0$ /100g"), ["2,50\u00a0$", "/100\u00a0g", null]);
  });
  it("garde toutes les conditions d'un prix membre ou groupé", () => {
    assert.deepEqual(split("4,99\u00a0$ (membre)"), ["4,99\u00a0$", null, "prix membre"]);
    assert.deepEqual(split("3,99\u00a0$ (Scène+) / 5,49\u00a0$ sans carte"), [
      "3,99\u00a0$",
      null,
      "avec Scène+, 5,49 $ sans carte",
    ]);
    assert.deepEqual(split("4,99\u00a0$/lb (Scène+) / 6,99\u00a0$/lb sans carte"), [
      "4,99\u00a0$",
      "/lb",
      "avec Scène+, 6,99 $/lb sans carte",
    ]);
    assert.deepEqual(split("3,33\u00a0$/unité (3 pour 10\u00a0$)"), ["3,33\u00a0$", "ch.", "3 pour 10 $"]);
  });
  it("laisse un texte sans montant tel quel et une donnée vide à « — »", () => {
    assert.deepEqual(split("2 pour 1"), ["2 pour 1", null, null]);
    assert.equal(splitPriceDisplay("Rabais 40 %").textOnly, true);
    assert.equal(splitPriceDisplay(null).main, "—");
  });
  it("lit les fourchettes, les mentions en majuscules et les renvois", () => {
    assert.deepEqual(split("32,67\u00a0$ à 35,72\u00a0$"), ["32,67\u00a0$", null, "jusqu’à 35,72\u00a0$"]);
    assert.deepEqual(split("5,49\u00a0$ à 23.99"), ["5,49\u00a0$", null, "jusqu’à 23,99\u00a0$"]);
    assert.deepEqual(split("23,99\u00a0$ TAXABLE"), ["23,99\u00a0$", null, "taxable"]);
    assert.deepEqual(split("279,99\u00a0$ *"), ["279,99\u00a0$", null, null]);
    assert.deepEqual(split("8,49\u00a0$ l'emb."), ["8,49\u00a0$", "l’emballage", null]);
    assert.deepEqual(split("8,34\u00a0$ /6 un."), ["8,34\u00a0$", "/6\u00a0un.", null]);
  });
  it("lit aussi les grands montants", () => {
    assert.deepEqual(split("1 299,99\u00a0$"), ["1299,99\u00a0$", null, null]);
  });
});

describe("Vitrine : notes, unités, libellés et dates", () => {
  it("écrit la note et l'unité à la québécoise", () => {
    assert.equal(formatNote(9.4), "9,4");
    assert.equal(formatNote(9.97), "10");
    assert.equal(formatNote(null), "—");
    assert.equal(prettyUnitBadge("0,97\u00a0$/100g"), "0,97\u00a0$\u00a0/\u00a0100\u00a0g");
    assert.equal(prettyUnitBadge(null), null);
  });
  it("garde sur une même ligne deux nombres liés par un tiret", () => {
    assert.equal(prettyUnitBadge("2,36–7,54 $/100g"), "2,36\u2060–\u20607,54 $\u00a0/\u00a0100\u00a0g");
    assert.equal(keepRanges("Crevettes 51-70/lb, arc-en-ciel"), "Crevettes 51\u2060-\u206070/lb, arc-en-ciel");
  });
  it("écrit la période de validité d'une preuve en toutes lettres", () => {
    assert.equal(proofValidity("2026-12-24T00:00:00-05:00", "2026-12-30T23:59:59-05:00"), "Valide du 24 au 30 décembre");
    assert.equal(proofValidity("2026-12-31", "2027-01-06"), "Valide du 31 décembre au 6 janvier");
    assert.equal(proofValidity(null, null), null);
  });
  it("retire les emojis des anciens libellés", () => {
    assert.equal(plainLabel("🏆 Record historique"), "Record historique");
    assert.equal(plainLabel("⚠️ Achat de 2 requis"), "Achat de 2 requis");
    assert.equal(plainLabel("-42 %"), "-42 %");
    assert.equal(plainLabel("3 pour 5 $"), "3 pour 5 $");
  });
  it("écrit les dates du Québec", () => {
    assert.equal(shortDay("2026-12-30T23:59:59-05:00"), "mer.\u00a030\u00a0déc.");
    assert.equal(shortDay("2027-01-01"), "ven.\u00a01er\u00a0janv.");
    assert.equal(shortDay(null), "—");
    assert.equal(weekSentence("2026-12-24T00:00:00-05:00", "2026-12-30T23:59:59-05:00"), "Du 24 au 30 décembre");
    assert.equal(weekSentence("2026-12-31", "2027-01-06"), "Du 31 décembre au 6 janvier");
    assert.equal(weekSentence(null, "2027-01-06"), null);
    assert.equal(weekSentence("2026-12-24", "2026-12-30", { short: true }), "Du 24 au 30 déc.");
    assert.equal(weekSentence("2026-12-31", "2027-01-06", { short: true }), "Du 31 déc. au 6 janv.");
  });
  it("résume la validité en une courte phrase", () => {
    const now = new Date("2026-12-28T10:00:00-05:00");
    const v = (validFrom: string, validTo: string) => validityLabel({ validFrom, validTo }, now);
    assert.deepEqual(v("2026-12-24", "2026-12-30"), { text: "finit mer.\u00a030\u00a0déc.", tone: "normal" });
    assert.deepEqual(v("2026-12-22", "2026-12-28"), { text: "dernier jour", tone: "soon" });
    assert.deepEqual(v("2026-12-23", "2026-12-29"), { text: "finit demain", tone: "soon" });
    assert.deepEqual(v("2026-12-31", "2027-01-06"), { text: "dès jeu.\u00a031\u00a0déc.", tone: "upcoming" });
    assert.deepEqual(v("2026-12-17", "2026-12-23"), { text: "terminé", tone: "over" });
    assert.equal(validityLabel({}, now), null);
  });
  it("donne toujours la même teinte à un même aliment", () => {
    assert.equal(productHue("FRAISES 1 lb"), productHue("Fraises du Québec"));
    assert.notEqual(productHue("Saumon atlantique"), productHue("Beurre salé"));
    assert.equal(productHue("Article inconnu", "Boissons"), 190);
    assert.equal(productHue("Article inconnu"), 222);
    assert.equal(productHue("ŒUFS BLANCS"), productHue("oeufs bruns"));
  });
});

it("les anciens conseils se lisent sans emoji, sans tiret long et sans cri", () => {
  assert.equal(
    calmText("✨ Ce tarif exige ta carte Moi à la caisse — sinon tu paies le prix régulier plus élevé."),
    "Ce tarif exige ta carte Moi à la caisse, sinon tu paies le prix régulier plus élevé."
  );
  assert.equal(calmText("Pleine saison : 2,99 $–3,99 $ !"), "Pleine saison : 2,99 $–3,99 $.");
  assert.equal(calmText("Très proche du plus bas (1,92 $ chez IGA · 10 déc.)."), "Très proche du plus bas (1,92 $ chez IGA, 10 déc.).");
  assert.equal(calmText("Attends..."), "Attends...");
  assert.equal(calmText("Ajouté à « Ma liste » !"), "Ajouté à «\u00a0Ma liste\u00a0».");
  assert.equal(calmText("Mets en sac (top pour smoothies !)."), "Mets en sac (top pour smoothies).");
  assert.equal(calmText("4.38kg, 1.5 L ou 2.99 $"), "4,38\u00a0kg, 1,5 L ou 2,99 $");
  assert.equal(calmText("1,13 $/100g ou 5,12 $/lb"), "1,13 $\u00a0/\u00a0100\u00a0g ou 5,12 $\u00a0/\u00a0lb");
  assert.equal(calmText("Les membres économisent 1$, Prix non-membre 5.99"), "Les membres économisent 1\u00a0$, Prix non-membre 5,99");
  assert.equal(calmText("📍 Ouverture du circulaire Metro…"), "Ouverture de la circulaire Metro…");
  assert.equal(calmText("Impossible d'ouvrir ce circulaire."), "Impossible d'ouvrir cette circulaire.");
  assert.equal(calmText(null), "");
});

it("la mention de la circulaire ne crie pas et ne répète pas le rabais", () => {
  assert.equal(saleMention("36% DE RABAIS"), "");
  assert.equal(saleMention("Rabais de 20 %"), "");
  assert.equal(saleMention("FRAÎCHEUR GARANTIE"), "Fraîcheur garantie");
  assert.equal(saleMention("2 pour 5 $ ou 2,99 $ ch."), "2 pour 5 $ ou 2,99 $ ch.");
  assert.equal(saleMention("JUSQU'À 40% DE RABAIS"), "Jusqu'à 40\u00a0% de rabais");
  assert.equal(saleMention(null), "");
});

describe("formatPostalCode", () => {
  it("écrit le code postal avec son espace, et laisse tel quel ce qui n'en est pas un", () => {
    assert.equal(formatPostalCode("h2x1y4"), "H2X 1Y4");
    assert.equal(formatPostalCode("H2X 1Y4"), "H2X 1Y4");
    assert.equal(formatPostalCode("H2X"), "H2X");
    assert.equal(formatPostalCode(""), "");
  });
});
