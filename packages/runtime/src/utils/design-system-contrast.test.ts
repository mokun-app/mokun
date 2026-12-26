import { describe, expect, it } from "vitest";

import { repairSystemContrast } from "./design-system-contrast.js";
import { contrastRatio, relativeLuminance } from "./srgb-color.js";

const rgb = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16) / 255,
  Number.parseInt(hex.slice(3, 5), 16) / 255,
  Number.parseInt(hex.slice(5, 7), 16) / 255
];
const ratio = (a: string, b: string): number => contrastRatio(rgb(a), rgb(b));
const declared = (css: string, role: string, block = 0): string =>
  [...css.matchAll(/\{([^{}]*)\}/g)][block]![1]!.match(new RegExp(`--${role}:\\s*([^;]+);`))![1]!;
/** HSL hue in degrees of a hex color. */
function hue(hex: string): number {
  const [r, g, b] = rgb(hex) as [number, number, number];
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const READABLE = `/* Plain */
:root {
  --bg: #fbfaf7;
  --surface: #f2efe8;
  --surface-warm: #e9e4d8;
  --fg: #1d1b16;
  --fg-2: #3a372f;
  --muted: #5a564b;
  --meta: #7d786a;
  --accent: #1f5fbf;
  --accent-on: #ffffff;
  --accent-hover: color-mix(in oklab, var(--accent), black 14%);
  --accent-active: color-mix(in oklab, var(--accent), black 24%);
  --warn: #e8a33d;
}
`;

describe("repairSystemContrast", () => {
  it("returns a readable stylesheet unchanged", () => {
    const out = repairSystemContrast(READABLE);
    expect(out.repairs).toEqual([]);
    expect(out.css).toBe(READABLE);
  });

  it("moves a failing text role in lightness only, to the bar on all its grounds", () => {
    const css = READABLE.replace("--muted: #5a564b", "--muted: #9a8f6a");
    const { css: out, repairs } = repairSystemContrast(css);
    const muted = declared(out, "muted");
    expect(repairs).toHaveLength(1);
    expect(repairs[0]).toMatchObject({ role: "muted", before: "#9a8f6a", after: muted, bar: 4.5 });
    for (const ground of ["#fbfaf7", "#f2efe8", "#e9e4d8"])
      expect(ratio(muted, ground)).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(hue(muted) - hue("#9a8f6a"))).toBeLessThan(4);
    expect(repairs[0]!.ratioBefore).toBeLessThan(4.5);
    expect(repairs[0]!.ratioAfter).toBeGreaterThanOrEqual(4.5);
    // the least change: the next step towards the original no longer reaches the bar
    const nudged = muted.replace(/[0-9a-f]{2}$/, (b) =>
      Math.min(255, Number.parseInt(b, 16) + 3)
        .toString(16)
        .padStart(2, "0")
    );
    expect(
      Math.min(...["#fbfaf7", "#f2efe8", "#e9e4d8"].map((g) => ratio(nudged, g)))
    ).toBeLessThan(4.6);
    expect(out.replace(muted, "#9a8f6a")).toBe(css);
  });

  it("holds meta to the large-text bar on bg and surface only", () => {
    const meta = (value: string): string => READABLE.replace("--meta: #7d786a", `--meta: ${value}`);
    expect(repairSystemContrast(meta("#8f8a7c")).repairs).toEqual([]);
    const { css, repairs } = repairSystemContrast(meta("#b8b2a2"));
    expect(repairs[0]).toMatchObject({ role: "meta", bar: 3 });
    expect(ratio(declared(css, "meta"), "#f2efe8")).toBeGreaterThanOrEqual(3);
  });

  it("never touches a ground, an accent or a status color", () => {
    const css = READABLE.replace("--fg: #1d1b16", "--fg: #aaaaaa").replace(
      "--accent: #1f5fbf",
      "--accent: #7aa2f7"
    );
    const { css: out } = repairSystemContrast(css);
    for (const role of ["bg", "surface", "surface-warm", "accent", "accent-hover", "warn"]) {
      expect(declared(out, role)).toBe(declared(css, role));
    }
    expect(declared(out, "fg")).not.toBe("#aaaaaa");
  });

  it("picks black or white for a failing accent-on, and leaves one no pick can improve", () => {
    const { css } = repairSystemContrast(
      READABLE.replace("--accent: #1f5fbf", "--accent: #f0b429")
    );
    expect(declared(css, "accent-on")).toBe("#000000");
    const mid = READABLE.replace("--accent: #1f5fbf", "--accent: #777777").replace(
      "black",
      "#777777"
    );
    const out = repairSystemContrast(mid);
    expect(out.repairs.every((r) => r.role !== "accent-on" || r.ratioAfter > r.ratioBefore)).toBe(
      true
    );
  });

  it("judges a theme block with the roles it inherits, and declares what it must", () => {
    const css = `${READABLE}
[data-theme="dark"] {
  --bg: #14161c;
  --surface: #1b1e26;
  --surface-warm: #232733;
  --fg: #e8eaf0;
  --accent: #3b6fd0;
}
`;
    const { css: out, repairs } = repairSystemContrast(css);
    const dark = repairs.filter((r) => r.block === '[data-theme="dark"]');
    expect(dark.map((r) => r.role).sort()).toEqual(["fg-2", "muted"]);
    expect(out).toMatch(/\[data-theme="dark"\] \{[^}]*--muted: #[0-9a-f]{6};[^}]*\}/);
    const block = [...out.matchAll(/\{([^{}]*)\}/g)][1]![1]!;
    const get = (role: string): string => new RegExp(`--${role}: (#[0-9a-f]{6})`).exec(block)![1]!;
    for (const role of ["fg-2", "muted"])
      expect(ratio(get(role), "#232733")).toBeGreaterThanOrEqual(4.5);
    expect(block).not.toContain("--meta");
    expect(ratio(declared(out, "meta"), "#1b1e26")).toBeGreaterThanOrEqual(3);
    // the root block is left as it was
    expect(out.slice(0, out.indexOf("[data-theme"))).toBe(css.slice(0, css.indexOf("[data-theme")));
  });

  it("follows aliases and lays translucent grounds over the page color", () => {
    const css = `:root {
  --bg: #ffffff;
  --surface: rgba(255, 255, 255, 0.7);
  --surface-warm: var(--surface);
  --fg: #cccccc;
  --fg-2: var(--fg);
  --muted: #444444;
  --meta: var(--muted);
  --accent: #226;
  --accent-on: #fff;
}`;
    const { css: out, repairs } = repairSystemContrast(css);
    expect(repairs.map((r) => r.role)).toEqual(["fg"]);
    expect(declared(out + ";", "fg-2")).toBe("var(--fg)");
    expect(ratio(declared(out, "fg"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("skips what it cannot read and blocks without roles", () => {
    const css =
      ':root { --bg: oklch(0.99 0 0); --fg: #ddd; --muted: #999 }\n:root[lang="ja"] { --font-body: "Noto"; }';
    expect(repairSystemContrast(css)).toEqual({ css, repairs: [] });
  });
});

describe("relativeLuminance", () => {
  it("is 0 for black and 1 for white, and the ratio of the two is 21", () => {
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(relativeLuminance([1, 1, 1])).toBeCloseTo(1, 10);
    expect(contrastRatio([1, 1, 1], [0, 0, 0])).toBeCloseTo(21, 10);
  });
});
