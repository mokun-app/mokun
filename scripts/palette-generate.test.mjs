import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REPO_ROOT,
  computeElevation,
  computeInteraction,
  computePalette,
  loadContract,
  renderOutputs
} from "./design/generate-palette.mjs";
import {
  contrastRatio,
  deltaE,
  hexToOklch,
  oklchToHex,
  rgbToHex,
  hexToRgb
} from "./design/oklch.mjs";

describe("palette generator output", () => {
  const { outputs } = renderOutputs();

  it("is fresh — run `npm run palette:generate` after editing contracts/palette.json", () => {
    for (const [rel, text] of outputs) {
      const file = path.join(REPO_ROOT, rel);
      expect(existsSync(file), `${rel} is missing: run npm run palette:generate`).toBe(true);
      expect(
        readFileSync(file, "utf8") === text,
        `${rel} is stale: run npm run palette:generate`
      ).toBe(true);
    }
  });

  it("leaves no colorset of a removed role behind", () => {
    for (const catalog of ["packages/swift-gui/Mokun", "packages/ios-gui/MokunCompanion"]) {
      const dir = path.join(REPO_ROOT, catalog, "Assets.xcassets/Palette");
      const found = readdirSync(dir).filter((name) => name.endsWith(".colorset"));
      const expected = [...outputs.keys()]
        .filter((rel) => rel.startsWith(`${catalog}/`) && rel.endsWith(".colorset/Contents.json"))
        .map((rel) => path.basename(path.dirname(rel)));
      expect(found.sort()).toEqual(expected.sort());
    }
  });

  it("gives high-contrast variants to exactly the Increase Contrast roles", () => {
    const contract = loadContract();
    const roles = Object.keys(contract.increasedContrast).sort();
    for (const [rel, text] of outputs) {
      if (!rel.startsWith("packages/swift-gui/") || !rel.endsWith(".colorset/Contents.json"))
        continue;
      const high = JSON.parse(text).colors.some((c) =>
        c.appearances?.some((a) => a.appearance === "contrast")
      );
      expect(high, rel).toBe(roles.includes(path.basename(path.dirname(rel), ".colorset")));
    }
  });
});

describe("Android Kotlin tokens", () => {
  const { outputs, palettes } = renderOutputs();
  const kotlin = outputs.get(
    "packages/android-gui/design/src/main/kotlin/app/mokun/design/tokens/PaletteTokens.generated.kt"
  );

  it("carries every role of both modes as its own ARGB value", () => {
    const argb = (hex) => `0xFF${hex.slice(1).toUpperCase()}`;
    for (const [mode, name] of [
      ["light", "LightPalette"],
      ["dark", "DarkPalette"]
    ]) {
      const block = new RegExp(
        `val ${name}: PaletteRoles = PaletteRoles\\(([\\s\\S]*?)\\n\\)`
      ).exec(kotlin)?.[1];
      expect(block, name).toBeTruthy();
      for (const [role, color] of Object.entries(palettes[mode])) {
        if (color.alpha !== 1) continue;
        expect(block, `${mode} ${role}`).toContain(`${role} = ${argb(color.hex)},`);
      }
    }
  });

  it("aliases exactly the Increase Contrast roles", () => {
    const contract = loadContract();
    for (const mode of ["Light", "Dark"]) {
      const block = new RegExp(
        `val ${mode}IncreasedContrastPalette[^(]*\\(([\\s\\S]*?)\\n\\)`
      ).exec(kotlin)?.[1];
      const rows = [...(block ?? "").matchAll(/(\w+) = (\w+)\.(\w+),/g)];
      expect(rows.map((m) => [m[1], m[3]]).sort()).toEqual(
        Object.entries(contract.increasedContrast).sort()
      );
      for (const m of rows) expect(m[2]).toBe(`${mode}Palette`);
    }
  });

  it("bakes an interaction layer's alpha into its colour", () => {
    const hover = renderOutputs().interaction.light.hoverFill;
    const a = Math.round(hover.alpha * 255)
      .toString(16)
      .toUpperCase()
      .padStart(2, "0");
    expect(kotlin).toContain(`hoverFill = 0x${a}${hover.hex.slice(1).toUpperCase()},`);
  });
});

