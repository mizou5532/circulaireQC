import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import {
  ACCENT_OPTIONS,
  DEFAULT_APPEARANCE,
  DESIGN_REV,
  getAccentOptionsForDesign,
  getSurfaceOptionsForDesign,
  getThemeColorForAppearance,
  migrateAppearance,
  normalizeAppearance,
  type UserAppearanceSettings,
} from "../appearance";

const srcRoot = join(__dirname, "..", "..");
const globalsCss = readFileSync(join(srcRoot, "app", "globals.css"), "utf8");
const vitrineCss = readFileSync(join(srcRoot, "app", "vitrine.css"), "utf8");
/** Toutes les feuilles de style de Vitrine : `vitrine.css` (couleurs, menus), puis une par groupe d'écrans. */
const vitrineSheets = readdirSync(join(srcRoot, "app"))
  .filter((f) => /^vitrine.*\.css$/.test(f))
  .map((f) => readFileSync(join(srcRoot, "app", f), "utf8"));
const layoutTsx = readFileSync(join(srcRoot, "app", "layout.tsx"), "utf8");
const appShellTsx = readFileSync(join(srcRoot, "components", "AppShell.tsx"), "utf8");

/* ------------------------------------------------------------------ */
/* Petit lecteur de variables CSS : on teste les vraies valeurs.       */
/* ------------------------------------------------------------------ */

type RootAttrs = { design: string; surface: string; mode: "light" | "dark"; accent: string };

/** Valeurs de variables actives sur :root pour un réglage donné (même cascade que le navigateur). */
function rootVars(attrs: RootAttrs): Map<string, string> {
  const css = `${globalsCss}\n${vitrineCss}`.replace(/\/\*[\s\S]*?\*\//g, "");
  const attrValue: Record<string, string> = {
    "data-design": attrs.design,
    "data-surface": attrs.surface,
    "data-color-mode": attrs.mode,
    "data-accent": attrs.accent,
  };
  const found: Array<{ spec: number; order: number; body: string }> = [];
  let order = 0;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    order += 1;
    for (const rawSelector of m[1].split(",")) {
      const selector = rawSelector.trim();
      if (!/^:root(\[[^\]]+\])*$/.test(selector)) continue;
      const conds = [...selector.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)];
      const ok = conds.every(([, name, value]) =>
        value === undefined ? attrValue[name] !== undefined : attrValue[name] === value
      );
      if (ok) found.push({ spec: conds.length, order, body: m[2] });
    }
  }
  found.sort((a, b) => a.spec - b.spec || a.order - b.order);
  const vars = new Map<string, string>();
  for (const f of found) {
    for (const d of f.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars.set(d[1], d[2].trim());
  }
  return vars;
}

function toRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  assert.match(h, /^[0-9a-f]{6}$/i, `couleur pleine attendue, reçu ${hex}`);
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function contrast(fg: string, bg: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = toRgb(hex).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(fg), lum(bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("Vitrine : style par défaut et passage des profils existants", () => {
  it("est le style des nouveaux visiteurs, en clair, avec la couleur de départ", () => {
    assert.equal(DEFAULT_APPEARANCE.designStyle, "vitrine");
    assert.equal(DEFAULT_APPEARANCE.designRev, DESIGN_REV);
    assert.deepEqual(migrateAppearance(undefined), DEFAULT_APPEARANCE);
    assert.deepEqual(migrateAppearance(null), DEFAULT_APPEARANCE);
  });

  it("fait passer une seule fois un ancien profil à Vitrine, sans toucher à ses autres réglages", () => {
    const old = {
      designStyle: "editorial",
      uiMode: "complet",
      surface: "dark",
      accent: "prune",
      fontScale: "lg",
      weightUnit: "lb",
      reduceMotion: true,
    } as Partial<UserAppearanceSettings>;
    const migrated = migrateAppearance(old);
    assert.equal(migrated.designStyle, "vitrine");
    assert.equal(migrated.designRev, DESIGN_REV);
    assert.equal(migrated.uiMode, "complet");
    assert.equal(migrated.surface, "dark");
    assert.equal(migrated.accent, "prune");
    assert.equal(migrated.fontScale, "lg");
    assert.equal(migrated.weightUnit, "lb");
    assert.equal(migrated.reduceMotion, true);
  });

  it("respecte ensuite le style choisi dans les Réglages, même après un rechargement", () => {
    for (const designStyle of ["editorial", "liquid_glass", "fresh_market", "vitrine"] as const) {
      const chosen = normalizeAppearance({ ...migrateAppearance(null), designStyle });
      const reloaded = migrateAppearance(JSON.parse(JSON.stringify(chosen)));
      assert.equal(reloaded.designStyle, designStyle);
    }
  });

  it("branche le passage à Vitrine dans la relecture du profil", () => {
    assert.ok(appShellTsx.includes("appearance: migrateAppearance(raw.appearance)"));
  });
});

describe("Vitrine : aucun éclair de couleur avant le chargement", () => {
  const script = (/APPEARANCE_BOOTSTRAP_SCRIPT = `([\s\S]*?)`;/.exec(layoutTsx)?.[1] ?? "").replaceAll(
    "${DESIGN_REV}",
    String(DESIGN_REV)
  );

  function boot(stored: unknown, prefersDark = false): Record<string, string> {
    const dataset: Record<string, string> = {
      design: "vitrine",
      surface: "warm",
      colorMode: "light",
      accent: "foret",
    };
    runInNewContext(script, {
      localStorage: { getItem: () => (stored === null ? null : JSON.stringify(stored)) },
      window: { matchMedia: () => ({ matches: prefersDark }) },
      document: { documentElement: { dataset }, querySelector: () => null },
      JSON,
    });
    return dataset;
  }

  it("la page part en Vitrine clair, avec toutes ses variables actives", () => {
    assert.ok(script.length > 100, "script de départ introuvable dans layout.tsx");
    for (const attr of [
      'data-design="vitrine"',
      'data-surface="warm"',
      'data-color-mode="light"',
      'data-accent="foret"',
    ]) {
      assert.ok(layoutTsx.includes(attr), `${attr} manque sur <html>`);
    }
    assert.deepEqual(boot(null), {
      design: "vitrine",
      surface: "warm",
      colorMode: "light",
      accent: "foret",
    });
  });

  it("le script de départ donne le même style que la relecture du profil", () => {
    const cases: Array<Partial<UserAppearanceSettings>> = [
      { designStyle: "editorial" },
      { designStyle: "editorial", designRev: DESIGN_REV },
      { designStyle: "liquid_glass", surface: "dark" },
      { designStyle: "fresh_market", surface: "oled", designRev: DESIGN_REV },
      { designStyle: "vitrine", surface: "auto", designRev: DESIGN_REV },
    ];
    for (const stored of cases) {
      for (const dark of [false, true]) {
        const seen = boot(stored, dark);
        const expected = migrateAppearance(stored);
        assert.equal(seen.design, expected.designStyle, JSON.stringify(stored));
        const wantsDark =
          expected.surface === "dark" ||
          expected.surface === "oled" ||
          (expected.surface === "auto" && dark);
        assert.equal(seen.colorMode, wantsDark ? "dark" : "light", JSON.stringify(stored));
      }
    }
  });

  it("la barre du téléphone prend la couleur de la page", () => {
    const at = (surface: UserAppearanceSettings["surface"], prefersDark = false) =>
      getThemeColorForAppearance({ ...DEFAULT_APPEARANCE, surface }, prefersDark).toLowerCase();
    for (const [surface, mode] of [
      ["warm", "light"],
      ["mist", "light"],
      ["crisp", "light"],
      ["sand", "light"],
      ["dark", "dark"],
      ["oled", "dark"],
    ] as const) {
      const vars = rootVars({ design: "vitrine", surface, mode, accent: "foret" });
      assert.equal(at(surface), vars.get("--bg-paper"), surface);
    }
    assert.equal(at("auto", true), at("dark"));
    assert.equal(at("auto", false), at("warm"));
  });
});

describe("Vitrine : couleurs lisibles (4,5 pour 1 au moins)", () => {
  const surfaces = [
    ["warm", "light"],
    ["mist", "light"],
    ["crisp", "light"],
    ["sand", "light"],
    ["dark", "dark"],
    ["oled", "dark"],
  ] as const;

  for (const [surface, mode] of surfaces) {
    it(`fond « ${surface} », avec chaque couleur d'accent`, () => {
      for (const { id: accent } of ACCENT_OPTIONS) {
        const v = rootVars({ design: "vitrine", surface, mode, accent });
        const get = (name: string) => {
          const value = v.get(name);
          assert.ok(value, `${name} manque (${surface}, ${accent})`);
          return value;
        };
        const check = (what: string, fg: string, bg: string) => {
          const ratio = contrast(fg, bg);
          assert.ok(
            ratio >= 4.5,
            `${what} (${surface}, ${accent}) : ${fg} sur ${bg} = ${ratio.toFixed(2)}`
          );
        };
        for (const bg of ["--bg-paper", "--bg-card", "--bg-subtle", "--bg-input"]) {
          for (const fg of ["--ink-primary", "--ink-secondary", "--ink-muted"]) {
            check(`${fg} sur ${bg}`, get(fg), get(bg));
          }
        }
        for (const bg of ["--bg-paper", "--bg-card"]) {
          check(`accent sur ${bg}`, get("--brand-ink"), get(bg));
          check(`prix sur ${bg}`, get("--accent-maple"), get(bg));
          check(`bonne nouvelle sur ${bg}`, get("--vt-ok"), get(bg));
          check(`attention sur ${bg}`, get("--accent-amber-ink"), get(bg));
        }
        check("bouton principal", "#ffffff", get("--brand-solid"));
        check("bouton principal survolé", "#ffffff", get("--brand-forest-hover"));
        check("pastille orangée", "#ffffff", get("--accent-maple-solid"));
      }
    });
  }
});

describe("Vitrine : réglages et anciens styles", () => {
  it("relie toutes les anciennes couleurs aux siennes, comme les autres styles", () => {
    const bridges = globalsCss.match(/:is\(:root\[data-surface\]:not\(\[data-surface="warm"\]\)[^)]*\)/g);
    assert.ok(bridges && bridges.length >= 15);
    for (const b of bridges) {
      assert.ok(b.includes(':root[data-design="vitrine"]'), `règle non reliée : ${b}`);
    }
  });

  it("ne change rien aux trois autres styles", () => {
    const withoutComments = vitrineSheets.join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of withoutComments.matchAll(/([^{}]+)\{/g)) {
      for (const sel of m[1].split(/,(?![^(]*\))/)) {
        const s = sel.trim();
        if (!s || s.startsWith("@") || /^(from|to|\d+%)$/.test(s)) continue;
        assert.ok(
          s.includes('[data-design="vitrine"]') || /(^|[\s>+~(])\.vt-/.test(s),
          `règle qui déborde de Vitrine : ${s}`
        );
      }
    }
  });

  it("ne donne jamais le même nom à deux choses : une classe est définie dans une seule feuille", () => {
    // Les feuilles se chargent l'une après l'autre : la page d'une circulaire (lecteur) et la page
    // d'un onglet s'appelaient toutes deux « .vt-page », et les onglets devenaient gris.
    const owner = new Map<string, number>();
    vitrineSheets.forEach((sheet, i) => {
      for (const m of sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)) {
        for (const sel of m[1].split(/,(?![^(]*\))/)) {
          const name = sel.trim();
          if (!/^\.vt-[a-z-]+$/.test(name)) continue;
          assert.ok((owner.get(name) ?? i) === i, `${name} est définie dans deux feuilles`);
          owner.set(name, i);
        }
      }
    });
    assert.ok(owner.size > 100);
  });

  // Déc. 2026 : le bouton « preuve » d'une offre portait la classe de l'écran Imbattable et s'envolait dans un coin.
  it("ne donne la classe d'un écran entier qu'à un écran entier, jamais à un bouton", () => {
    const css = vitrineSheets.join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
    const screens = [...css.matchAll(/(?:^|\})\s*\.(vt-[\w-]+)\s*\{([^}]*)\}/g)]
      .filter(([, , body]) => /position:\s*fixed/.test(body) && /inset:\s*0/.test(body))
      .map(([, name]) => name);
    assert.ok(screens.includes("vt-proof") && screens.includes("vt-product"), `écrans trouvés : ${screens.join(", ")}`);
    const folder = join(srcRoot, "components", "vitrine");
    const wrong = readdirSync(folder)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) =>
        [...readFileSync(join(folder, f), "utf8").matchAll(/<(\w+)\b(?:(?!<\w)[\s\S])*?className="([^"]*)"/g)]
          .filter(([, tag, classes]) => !/^(div|section)$/.test(tag) && classes.split(" ").some((c) => screens.includes(c)))
          .map(([, tag, classes]) => `${f} : <${tag} ${classes}>`)
      );
    assert.deepEqual(wrong, []);
  });

  it("montre les vraies couleurs de Vitrine dans les Réglages", () => {
    const accents = getAccentOptionsForDesign("vitrine");
    assert.deepEqual(accents.map((a) => a.id), ACCENT_OPTIONS.map((a) => a.id));
    for (const a of accents) {
      const light = rootVars({ design: "vitrine", surface: "warm", mode: "light", accent: a.id });
      const dark = rootVars({ design: "vitrine", surface: "dark", mode: "dark", accent: a.id });
      assert.equal(a.primary.toLowerCase(), light.get("--brand-solid"), a.id);
      assert.equal(a.primaryDarkMode.toLowerCase(), dark.get("--brand-ink"), a.id);
      assert.equal(a.accent.toLowerCase(), light.get("--accent-maple"), a.id);
    }
    assert.equal(new Set(accents.map((a) => a.label)).size, accents.length);
    assert.equal(getAccentOptionsForDesign("editorial"), ACCENT_OPTIONS);

    const surfaces = getSurfaceOptionsForDesign("vitrine");
    for (const s of surfaces.filter((x) => x.id !== "auto")) {
      const mode = s.id === "dark" || s.id === "oled" ? "dark" : "light";
      const vars = rootVars({ design: "vitrine", surface: s.id, mode, accent: "foret" });
      assert.equal(s.previewBg.toLowerCase(), vars.get("--bg-paper"), s.id);
      assert.equal(s.previewCard.toLowerCase(), vars.get("--bg-card"), s.id);
    }
  });
});
