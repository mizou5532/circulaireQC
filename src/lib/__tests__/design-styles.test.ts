import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_APPEARANCE,
  DESIGN_STYLE_OPTIONS,
  getThemeColorForAppearance,
  normalizeAppearance,
  type UserAppearanceSettings,
} from "../appearance";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const srcRoot = join(__dirname, "..", "..");
const globalsCss = readFileSync(join(srcRoot, "app", "globals.css"), "utf8");
const layoutTsx = readFileSync(join(srcRoot, "app", "layout.tsx"), "utf8");

describe("visual design styles (Vitrine, Éditorial QC, Verre Liquide, Marché Frais)", () => {
  it("exposes all 4 visual designs with unique IDs and safe normalization", () => {
    const ids = DESIGN_STYLE_OPTIONS.map((o) => o.id);
    assert.deepEqual(ids, ["vitrine", "editorial", "liquid_glass", "fresh_market"]);
    assert.equal(normalizeAppearance({ designStyle: "editorial" }).designStyle, "editorial");
    assert.equal(normalizeAppearance({ designStyle: "liquid_glass" }).designStyle, "liquid_glass");
    assert.equal(normalizeAppearance({ designStyle: "fresh_market" }).designStyle, "fresh_market");
    assert.equal(
      normalizeAppearance({
        designStyle: "invalid_style" as unknown as UserAppearanceSettings["designStyle"],
      }).designStyle,
      "vitrine"
    );
  });

  it("computes design-aware theme-color for PWA status bar across light, dark, oled, and custom accents", () => {
    assert.equal(
      getThemeColorForAppearance({ ...DEFAULT_APPEARANCE, designStyle: "editorial" }),
      "#114B3C"
    );
    assert.equal(
      getThemeColorForAppearance({ ...DEFAULT_APPEARANCE, designStyle: "liquid_glass" }),
      "#0066CC"
    );
    assert.equal(
      getThemeColorForAppearance({ ...DEFAULT_APPEARANCE, designStyle: "fresh_market" }),
      "#147546"
    );
    assert.equal(
      getThemeColorForAppearance({
        ...DEFAULT_APPEARANCE,
        designStyle: "liquid_glass",
        surface: "dark",
      }),
      "#0E0F12"
    );
    assert.equal(
      getThemeColorForAppearance({
        ...DEFAULT_APPEARANCE,
        designStyle: "fresh_market",
        surface: "dark",
      }),
      "#0F1512"
    );
    assert.equal(
      getThemeColorForAppearance({
        ...DEFAULT_APPEARANCE,
        designStyle: "liquid_glass",
        accent: "prune",
      }),
      "#7E225B"
    );
  });

  it("defines CSS tokens for liquid_glass and fresh_market in light & dark mode plus anti-flash bootstrap", () => {
    const appShellTsx = readFileSync(join(srcRoot, "components", "AppShell.tsx"), "utf8");
    assert.ok(globalsCss.includes(':root[data-design="liquid_glass"]'));
    assert.ok(globalsCss.includes(':root[data-design="liquid_glass"][data-color-mode="dark"]'));
    assert.ok(globalsCss.includes("@layer components"));
    assert.ok(globalsCss.includes(".qc-liquid-glass"));
    assert.ok(globalsCss.includes("prefers-reduced-transparency"));
    assert.ok(globalsCss.includes(':root[data-design="fresh_market"]'));
    assert.ok(globalsCss.includes(':root[data-design="fresh_market"][data-color-mode="dark"]'));
    assert.ok(layoutTsx.includes("root.dataset.design"));
    assert.ok(layoutTsx.includes('root.dataset.accent = a.accent || "foret"'));
    assert.ok(layoutTsx.includes('data-design="vitrine"'));
    assert.ok(
      !appShellTsx.includes("bg-[#F4F1EA]/"),
      "bg-[#F4F1EA]/ contourne la conversion mode sombre de globals.css"
    );
    assert.ok(
      appShellTsx.includes("if (!hydrated || typeof window === \"undefined\") return;"),
      "applyAppearanceToDocument ne doit pas écraser le script bootstrap avant hydratation"
    );
    assert.ok(
      appShellTsx.includes("env(safe-area-inset-bottom)"),
      "Le dock flottant mobile doit respecter la zone sûre iPhone"
    );
    // .qc-keep-light doit réinitialiser les encres d'accent pour les preuves Imbattable en mode sombre
    const keepLightIdx = globalsCss.indexOf(".qc-keep-light {");
    const keepLightBlock = globalsCss.slice(keepLightIdx, keepLightIdx + 900);
    assert.ok(keepLightBlock.includes("--brand-ink: #114b3c;"));
    assert.ok(keepLightBlock.includes("--accent-maple: #c74120;"));
  });

  it("enforces WCAG AA (>= 4.5:1) contrast on primary buttons, ink accents, badges, and muted text for both new designs in light and dark", () => {
    const pairs: Array<[string, string, string]> = [
      // Verre Liquide — Light (incl. subtle surfaces & soft badges)
      ["Liquid Glass light primary btn", "#FFFFFF", "#0066CC"],
      ["Liquid Glass light brand ink on card", "#0062C4", "#FFFFFF"],
      ["Liquid Glass light maple accent on card", "#BF3626", "#FFFFFF"],
      ["Liquid Glass light maple accent on soft badge", "#BF3626", "#FFF2F0"],
      ["Liquid Glass light body ink", "#1D1D1F", "#FFFFFF"],
      ["Liquid Glass light muted ink on subtle", "#636369", "#EBEDF2"],
      // Verre Liquide — Dark
      ["Liquid Glass dark primary btn", "#FFFFFF", "#0B66C3"],
      ["Liquid Glass dark brand ink on card", "#5CB0FF", "#1A1C22"],
      ["Liquid Glass dark maple solid btn", "#FFFFFF", "#C74130"],
      ["Liquid Glass dark maple ink on card", "#FF7A6B", "#1A1C22"],
      ["Liquid Glass dark body ink", "#F5F5F7", "#1A1C22"],
      ["Liquid Glass dark muted ink", "#8E909B", "#1A1C22"],
      // Marché Frais — Light (incl. subtle surfaces & soft badges)
      ["Marché Frais light primary btn", "#FFFFFF", "#147546"],
      ["Marché Frais light brand ink on card", "#116A3F", "#FFFFFF"],
      ["Marché Frais light coral accent on card", "#BD3827", "#FFFFFF"],
      ["Marché Frais light coral accent on soft badge", "#BD3827", "#FFF2F0"],
      ["Marché Frais light body ink", "#17231D", "#FFFFFF"],
      ["Marché Frais light muted ink on subtle", "#5C7065", "#F2F6F2"],
      // Marché Frais — Dark
      ["Marché Frais dark primary btn", "#FFFFFF", "#167A4A"],
      ["Marché Frais dark brand ink on card", "#4AD88D", "#17201B"],
      ["Marché Frais dark coral solid btn", "#FFFFFF", "#C74433"],
      ["Marché Frais dark coral ink on card", "#F68574", "#17201B"],
      ["Marché Frais dark body ink", "#EFF5F1", "#17201B"],
      ["Marché Frais dark muted ink", "#84998D", "#17201B"],
      // Protected .qc-keep-light cashier proof accents on #FFFFFF
      ["Keep-light proof brand ink", "#114B3C", "#FFFFFF"],
      ["Keep-light proof price accent", "#C74120", "#FFFFFF"],
    ];

    const lowerCss = globalsCss.toLowerCase();
    for (const [label, fg, bg] of pairs) {
      if (fg !== "#FFFFFF") {
        assert.ok(lowerCss.includes(fg.toLowerCase()), `${label}: ${fg} manquant dans globals.css`);
      }
      if (bg !== "#FFFFFF") {
        assert.ok(lowerCss.includes(bg.toLowerCase()), `${label}: ${bg} manquant dans globals.css`);
      }
      const ratio = contrastRatio(fg, bg);
      assert.ok(
        ratio >= 4.5,
        `${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 is below WCAG AA 4.5:1`
      );
    }
  });
});
