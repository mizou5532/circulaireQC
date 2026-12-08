// Captures finales (déc. 2026) : les beiges clairs des pastilles doivent avoir leur équivalent sombre,
// sinon le texte clair du mode sombre se retrouve sur un fond clair (illisible).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const PAPER = ["F7F5F0", "FAF8F4", "F4F1EA", "EFEAE0"];

test("chaque beige clair utilisé en fond a une couleur en mode sombre", () => {
  const used = new Set<string>();
  for (const f of readdirSync(join(root, "components"))) {
    if (!f.endsWith(".tsx")) continue;
    const src = readFileSync(join(root, "components", f), "utf8");
    for (const hex of PAPER) if (src.includes(`bg-[#${hex}]`)) used.add(hex);
  }
  assert.ok(used.has("F4F1EA"));
  for (const hex of used) {
    assert.ok(css.includes(`.bg-\\[\\#${hex}\\]`), `bg-[#${hex}] sans équivalent sombre`);
  }
});
