import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ACCENT_OPTIONS,
  DEFAULT_APPEARANCE,
  DESIGN_REV,
  SURFACE_OPTIONS,
  getContainerMaxWidthClass,
  getThemeColorForAppearance,
  isDarkSurface,
  normalizeAppearance,
  resolveEffectiveSurface,
  type UserAppearanceSettings,
} from "../appearance";

describe("appearance settings & theming", () => {
  it("returns complete defaults when raw input is missing or null", () => {
    assert.deepEqual(normalizeAppearance(undefined), DEFAULT_APPEARANCE);
    assert.deepEqual(normalizeAppearance(null), DEFAULT_APPEARANCE);
    assert.deepEqual(normalizeAppearance({}), DEFAULT_APPEARANCE);
  });

  it("preserves valid custom theme, color, layout, and viewer preferences", () => {
    const custom: UserAppearanceSettings = {
      designStyle: "liquid_glass",
      uiMode: "complet",
      surface: "oled",
      accent: "laurent",
      containerWidth: "wide",
      sidebarPosition: "left",
      flyerGridStyle: "list",
      density: "compact",
      cornerStyle: "sharp",
      fontScale: "lg",
      showRecordsStrip: false,
      showTopDealsStrip: false,
      reduceMotion: true,
      defaultStartTab: "comparer",
      defaultFlyerView: "grid",
      defaultQuickCircle: true,
      defaultShowHotspots: false,
      defaultFullscreenBackdrop: "black",
      autoOpenInspector: false,
      defaultRailCollapsed: true,
      defaultRightDockOpen: false,
      showExpiredOnFlyer: false,
      defaultTimingFilter: "all",
      defaultFavOfferSort: "per_container",
      defaultPromosSort: "discount",
      defaultCompareSort: "unit",
      weightUnit: "lb",
      designRev: DESIGN_REV,
    };
    assert.deepEqual(normalizeAppearance(custom), custom);
    assert.equal(normalizeAppearance({ surface: "mist" }).surface, "mist");
    assert.equal(normalizeAppearance({ designStyle: "fresh_market" }).designStyle, "fresh_market");
    assert.equal(DEFAULT_APPEARANCE.designStyle, "vitrine");
    assert.equal(DEFAULT_APPEARANCE.uiMode, "epure");
  });

  it("sanitizes invalid enum values back to safe defaults", () => {
    const malformed = {
      uiMode: "mega_clutter",
      surface: "neon_invalid",
      accent: "rainbow",
      containerWidth: "huge",
      sidebarPosition: "top",
      flyerGridStyle: "masonry",
      density: "tiny",
      cornerStyle: "circle",
      fontScale: "xxl",
      showRecordsStrip: "yes",
      defaultStartTab: "unknown",
    } as unknown as Partial<UserAppearanceSettings>;

    const result = normalizeAppearance(malformed);
    assert.equal(result.uiMode, DEFAULT_APPEARANCE.uiMode);
    assert.equal(result.surface, DEFAULT_APPEARANCE.surface);
    assert.equal(result.accent, DEFAULT_APPEARANCE.accent);
    assert.equal(result.containerWidth, DEFAULT_APPEARANCE.containerWidth);
    assert.equal(result.sidebarPosition, DEFAULT_APPEARANCE.sidebarPosition);
    assert.equal(result.flyerGridStyle, DEFAULT_APPEARANCE.flyerGridStyle);
    assert.equal(result.density, DEFAULT_APPEARANCE.density);
    assert.equal(result.cornerStyle, DEFAULT_APPEARANCE.cornerStyle);
    assert.equal(result.fontScale, DEFAULT_APPEARANCE.fontScale);
    assert.equal(result.showRecordsStrip, true);
    assert.equal(result.defaultStartTab, "circulaires");
  });

  it("resolves auto surface dynamically according to OS color scheme", () => {
    assert.equal(resolveEffectiveSurface("auto", true), "dark");
    assert.equal(resolveEffectiveSurface("auto", false), "warm");
    assert.equal(resolveEffectiveSurface("oled", false), "oled");
    assert.equal(resolveEffectiveSurface("crisp", true), "crisp");
    assert.equal(isDarkSurface("dark"), true);
    assert.equal(isDarkSurface("oled"), true);
    assert.equal(isDarkSurface("warm"), false);
    assert.equal(isDarkSurface("sand"), false);
  });

  it("computes PWA theme-color and desktop container max-width classes", () => {
    // Style Éditorial QC (l'ancien style par défaut) : mêmes couleurs de barre qu'avant Vitrine.
    const editorial: UserAppearanceSettings = { ...DEFAULT_APPEARANCE, designStyle: "editorial" };
    assert.equal(
      getThemeColorForAppearance({ ...editorial, surface: "warm", accent: "laurent" }),
      "#1D4ED8"
    );
    assert.equal(
      getThemeColorForAppearance({ ...editorial, surface: "dark", accent: "laurent" }),
      "#111615"
    );
    assert.equal(
      getThemeColorForAppearance({ ...editorial, surface: "oled", accent: "foret" }),
      "#050706"
    );
    assert.equal(
      getThemeColorForAppearance({ ...editorial, surface: "auto", accent: "erable" }, true),
      "#111615"
    );

    assert.equal(getContainerMaxWidthClass("compact"), "max-w-[1240px]");
    assert.equal(getContainerMaxWidthClass("standard"), "max-w-[1600px]");
    assert.equal(getContainerMaxWidthClass("wide"), "max-w-none");
  });

  it("exposes unique surface and accent presets", () => {
    assert.equal(new Set(SURFACE_OPTIONS.map((s) => s.id)).size, SURFACE_OPTIONS.length);
    assert.equal(new Set(ACCENT_OPTIONS.map((a) => a.id)).size, ACCENT_OPTIONS.length);
    assert.ok(SURFACE_OPTIONS.length >= 6);
    assert.ok(ACCENT_OPTIONS.length >= 7);
  });
});
