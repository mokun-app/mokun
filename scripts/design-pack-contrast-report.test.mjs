import { describe, expect, it } from "vitest";
import {
  classify,
  designedPairs,
  linkSystem,
  rankTemplates,
  regressions,
  renderSummary,
  roleOf,
  sampleSlides,
  weakVariants,
  summarizeTemplate
} from "./design-pack-contrast-report.mjs";

const ROLES = {
  bg: "#101820",
  surface: "#1a2630",
  fg: "#f2f2f2",
  "fg-2": "#d0d0d0",
  muted: "#8899aa",
  accent: "#ffd166",
  "accent-on": "#101820",
  "accent-hover": "#ffe08a"
};

const finding = (path, fg, bg, ratio = 2) => ({ path, text: "sample", fg, bg, ratio, needs: 4.5 });

describe("linkSystem", () => {
  it("links the stylesheet after the real head, not after a style tag named in a comment", () => {
    const html = "<!-- <style> --><html><head><title>t</title></head><body></body></html>";
    const out = linkSystem(html, "/ds/tokens.css", null);
    expect(out.indexOf("<head>")).toBeLessThan(
      out.indexOf('<link rel="stylesheet" href="/ds/tokens.css">')
    );
    expect(out.indexOf('<link rel="stylesheet"')).toBeLessThan(out.indexOf("<title>"));
  });

  it("sets or replaces the theme on html", () => {
    expect(linkSystem("<html lang=en><head></head></html>", "/x.css", "dark")).toContain(
      '<html data-theme="dark" lang=en>'
    );
    const replaced = linkSystem('<html data-theme="light"><head></head></html>', "/x.css", "dark");
    expect(replaced).toContain('<html data-theme="dark">');
    expect(replaced).not.toContain("light");
  });
});

describe("sampleSlides", () => {
  it("keeps a short deck whole and spreads a long one over first to last", () => {
    expect(sampleSlides(0, 6)).toEqual([0]);
    expect(sampleSlides(4, 6)).toEqual([1, 2, 3, 4]);
    const spread = sampleSlides(20, 5);
    expect(spread[0]).toBe(1);
    expect(spread.at(-1)).toBe(20);
    expect(spread).toHaveLength(5);
  });
});

describe("regressions", () => {
  it("keeps the failures a slide has with a system and not without", () => {
    const plain = [{ slide: 1, findings: [finding("a", "#000", "#111")] }];
    const variant = [
      { slide: 1, findings: [finding("a", "#000", "#111"), finding("b", "#222", "#111")] },
      { slide: 2, findings: [finding("a", "#000", "#111")] }
    ];
    expect(regressions(plain, variant).map((r) => `${r.slide}:${r.path}`)).toEqual(["1:b", "2:a"]);
  });
});

describe("roles and classes", () => {
  it("names an exact role, a near one, and neither", () => {
    expect(roleOf("#ffd166", ROLES)).toMatchObject({ role: "accent", exact: true });
    expect(roleOf("#101820", ROLES).all).toEqual(["bg", "accent-on"]);
    expect(roleOf("#ffd170", ROLES)).toMatchObject({ role: "accent", exact: false });
    expect(roleOf("#00ff00", ROLES)).toBeNull();
  });

  it("separates a system's own failing pairing from the template mappings", () => {
    expect(classify(finding("p", "#8899aa", "#1a2630"), ROLES).kind).toBe("system");
    expect(classify(finding("p", "#f2f2f2", "#ffd166"), ROLES)).toMatchObject({
      kind: "template",
      cls: "ink on accent"
    });
    expect(classify(finding("p", "#f2f2f2", "#f2f2f2"), ROLES).cls).toBe(
      "same role as text and ground"
    );
    expect(classify({ ...finding("p", "#fcfcfc", "#ffffff"), canvas: true }, ROLES).cls).toBe(
      "no page background (white canvas)"
    );
    expect(classify(finding("p", "#00ff00", "#101820"), ROLES).cls).toBe("derived text color");
  });

  it("names the white/black literal ground and the status-color ground from the declaration and the roles", () => {
    const pure = "color-mix(in srgb, oklch(from var(--fg) 1 0 h) 55%, transparent)";
    expect(classify(finding("p", "#f2f2f2", "#8e8e8e"), ROLES, { bgDecl: pure }).cls).toBe(
      "text on a pure white/black ground"
    );
    const roles = { ...ROLES, warn: "#f1c21b" };
    expect(classify(finding("p", "#f2f2f2", "#f1c21b"), roles).cls).toBe(
      "ink on a status-color ground"
    );
  });

  it("calls a fading of text a fade, and ignores one-step color rounding", () => {
    expect(classify(finding("p", "#7a7f88", "#101820"), ROLES, { faded: true }).cls).toBe(
      "faded text (opacity or alpha) on a role ground"
    );
    expect(classify(finding("p", "#f2f2f1", "#101821"), ROLES).bgLabel).toBe("bg");
  });

  it("keeps a tinted surface under a role pair the system itself fails on the system side", () => {
    const failing = (fg, bg) => fg === "muted" && bg === "surface";
    const tinted = finding("p", "#8899aa", "#1d2a35");
    expect(classify(tinted, ROLES, {}, failing)).toMatchObject({ kind: "system" });
    expect(classify(tinted, ROLES, {}, () => false)).toMatchObject({ cls: "derived ground" });
  });

  it("reads a color two roles share as either, so accent-on on the accent is the system's pair", () => {
    const roles = { ...ROLES, "accent-on": ROLES.bg };
    expect(classify(finding("p", "#101820", "#ffd166"), roles)).toMatchObject({ kind: "system" });
  });

  it("pairs text roles with surfaces and accent-on with the accent only", () => {
    const pairs = designedPairs().map(([fg, bg]) => `${fg}/${bg}`);
    expect(pairs).toContain("muted/surface");
    expect(pairs).toContain("accent-on/accent");
    expect(pairs).not.toContain("fg/accent");
  });
});

describe("weakVariants", () => {
  it("flags a variant whose body text fails on its main grounds, not one that only fails on meta text", () => {
    const weak = weakVariants({
      dusk: { light: [{ pair: "fg on surface" }], dark: [{ pair: "meta on bg" }] }
    });
    expect([...weak]).toEqual(["dusk/light"]);
  });
});

describe("report", () => {
  const rolesOf = () => ROLES;
  const template = (id, paths) =>
    summarizeTemplate(
      {
        skill: "design-website",
        id,
        outputType: "website",
        plain: [{ slide: 0, findings: [] }],
        variants: [
          {
            system: "night",
            theme: "light",
            slides: [
              { slide: 0, findings: paths.map((p) => finding(p, "#f2f2f2", "#ffd166", 1.4)) }
            ]
          }
        ]
      },
      { rolesOf }
    );

  it("counts template-side regressions and ranks the worst template first", () => {
    const ranked = rankTemplates([template("calm", ["a"]), template("noisy", ["a", "b", "c"])]);
    expect(ranked.map((t) => [t.id, t.regressions, t.distinctElements])).toEqual([
      ["noisy", 3, 3],
      ["calm", 1, 1]
    ]);
    const summary = renderSummary({
      systems: ["night"],
      darkSystems: [],
      templates: ranked,
      intrinsic: {}
    });
    expect(summary).toContain("| ink on accent | 4 | 2 |");
    expect(summary).toContain("design-website/noisy");
  });
});
