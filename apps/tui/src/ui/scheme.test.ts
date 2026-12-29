import { parseColor, type RgbColor } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { contrast, schemeFor } from "./scheme.js";

const rgb = (hex: string): RgbColor => ({
  r: Number.parseInt(hex.slice(0, 2), 16),
  g: Number.parseInt(hex.slice(2, 4), 16),
  b: Number.parseInt(hex.slice(4, 6), 16)
});

/** Grounds and text of widespread terminal themes, from black over mid tones to white. */
const THEMES: ReadonlyArray<readonly [name: string, background: string, foreground: string]> = [
  ["black", "000000", "ffffff"],
  ["white", "ffffff", "000000"],
  ["Dracula", "282a36", "f8f8f2"],
  ["Nord", "2e3440", "d8dee9"],
  ["Gruvbox dark", "282828", "ebdbb2"],
  ["Gruvbox light", "fbf1c7", "3c3836"],
  ["Solarized dark", "002b36", "839496"],
  ["Solarized light", "fdf6e3", "657b83"],
  ["Tokyo Night", "1a1b26", "c0caf5"],
  ["Catppuccin Mocha", "1e1e2e", "cdd6f4"],
  ["Catppuccin Latte", "eff1f5", "4c4f69"],
  ["Rosé Pine Dawn", "faf4ed", "575279"],
  ["Matrix green", "000000", "00ff00"],
  ["Ubuntu", "300a24", "eeeeec"],
  ["Ocean", "224fbc", "ffffff"],
  ["Grass", "13773d", "fff0a5"],
  ["Red Sands", "7a251e", "d7c9a7"],
  ["Man Page", "fef49c", "000000"]
];

describe("schemeFor", () => {
  it.each(THEMES)("reads on %s", (_name, background, foreground) => {
    const scheme = schemeFor({ background: rgb(background), foreground: rgb(foreground) });
    const ground = parseColor(`#${background}`);
    const ink = parseColor(`#${foreground}`);
    const own = contrast(ink, ground);
    for (const under of [ground, scheme.band!, scheme.side!]) {
      expect(contrast(scheme.brand, under)).toBeGreaterThanOrEqual(1.8);
      for (const role of ["accent", "success", "danger", "warning"] as const) {
        expect(contrast(scheme[role], under), role).toBeGreaterThanOrEqual(3.3);
      }
      // Quiet text never reads worse than the theme's own text allows.
      expect(contrast(scheme.muted!, under)).toBeGreaterThanOrEqual(Math.min(3.9, own * 0.79));
    }
    expect(contrast(ink, scheme.band!)).toBeGreaterThanOrEqual(own * 0.79);
    for (const under of [scheme.selected!, scheme.added!, scheme.removed!]) {
      expect(contrast(ink, under)).toBeGreaterThanOrEqual(own * 0.79);
    }
  });

  it("guesses no ground for a terminal that does not say", () => {
    const { band, selected, muted, brand, accent } = schemeFor({});
    expect([band, selected, muted]).toEqual([null, null, null]);
    for (const ground of ["#000000", "#ffffff"]) {
      expect(contrast(brand, parseColor(ground))).toBeGreaterThanOrEqual(1.8);
      expect(contrast(accent, parseColor(ground))).toBeGreaterThanOrEqual(3);
    }
  });
});
