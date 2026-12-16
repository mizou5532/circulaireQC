import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  COSTCO_FLYER_ID_BASE,
  fetchCostcoFlyerDetailWithStatus,
  fetchCostcoItemDetailWithStatus,
  fetchCostcoQuebecFlyers,
  fetchCostcoQuebecFlyersWithStatus,
  parseCostcoCaption,
} from "../costco";
import { fetchFlyerDetailWithDetails } from "../flipp";

/**
 * Audit 16 déc. 2026 — Zone B, volet Costco (4.B4, 5.B3, 5.B5, 5.B7).
 * Le flux CocoQuebec est simulé par un faux `fetch`.
 */

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function cocoPost(id: number, title: string, date: string, captionCount = 16) {
  const figures = Array.from({ length: captionCount }, (_, i) => {
    const sku = 1_000_000 + id * 1000 + i;
    return `<figure><img src="https://img.example/${sku}.jpg"/><figcaption>${sku} PRODUIT TEST ${i} $9.99</figcaption></figure>`;
  }).join("");
  return {
    id,
    date,
    link: "https://cocoquebec.ca/post",
    title: { rendered: title },
    content: { rendered: figures },
  };
}

const TITLED_POST = cocoPost(41, "Rabais Costco du 10 au 16 décembre 2026", "2026-12-12T10:00:00");

describe("5.B7 — fin de validité d'un article : décalage de Montréal, pas « -05:00 » codé en dur", () => {
  it("une expiration en juillet finit à -04:00 (heure d'été)", () => {
    const parsed = parseCostcoCaption(
      "1234567 PRODUIT TEST ($5.00 INSTANT SAVINGS EXPIRES ON 2026-07-15) $19.99",
      "2026-07-20T23:59:59-04:00"
    );
    assert.ok(parsed);
    assert.equal(parsed.validTo, "2026-07-15T23:59:59-04:00");
  });

  it("une expiration en décembre reste à -05:00 (heure d'hiver)", () => {
    const parsed = parseCostcoCaption(
      "1234567 PRODUIT TEST ($5.00 INSTANT SAVINGS EXPIRES ON 2026-12-15) $19.99",
      "2026-12-20T23:59:59-05:00"
    );
    assert.ok(parsed);
    assert.equal(parsed.validTo, "2026-12-15T23:59:59-05:00");
  });
});

