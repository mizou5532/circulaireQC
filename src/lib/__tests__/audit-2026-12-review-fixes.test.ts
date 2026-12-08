// Relecture par une deuxième IA (déc. 2026) : cas limites trouvés en relisant le code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectMultiBuy, parsePositiveAmount } from "../offer-pricing";

test("« 2 pour 5 $ » avec un prix affiché déjà à l'unité (2,50 $) : 2 pour 5 $, pas 2 pour 2,50 $", () => {
  const mb = detectMultiBuy({ rawPrice: "2.50", saleStory: "2 pour 5 $" } as never, 2.5);
  assert.deepEqual(mb && { quantity: mb.quantity, total: mb.total }, { quantity: 2, total: 5 });
});

test("« 2 pour 5 $ » avec le prix du lot (5 $) : inchangé", () => {
  const mb = detectMultiBuy({ rawPrice: "5", saleStory: "2 pour 5 $" } as never, 5);
  assert.deepEqual(mb && { quantity: mb.quantity, total: mb.total }, { quantity: 2, total: 5 });
});

test("histoire « 2 pour 5 $ » qui ne colle pas au prix (7,99 $) : pas d'offre groupée inventée", () => {
  assert.equal(detectMultiBuy({ rawPrice: "7.99", saleStory: "2 pour 5 $" } as never, 7.99), null);
});

test("montant écrit « 1,299.99 » : 1 299,99, pas 1,30", () => {
  assert.equal(parsePositiveAmount("1,299.99"), 1299.99);
  assert.equal(parsePositiveAmount("4,99"), 4.99);
  assert.equal(parsePositiveAmount("4.99"), 4.99);
});
