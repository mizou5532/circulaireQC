import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findDeals,
  findDestinations,
  findStores,
  pushRecentSearch,
  searchWords,
  suggestSpelling,
  type SearchableDeal,
} from "../site-search";

const deal = (id: number, name: string, over: Partial<SearchableDeal> = {}): SearchableDeal => ({
  id,
  name,
  brand: null,
  merchant: "Maxi",
  quickScore10: 7,
  ...over,
});
const names = (list: SearchableDeal[]) => list.map((d) => d.name);

describe("recherche : les mots", () => {
  it("ignore accents, majuscules, apostrophes et petits mots", () => {
    assert.deepEqual(searchWords("  Pommes de  TERRE "), ["pommes", "terre"]);
    assert.deepEqual(searchWords("Crème d’érable"), ["creme", "erable"]);
    assert.deepEqual(searchWords("Bœuf haché"), ["boeuf", "hache"]);
  });
  it("garde les petits mots quand il n'y a qu'eux", () => {
    assert.deepEqual(searchWords("de"), ["de"]);
    assert.deepEqual(searchWords("   "), []);
  });
});

describe("recherche : les aubaines", () => {
  const list = [
    deal(1, "LAITUE ROMAINE"),
    deal(2, "Chocolat au lait", { quickScore10: 10 }),
    deal(3, "Lait 2 % Natrel"),
    deal(4, "Café moulu", { brand: "Van Houtte" }),
    deal(5, "Clémentine", { merchant: "Metro" }),
    deal(6, "Poitrines de poulet", { merchant: "Super C" }),
    deal(7, "Couteaux de cuisine"),
  ];
  it("« lait » trouve le lait d'abord, jamais la laitue", () => {
    assert.deepEqual(names(findDeals("lait", list)), ["Lait 2 % Natrel", "Chocolat au lait"]);
  });
  it("trouve dès les premières lettres", () => {
    assert.deepEqual(names(findDeals("caf", list)), ["Café moulu"]);
    assert.deepEqual(names(findDeals("lai", list)).sort(), ["Chocolat au lait", "LAITUE ROMAINE", "Lait 2 % Natrel"]);
  });
  it("accepte le pluriel ou le singulier, avec ou sans accent", () => {
    assert.deepEqual(names(findDeals("clementines", list)), ["Clémentine"]);
    assert.deepEqual(names(findDeals("poitrine de poulet", list)), ["Poitrines de poulet"]);
  });
  it("ne trouve jamais un mot caché au milieu d'un autre", () => {
    assert.deepEqual(names(findDeals("eau", list)), []);
  });
  it("croise le produit, la marque et le magasin", () => {
    assert.deepEqual(names(findDeals("van houtte", list)), ["Café moulu"]);
    assert.deepEqual(names(findDeals("poulet super c", list)), ["Poitrines de poulet"]);
    assert.deepEqual(names(findDeals("poulet metro", list)), []);
  });
  it("le vrai produit passe avant ceux qui portent le même mot, même mieux notés", () => {
    const beurres = [deal(1, "BEURRE D'ARACHIDE SELECTION", { quickScore10: 9 }), deal(2, "Beurre – Saputo, salé ou non salé", { quickScore10: 8 })];
    assert.deepEqual(names(findDeals("beurre", beurres)), [...names(beurres)].reverse());
    const pommes = [deal(1, "POMMES DE TERRE", { quickScore10: 9.5 }), deal(2, "POMMES ROYAL GALA", { quickScore10: 9 })];
    assert.deepEqual(names(findDeals("pommes", pommes)), ["POMMES ROYAL GALA", "POMMES DE TERRE"]);
  });
  it("à pertinence égale, la meilleure note d'abord", () => {
    const beurres = [deal(1, "Beurre A", { quickScore10: 6 }), deal(2, "Beurre B", { quickScore10: 9 }), deal(3, "Beurre C", { quickScore10: undefined })];
    assert.deepEqual(names(findDeals("beurre", beurres)), ["Beurre B", "Beurre A", "Beurre C"]);
  });
  it("rien écrit : aucun résultat", () => {
    assert.deepEqual(findDeals(" ", list), []);
  });
});

describe("recherche : les magasins", () => {
  const stores = ["Maxi", "Super C", "Jean Coutu", "MarchesTAU", "Provigo", "T&T Supermarket"].map((merchant) => ({ merchant }));
  const found = (q: string) => findStores(q, stores).map((s) => s.merchant);
  it("par le début du nom", () => {
    assert.deepEqual(found("max"), ["Maxi"]);
    assert.deepEqual(found("coutu"), ["Jean Coutu"]);
  });
  it("même écrit tout attaché ou séparé", () => {
    assert.deepEqual(found("superc"), ["Super C"]);
    assert.deepEqual(found("marches tau"), ["MarchesTAU"]);
    assert.deepEqual(found("tau"), ["MarchesTAU"]);
  });
  it("une seule lettre ne propose rien, un produit non plus", () => {
    assert.deepEqual(found("m"), []);
    assert.deepEqual(found("café"), []);
  });
});

describe("recherche : les pages du site", () => {
  const ids = (q: string) => findDestinations(q).map((d) => d.id);
  it("mène aux réglages, au budget ou aux cartes", () => {
    assert.deepEqual(ids("mode sombre"), ["reglages"]);
    assert.deepEqual(ids("budget"), ["budget"]);
    assert.ok(ids("optimum").includes("cartes"));
    assert.ok(ids("code postal").includes("secteur"));
  });
  it("ne s'invite pas dans une recherche d'épicerie", () => {
    for (const q of ["café", "poulet", "pain", "lait", "bœuf haché", "pommes", "ca"]) assert.deepEqual(ids(q), [], q);
  });
});

describe("recherche : fautes de frappe", () => {
  const words = ["Brocoli", "Saumon fumé", "Fromage cheddar", "Maxi", "Poitrine de poulet"];
  it("propose le mot le plus proche", () => {
    assert.equal(suggestSpelling("brocolli", words), "brocoli");
    assert.equal(suggestSpelling("saumom", words), "saumon");
    assert.equal(suggestSpelling("poitrine de pulet", words), "poitrine de poulet");
  });
  it("l'écrit avec ses accents", () => {
    assert.equal(suggestSpelling("clemantines", ["CLÉMENTINES DU MAROC"]), "clémentines");
  });
  it("se tait quand c'est trop loin, trop court ou déjà bon", () => {
    assert.equal(suggestSpelling("xyzzy", words), null);
    assert.equal(suggestSpelling("max", words), null);
    assert.equal(suggestSpelling("fromage", words), null);
  });
});

describe("recherche : dernières recherches", () => {
  it("la plus récente d'abord, sans doublon, six au plus", () => {
    let list: string[] = [];
    for (const q of ["café", "lait", "Café ", "pain", "riz", "thon", "miel", "noix"]) list = pushRecentSearch(list, q);
    assert.deepEqual(list, ["noix", "miel", "thon", "riz", "pain", "Café"]);
  });
  it("ignore une recherche vide ou d'une seule lettre", () => {
    assert.deepEqual(pushRecentSearch(["café"], " l "), ["café"]);
  });
});