describe("5.B3 + N1 (ronde 2) — titre sans période : fin ESTIMÉE à publication + 7 jours, marquée comme telle", () => {
  it("le circulaire est marqué « dates estimées » et sa fin estimée vaut publication + 7 jours", async () => {
    const post = cocoPost(42, "Rabais Costco de la semaine", "2026-12-12T10:00:00");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([post]);
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const flyers = await fetchCostcoQuebecFlyers("H2S1S1");
      assert.equal(flyers.length, 1);
      assert.equal(flyers[0].datesEstimated, true);
      // N1 : fin = publication (ancien comportement) classait le circulaire expiré dès le
      // lendemain. La fin estimée est publication + 7 jours, et `datesEstimated` la signale.
      assert.equal(Date.parse(flyers[0].validTo), Date.parse(post.date) + 7 * 86_400_000);
      assert.equal(Date.parse(flyers[0].validFrom), Date.parse(post.date));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("titre avec période : dates réelles, pas marquées estimées", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([TITLED_POST]);
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const flyers = await fetchCostcoQuebecFlyers("H2S2S2");
      assert.equal(flyers.length, 1);
      assert.notEqual(flyers[0].datesEstimated, true);
      assert.ok(flyers[0].validTo.startsWith("2026-12-16"), flyers[0].validTo);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("5.B5 — le paquet Costco est propre à chaque code postal", () => {
  it("deux codes postaux reçoivent chacun des circulaires à leur code postal", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([TITLED_POST]);
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const a = await fetchCostcoQuebecFlyers("H1G2T4");
      const b = await fetchCostcoQuebecFlyers("H2X1Y4");
      assert.equal(a[0]?.postalCode, "H1G2T4");
      assert.equal(b[0]?.postalCode, "H2X1Y4");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("4.B4 — panne du flux : repli borné en âge et signalé, sinon l'erreur remonte", () => {
  it("copie de moins de 2× le TTL : servie mais signalée périmée ; au-delà : erreur", async () => {
    const originalFetch = globalThis.fetch;
    const realNow = Date.now;
    let fakeNow = realNow();
    let feedDown = false;
    Date.now = () => fakeNow;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) {
        if (feedDown) throw new Error("CocoQuebec en panne");
        return jsonResponse([TITLED_POST]);
      }
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const fresh = await fetchCostcoQuebecFlyersWithStatus("H3C1K3");
      assert.equal(fresh.stale, false);
      assert.ok(fresh.flyers.length > 0);

      // 31 min plus tard : le paquet (TTL 30 min) est expiré, le flux est en panne.
      fakeNow += 31 * 60 * 1000;
      feedDown = true;
      const stale = await fetchCostcoQuebecFlyersWithStatus("H3C1K3");
      assert.equal(stale.stale, true);
      assert.ok(stale.flyers.length > 0);

      // 62 min après le chargement : trop vieux pour être resservi, l'échec doit remonter.
      fakeNow += 31 * 60 * 1000;
      await assert.rejects(() => fetchCostcoQuebecFlyers("H3C1K3"));
    } finally {
      globalThis.fetch = originalFetch;
      Date.now = realNow;
    }
  });
});

describe("4.B4 (ronde 2, reste) — le détail Costco propage le drapeau périmé jusqu'à complete:false", () => {
  it("détail circulaire + détail article périmés : stale signalé, consommateur déclare incomplet ; au-delà de la fenêtre : erreur", async () => {
    const originalFetch = globalThis.fetch;
    const realNow = Date.now;
    let fakeNow = realNow();
    let feedDown = false;
    Date.now = () => fakeNow;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) {
        if (feedDown) throw new Error("CocoQuebec en panne");
        return jsonResponse([TITLED_POST]);
      }
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    const postalCode = "H4B1B1";
    const flyerId = COSTCO_FLYER_ID_BASE + TITLED_POST.id;
    try {
      const fresh = await fetchCostcoFlyerDetailWithStatus(flyerId, postalCode);
      assert.ok(fresh);
      assert.equal(fresh.stale, false);
      const itemId = fresh.items[0].id;

      const freshItem = await fetchCostcoItemDetailWithStatus(itemId, postalCode);
      assert.ok(freshItem);
      assert.equal(freshItem.stale, false);

      // 31 min plus tard : paquet expiré (TTL 30 min), flux en panne → copie périmée servie.
      fakeNow += 31 * 60 * 1000;
      feedDown = true;

      const staleDetail = await fetchCostcoFlyerDetailWithStatus(flyerId, postalCode);
      assert.ok(staleDetail);
      assert.equal(staleDetail.stale, true);

      const staleItem = await fetchCostcoItemDetailWithStatus(itemId, postalCode);
      assert.ok(staleItem);
      assert.equal(staleItem.stale, true);

      // Le consommateur de la route détail : avant la ronde 2, complete valait true ici
      // (l'enrichissement réussit sur la même copie périmée et masquait le drapeau).
      const payload = await fetchFlyerDetailWithDetails(flyerId, postalCode);
      assert.equal(payload.stale, true);
      assert.equal(payload.complete, false);
      assert.ok(payload.items.length > 0);

      // 62 min après le chargement : au-delà de la fenêtre de repli, l'erreur remonte.
      fakeNow += 31 * 60 * 1000;
      await assert.rejects(() => fetchCostcoFlyerDetailWithStatus(flyerId, postalCode));
      await assert.rejects(() => fetchCostcoItemDetailWithStatus(itemId, postalCode));
    } finally {
      globalThis.fetch = originalFetch;
      Date.now = realNow;
    }
  });
});
