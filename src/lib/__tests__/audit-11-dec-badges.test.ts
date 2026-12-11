import { test } from "node:test";
import assert from "node:assert/strict";
import { compactTimingBadge } from "../offer-timing";

test("C2 : badge court sur la photo", () => {
  assert.equal(compactTimingBadge("⚡ Sam.–dim. seulement"), "⚡ Sam.–dim.");
  assert.equal(compactTimingBadge("⚡ Aujourd'hui seulement !"), "⚡ Aujourd'hui");
  assert.equal(compactTimingBadge("⚡ Demain (Sam.–dim.)"), "⚡ Demain (Sam.–dim.)");
  assert.equal(compactTimingBadge(null), null);
});
