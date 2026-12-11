import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mergeSplitHotspots } from "../dedupe";

const base = { price: 1.92, priceDisplay: "1,92 $ (Scène+) / 2,92 $", unitInfo: null };

describe("audit 11 déc. (M3) : une offre en deux zones = une carte", () => {
  it("IGA mûres : la zone « MÛRES (170 g) » rejoint « MÛRES OU CANNEBERGES »", () => {
    const out = mergeSplitHotspots([
      { ...base, id: 1, flyerId: 9, name: "MÛRES (170 g) OU CANNEBERGES FRAÎCHES (340 g)", left: 448, right: 724, top: -344, bottom: -477 },
      { ...base, id: 2, flyerId: 9, name: "MÛRES (170 g)", left: 444, right: 720, top: -479, bottom: -662 },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 1);
    assert.equal(out[0].top, -344);
    assert.equal(out[0].bottom, -662);
    assert.equal(out[0].left, 444);
  });
  it("Walmart : « Pommes de oignons jaunes » disparaît, le format est gardé", () => {
    const unit = { quantity: 4540, rawUnit: "g" } as never;
    const out = mergeSplitHotspots([
      { id: 1, flyerId: 5, price: 3.94, priceDisplay: "3,94 $", unitInfo: unit, name: "Pommes de oignons jaunes Mon marché fraîcheur", left: 484, right: 629, top: -1644, bottom: -1995 },
      { id: 2, flyerId: 5, price: 3.94, priceDisplay: "3,94 $", unitInfo: null, name: "Pommes de terre tout usage ou oignons jaunes Mon marché fraîcheur", left: 308, right: 484, top: -1644, bottom: -1995 },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 2);
    assert.equal(out[0].unitInfo, unit);
    assert.equal(out[0].right, 629);
  });
  it("garde deux offres éloignées ou dans deux circulaires", () => {
    const far = mergeSplitHotspots([
      { ...base, id: 1, flyerId: 9, name: "MÛRES (170 g) OU CANNEBERGES", left: 0, right: 100, top: 0, bottom: -100 },
      { ...base, id: 2, flyerId: 9, name: "MÛRES (170 g)", left: 5000, right: 5100, top: 0, bottom: -100 },
    ]);
    assert.equal(far.length, 2);
    const other = mergeSplitHotspots([
      { ...base, id: 1, flyerId: 9, name: "MÛRES (170 g) OU CANNEBERGES", left: 0, right: 100, top: 0, bottom: -100 },
      { ...base, id: 2, flyerId: 8, name: "MÛRES (170 g)", left: 0, right: 100, top: -100, bottom: -200 },
    ]);
    assert.equal(other.length, 2);
  });
});

import { labelNamelessFlyerItem } from "../flyer-title";

describe("audit 11 déc. (M3) : titre sans nom de produit", () => {
  it("« DÉLICES DU MARCHÉ, sac de 3 lb » est signalé", () => {
    const out = labelNamelessFlyerItem("DÉLICES DU MARCHÉ, sac de 3 lb", "DÉLICES DU MARCHÉ");
    assert.equal(out, "Produit non nommé (voir la photo) · DÉLICES DU MARCHÉ, sac de 3 lb");
    assert.equal(labelNamelessFlyerItem(out, "DÉLICES DU MARCHÉ"), out);
  });
  it("un vrai nom reste tel quel", () => {
    const n = "AVOCATS DÉLICES DU MARCHÉ | AVOCADOS, 5 un.";
    assert.equal(labelNamelessFlyerItem(n, "DÉLICES DU MARCHÉ"), n);
    assert.equal(labelNamelessFlyerItem("Oranges, sac de 3 lb", null), "Oranges, sac de 3 lb");
  });
});