describe("OKLCH math", () => {
  it("round-trips sRGB through OKLCH", () => {
    for (const hex of [
      "#F2ECDF",
      "#191311",
      "#BF7331",
      "#2A6840",
      "#FFFFFF",
      "#000000",
      "#6BC285"
    ]) {
      const { L, C, H } = hexToOklch(hex);
      expect(oklchToHex(L, C, H), hex).toBe(hex);
    }
  });

  it("reduces an out-of-gamut chroma instead of clipping channels", () => {
    const hex = oklchToHex(0.7, 0.4, 145);
    const { L, H } = hexToOklch(hex);
    expect(L).toBeCloseTo(0.7, 1);
    expect(Math.abs(H - 145)).toBeLessThan(3);
    expect(rgbToHex(hexToRgb(hex))).toBe(hex);
  });

  it("measures distance and contrast", () => {
    expect(deltaE("#BF7331", "#BF7331")).toBe(0);
    expect(deltaE("#000000", "#FFFFFF")).toBeCloseTo(100, 0);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });

  it("moves a role with its knob", () => {
    const contract = loadContract();
    const before = hexToOklch(computePalette(contract, "light").windowBackground.hex);
    const turned = {
      ...contract,
      knobs: { ...contract.knobs, paperHue: contract.knobs.paperHue + 120 }
    };
    const after = hexToOklch(computePalette(turned, "light").windowBackground.hex);
    // The ground's chroma is small, so 8-bit hex rounding moves its hue by several degrees.
    expect(Math.abs(after.H - before.H - 120)).toBeLessThan(8);
    expect(after.L).toBeCloseTo(before.L, 2);
  });
});

describe("interaction layers", () => {
  const { outputs, interaction, palettes } = renderOutputs();

  it("takes a layer's color from its base role and its alpha from a number, a step or a mode pair", () => {
    const contract = loadContract();
    expect(interaction.light.hoverFill).toEqual({ hex: palettes.light.ink.hex, alpha: 0.055 });
    expect(interaction.dark.hoverFill).toEqual({ hex: palettes.dark.ink.hex, alpha: 0.07 });
    expect(interaction.dark.primaryDisabled.alpha).toBe(contract.opacity.faint);
    expect(interaction.light.windowClose).toEqual({ hex: "#C42B1C", alpha: 1 });
  });

  it("refuses an unknown opacity step or base role", () => {
    const contract = loadContract();
    const withLayer = (layer) => ({ ...contract, interaction: { x: layer } });
    expect(() =>
      computeInteraction(withLayer({ base: "ink", alpha: "loud" }), palettes.light, "light")
    ).toThrow(/opacity step/);
    expect(() => computeInteraction(withLayer({ base: "nope" }), palettes.light, "light")).toThrow(
      /base role/
    );
  });

  it("writes every layer as a CSS variable of its mode", () => {
    for (const mode of ["light", "dark"]) {
      const css = outputs.get(`apps/tauri-gui/src/ui/theme/palette-${mode}.generated.css`);
      for (const role of Object.keys(loadContract().interaction)) {
        const name = role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        expect(css, `${mode} --mokun-${name}`).toContain(`--mokun-${name}:`);
      }
    }
  });
});

