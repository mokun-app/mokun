import { inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { auroraSpots, renderGlowBackdrop } from "./presentation-backdrop.js";
import { bulletsAsCards } from "./presentation-slide-primitives.js";
import {
  PRESENTATION_THEME_PRESETS,
  mixHex,
  resolvePresentationTheme,
  resolvePresentationThemePreset
} from "./presentation-theme.js";

const spec = (extra: Record<string, unknown>) => ({ title: "t", slides: [], ...extra });

describe("presentation themes", () => {
  it("offers exactly three curated designs", () => {
    expect(Object.keys(PRESENTATION_THEME_PRESETS).sort()).toEqual([
      "editorial",
      "midnight",
      "studio"
    ]);
  });

  it("maps retired and unknown names, case-insensitively", () => {
    expect(resolvePresentationThemePreset(spec({ themePreset: "Graphite" }))).toBe("midnight");
    expect(resolvePresentationThemePreset(spec({ themePreset: "atelier" }))).toBe("editorial");
    expect(resolvePresentationThemePreset(spec({ themePreset: "modern" }))).toBe("studio");
    expect(resolvePresentationThemePreset(spec({ theme: "midnight" }))).toBe("midnight");
    expect(resolvePresentationThemePreset(spec({ themePreset: "neon-dream" }))).toBe("studio");
  });

  it("derives surfaces from the actual colors, so overrides stay coherent", () => {
    const light = resolvePresentationTheme(spec({ themePreset: "studio" }));
    expect(light.dark).toBe(false);
    expect(light.surface).toBe(mixHex("F6F5F1", "FFFFFF", 0.85));
    // A dark background override flips the derived tokens to the dark regime.
    const darkened = resolvePresentationTheme(
      spec({ themePreset: "studio", theme: { background: "101014" } })
    );
    expect(darkened.dark).toBe(true);
    expect(darkened.surface).not.toBe(light.surface);
    // An overridden accent leads the chart palette and picks readable text on it.
    const custom = resolvePresentationTheme(spec({ theme: { accent: "#FFD400" } }));
    expect(custom.chartColors[0]).toBe("FFD400");
    expect(custom.onAccent).toBe("121316");
  });

  it("blends hex colors", () => {
    expect(mixHex("000000", "FFFFFF", 0.5)).toBe("808080");
    expect(mixHex("2B59FF", "FFFFFF", 0)).toBe("2B59FF");
  });
});

describe("glow backdrop", () => {
  it("encodes a valid, deterministic RGB PNG", () => {
    const spots = auroraSpots({ accent: "8F7CFF", accentSecondary: "3EE6D1" }, true);
    const uri = renderGlowBackdrop("0B0B12", spots, 64, 36);
    expect(uri).toBe(renderGlowBackdrop("0B0B12", spots, 64, 36));
    const png = Buffer.from(uri.replace(/^image\/png;base64,/, ""), "base64");
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(64);
    expect(png.readUInt32BE(20)).toBe(36);
    const idatStart = png.indexOf("IDAT") + 4;
    const idatLength = png.readUInt32BE(idatStart - 8);
    const raw = inflateSync(png.subarray(idatStart, idatStart + idatLength));
    expect(raw.length).toBe((64 * 3 + 1) * 36);
  });
});

describe("bullet card grid", () => {
  it("groups short parallel points with their sub-points", () => {
    const cards = bulletsAsCards([
      { text: "Pilot" },
      { text: "Two teams", level: 1 },
      { text: "Harden" },
      { text: "Launch" }
    ]);
    expect(cards).toEqual([
      { title: "Pilot", details: ["Two teams"] },
      { title: "Harden", details: [] },
      { title: "Launch", details: [] }
    ]);
  });

  it("keeps lists for prose, deep nesting, or too many points", () => {
    expect(bulletsAsCards([{ text: "Only one" }])).toBeNull();
    expect(bulletsAsCards([{ text: "a" }, { text: "b", level: 2 }])).toBeNull();
    expect(bulletsAsCards(Array.from({ length: 7 }, (_, i) => ({ text: `p${i}` })))).toBeNull();
    expect(bulletsAsCards([{ text: "x".repeat(120) }, { text: "y" }])).toBeNull();
  });
});