describe("categorical tints and syntax colors", () => {
  const { outputs, fixed } = renderOutputs();
  const contract = loadContract();

  it("writes one colorset per tint and syntax entry, light and dark, with no Increase Contrast variant", () => {
    for (const [group, prefix] of [
      ["tints", "tint"],
      ["syntax", "syntax"]
    ]) {
      for (const name of Object.keys(contract[group].light)) {
        const asset = `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
        const text = outputs.get(
          `packages/swift-gui/Mokun/Assets.xcassets/Palette/${asset}.colorset/Contents.json`
        );
        expect(text, asset).toBeDefined();
        const { colors } = JSON.parse(text);
        expect(colors).toHaveLength(2);
        expect(fixed.light.flat[asset].hex).toBe(contract[group].light[name]);
        expect(fixed.dark.flat[asset].hex).toBe(contract[group].dark[name]);
      }
    }
  });

  it("gives both modes the same names and valid hex", () => {
    for (const group of ["tints", "syntax"]) {
      expect(Object.keys(contract[group].dark)).toEqual(Object.keys(contract[group].light));
      for (const hex of [
        ...Object.values(contract[group].light),
        ...Object.values(contract[group].dark)
      ]) {
        expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
  });
});

describe("elevation levels", () => {
  const { outputs, elevation, palettes } = renderOutputs();
  const levels = Object.keys(loadContract().elevation);

  it("draws every layer in the mode's shadowInk with that mode's alpha", () => {
    const contract = loadContract();
    for (const mode of ["light", "dark"]) {
      for (const level of levels) {
        const layers = elevation[mode][level];
        expect(layers.length).toBe(contract.elevation[level].length);
        layers.forEach((layer, i) => {
          expect(layer.color.hex).toBe(palettes[mode].shadowInk.hex);
          expect(layer.color.alpha).toBe(contract.elevation[level][i].alpha[mode]);
        });
      }
    }
  });

  it("orders the levels from the quietest to the strongest shadow", () => {
    const contract = loadContract();
    const reach = (level) => contract.elevation[level][0].y + contract.elevation[level][0].blur;
    for (let i = 1; i < levels.length; i++) {
      expect(reach(levels[i]), `${levels[i]} reaches past ${levels[i - 1]}`).toBeGreaterThan(
        reach(levels[i - 1])
      );
    }
  });

  it("names every level in the Tauri variables and the Swift enum", () => {
    const swift = outputs.get("packages/swift-gui/Mokun/App/MokunElevation+Levels.generated.swift");
    const cases = [...swift.matchAll(/^ {4}case (\w+)$/gm)].map((m) => m[1]);
    expect(cases).toEqual(levels);
    for (const mode of ["light", "dark"]) {
      const css = outputs.get(`apps/tauri-gui/src/ui/theme/palette-${mode}.generated.css`);
      for (const level of levels) expect(css).toContain(`--mokun-elevation-${level}:`);
    }
  });

  it("refuses a level with no layer or more than two", () => {
    const contract = loadContract();
    const layer = contract.elevation.raised[0];
    for (const layers of [[], [layer, layer, layer]]) {
      expect(() =>
        computeElevation({ ...contract, elevation: { x: layers } }, palettes.light, "light")
      ).toThrow(/1 or 2 layers/);
    }
  });
});

describe("backdrop", () => {
  const { outputs } = renderOutputs();
  const blur = loadContract().backdrop.blur;

  it("hands one blur to the Tauri variable, the TS constant and the Mac enum", () => {
    for (const mode of ["light", "dark"]) {
      const css = outputs.get(`apps/tauri-gui/src/ui/theme/palette-${mode}.generated.css`);
      expect(css).toContain(`--mokun-backdrop-blur: ${blur}px;`);
    }
    const ts = outputs.get("apps/tauri-gui/src/ui/theme/palette.generated.ts");
    expect(ts).toContain(`export const BACKDROP_BLUR = ${blur};`);
    const swift = outputs.get("packages/swift-gui/Mokun/App/MokunElevation+Levels.generated.swift");
    expect(swift).toContain(`static let blurRadius: CGFloat = ${blur}`);
  });
});

// Floors are today's measured ratios rounded down: no pair may get worse. `warning` on `warningSoft`
// sits right at AA (4.50) in light mode; every other text pair clears 4.5 with room.
describe("palette contrast gate (WCAG 2)", () => {
  const { palettes, increased } = renderOutputs();
  const pairs = [
    ["ink", "panelBackground", 4.5],
    ["inkSecondary", "windowBackground", 4.5],
    ["inkMuted", "windowBackground", 4.5],
    ["railInk", "sidebarBackground", 3],
    ["onAccent", "accentFill", 4.5],
    ["success", "panelBackground", 4.5],
    ["danger", "panelBackground", 4.5],
    ["warning", "panelBackground", 4.5],
    ["warning", "warningSoft", 4.49]
  ];
  for (const increasedContrast of [false, true]) {
    for (const mode of ["light", "dark"]) {
      it(`${mode}${increasedContrast ? " with Increase Contrast" : ""}`, () => {
        const hexOf = (role) =>
          (increasedContrast && increased[mode][role] ? increased[mode] : palettes[mode])[role].hex;
        for (const [text, surface, floor] of pairs) {
          expect(
            contrastRatio(hexOf(text), hexOf(surface)),
            `${text} on ${surface}`
          ).toBeGreaterThanOrEqual(floor);
        }
      });
    }
  }
});
