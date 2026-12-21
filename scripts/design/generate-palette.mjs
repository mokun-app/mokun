#!/usr/bin/env node
// Palette generator: `contracts/palette.json` (knobs, role table, interaction layers) in, every
// client's colors out — Tauri TypeScript + CSS variables, Mac and iOS Companion asset-catalog
// colorsets, the Android Kotlin tokens (palette-kotlin.mjs), the runtime's own HTML pages, a DTCG token file.
// Run `npm run palette:generate` after editing the contract; `palette-generate.test.mjs` fails on stale output.

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hexToRgb, oklchToHex } from "./oklch.mjs";
import { kotlinPaletteOutputs } from "./palette-kotlin.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const CONTRACT_PATH = path.join(REPO_ROOT, "contracts/palette.json");

const TAURI_THEME = "apps/tauri-gui/src/ui/theme";
const SWIFT_ELEVATION = "packages/swift-gui/Mokun/App/MokunElevation+Levels.generated.swift";
const IOS_TOKENS = "packages/ios-gui/MokunCompanion/CompanionTokens+Generated.swift";
const COLORSET_FOLDERS = [
  "packages/swift-gui/Mokun/Assets.xcassets/Palette",
  "packages/ios-gui/MokunCompanion/Assets.xcassets/Palette"
];
const RUNTIME_PALETTE = "packages/runtime/src/utils/app-palette.generated.ts";
const DTCG_PATH = "design/tokens/palette.tokens.json";
export const MODES = ["light", "dark"];
/** Contract group -> prefix of its colorset names. */
const FIXED_GROUPS = [
  ["tints", "tint"],
  ["syntax", "syntax"]
];

const wrapHue = (h) => ((h % 360) + 360) % 360;

export function loadContract() {
  return JSON.parse(readFileSync(CONTRACT_PATH, "utf8"));
}

/**
 * One mode's palette: role -> { hex, alpha }. A role keeps its lightness (spread around the window
 * background by `contrast`), chroma (scaled by its group's knob) and its hue offset from the group hue.
 */
export function computePalette(contract, mode) {
  const { knobs, roles } = contract;
  const set = roles[mode];
  const backdropL = set.windowBackground.L;
  const groupHue = {
    paper: knobs.paperHue + (mode === "dark" ? knobs.darkShift : 0),
    ink: knobs.inkHue,
    accent: knobs.accentHue
  };
  const chromaScale = {
    paper: knobs.warmth,
    // Ink follows the paper's warmth only partly, so a neutral paper also quiets the text.
    ink: Math.min(1, 0.35 + 0.65 * knobs.warmth),
    accent: knobs.accentChroma,
    status: 1
  };
  const out = {};
  for (const [role, spec] of Object.entries(set)) {
    if (spec.group === "fixed") {
      out[role] = { hex: spec.hex, alpha: spec.alpha ?? 1 };
      continue;
    }
    const L = backdropL + (spec.L - backdropL) * knobs.contrast;
    const C = spec.C * chromaScale[spec.group];
    const H = spec.group === "status" ? spec.H : wrapHue(groupHue[spec.group] + spec.dH);
    out[role] = { hex: oklchToHex(L, C, H), alpha: 1 };
  }
  return out;
}

/** The Increase Contrast variant: each aliased role takes the value another role has in the same mode. */
export function computeIncreased(contract, palette) {
  const out = {};
  for (const [role, from] of Object.entries(contract.increasedContrast)) out[role] = palette[from];
  return out;
}

/**
 * One mode's interaction layers: role -> { hex, alpha }. A layer is a base palette role (or a literal
 * hex) at an alpha that is a number, an `opacity` step name, or a per-mode pair.
 */
export function computeInteraction(contract, palette, mode) {
  const alphaOf = (alpha) => {
    const value = typeof alpha === "object" && alpha !== null ? alpha[mode] : alpha;
    if (value === undefined) return 1;
    if (typeof value === "string") {
      if (!(value in contract.opacity)) throw new Error(`unknown opacity step "${value}"`);
      return contract.opacity[value];
    }
    return value;
  };
  const out = {};
  for (const [role, spec] of Object.entries(contract.interaction)) {
    const base = spec.hex ? { hex: spec.hex } : palette[spec.base];
    if (!base) throw new Error(`interaction ${role}: unknown base role "${spec.base}"`);
    out[role] = { hex: base.hex, alpha: alphaOf(spec.alpha) };
  }
  return out;
}

/**
 * One mode's elevation levels: level -> [{ y, blur, color: { hex, alpha } }]. The colour is always the
 * mode's `shadowInk`; the first layer is the large soft one, an optional second the tight contact one.
 */
export function computeElevation(contract, palette, mode) {
  const out = {};
  for (const [level, layers] of Object.entries(contract.elevation)) {
    if (layers.length < 1 || layers.length > 2)
      throw new Error(`elevation ${level}: 1 or 2 layers`);
    out[level] = layers.map(({ y, blur, alpha }) => ({
      y,
      blur,
      color: { hex: palette.shadowInk.hex, alpha: alpha[mode] }
    }));
  }
  return out;
}

const capitalize = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The fixed color groups of one mode, flat by asset name: `tint<Name>` and `syntax<Name>` -> { hex, alpha }.
 * `groups` keeps the per-group view for the typed clients.
 */
export function computeFixedGroups(contract, mode) {
  const flat = {};
  const groups = {};
  for (const [group, prefix] of FIXED_GROUPS) {
    groups[group] = { ...contract[group][mode] };
    for (const [name, hex] of Object.entries(contract[group][mode])) {
      flat[`${prefix}${capitalize(name)}`] = { hex, alpha: 1 };
    }
  }
  return { flat, groups };
}

const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const css = ({ hex, alpha }) => {
  if (alpha === 1) return hex.toLowerCase();
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(c * 255));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
const HEADER =
  "GENERATED from contracts/palette.json by scripts/design/generate-palette.mjs — do not edit; run `npm run palette:generate`.";

function tauriTs(contract, palettes, interaction, elevation, fixed) {
  const block = (mode) =>
    Object.entries(palettes[mode])
      .map(([role, c]) => `  ${role}: ${c.alpha === 1 ? `"${c.hex}"` : `"${css(c)}"`}`)
      .join(",\n");
  const aliases = Object.entries(contract.increasedContrast)
    .map(([role, from]) => `  ${role}: "${from}"`)
    .join(",\n");
  const values = (mode) =>
    Object.entries(interaction[mode])
      .map(([role, c]) => `  ${role}: "${css(c)}"`)
      .join(",\n");
  const alphas = Object.keys(contract.interaction)
    .map((role) => {
      const [l, d] = MODES.map((mode) => interaction[mode][role].alpha);
      return `  ${role}: { light: ${l}, dark: ${d} }`;
    })
    .join(",\n");
  const steps = Object.entries(contract.opacity)
    .map(([step, value]) => `  ${step}: ${value}`)
    .join(",\n");
  const levels = Object.keys(contract.elevation);
  const shadows = (mode) =>
    Object.entries(elevation[mode])
      .map(([level, layers]) => `  ${level}: "${boxShadow(layers)}"`)
      .join(",\n");
  const layerTable = Object.entries(contract.elevation)
    .map(([level, layers]) => {
      const rows = layers
        .map(
          ({ y, blur, alpha }) =>
            `{ y: ${y}, blur: ${blur}, alpha: { light: ${alpha.light}, dark: ${alpha.dark} } }`
        )
        .join(",\n    ");
      return layers.length > 1 ? `  ${level}: [\n    ${rows}\n  ]` : `  ${level}: [${rows}]`;
    })
    .join(",\n");
  const record = (mode, group) =>
    Object.entries(fixed[mode].groups[group])
      .map(([name, hex]) => `  ${name}: "${hex}"`)
      .join(",\n");
  return `// ${HEADER}
import type { ThemePalette } from "./tokens";

/** Categorical icon-tile tints (contracts/categorical-tints.json maps kinds onto them). */
export const LIGHT_TINTS = {
${record("light", "tints")}
} as const;

export const DARK_TINTS = {
${record("dark", "tints")}
} as const;

/** Code-syntax hues; keyword and string follow the \`accent\` and \`success\` roles. */
export const LIGHT_SYNTAX = {
${record("light", "syntax")}
} as const;

export const DARK_SYNTAX = {
${record("dark", "syntax")}
} as const;

/** Drop-shadow levels, smallest first; every layer is \`shadowInk\` (see \`elevation()\` in tokens.ts). */
export type ElevationLevel = ${levels.map((l) => `"${l}"`).join(" | ")};

/** Layers of each level (px; the first is the large soft one): the numbers behind the CSS variables. */
export const ELEVATION_LAYERS = {
${layerTable}
} as const satisfies Record<
  ElevationLevel,
  readonly { y: number; blur: number; alpha: { light: number; dark: number } }[]
>;

/** Each level as a full box-shadow, resolved against the mode's \`shadowInk\`. */
export const LIGHT_ELEVATION: Record<ElevationLevel, string> = {
${shadows("light")}
};

export const DARK_ELEVATION: Record<ElevationLevel, string> = {
${shadows("dark")}
};

/** The blur (px) behind every dialog, next to the \`scrim\` dim; the same value is \`--mokun-backdrop-blur\`. */
export const BACKDROP_BLUR = ${contract.backdrop.blur};

/** The shared alpha scale (Swift \`MokunOpacity\`). */
export const OPACITY = {
${steps}
} as const;

/** Interaction layers (hover, focus, pressed, scrollbar, selection) as CSS colors; the same values are \`--mokun-*\` variables. */
export const LIGHT_INTERACTION = {
${values("light")}
} as const;

export const DARK_INTERACTION = {
${values("dark")}
} as const;

/** The alpha of each interaction layer per mode. */
export const INTERACTION_ALPHA = {
${alphas}
} as const;

export const LIGHT_PALETTE: ThemePalette = {
${block("light")}
};

export const DARK_PALETTE: ThemePalette = {
${block("dark")}
};

/** Increase Contrast: each role takes the value of the named role of the same mode. */
export const INCREASED_CONTRAST_ROLES: Readonly<
  Partial<Record<keyof ThemePalette, keyof ThemePalette>>
> = {
${aliases}
};
`;
}

/** The values the runtime's own HTML pages (OAuth page, transcript export) build their tokens from. */
function runtimeTs(palettes) {
  const record = (entries) =>
    Object.entries(entries)
      .map(([name, value]) => `    ${name}: "${value}"`)
      .join(",\n");
  const mode = (m) =>
    `  ${m}: {\n${record(Object.fromEntries(Object.entries(palettes[m]).map(([role, c]) => [role, css(c)])))}\n  }`;
  return `// ${HEADER}

/** Every palette role per mode as a CSS color; \`utils/app-palette-css.ts\` turns it into page tokens. */
export const APP_PALETTE = {
${mode("light")},
${mode("dark")}
} as const;
`;
}

const boxShadow = (layers) =>
  layers.map(({ y, blur, color }) => `0 ${y}px ${blur}px ${css(color)}`).join(", ");

function tauriCss(contract, mode, palette, interaction, elevation) {
  const lines = [
    ...[...Object.entries(palette), ...Object.entries(interaction)].map(
      ([role, c]) => `  --mokun-${kebab(role)}: ${css(c)};`
    ),
    `  --mokun-backdrop-blur: ${contract.backdrop.blur}px;`,
    ...Object.entries(elevation).map(
      ([level, layers]) => `  --mokun-elevation-${kebab(level)}: ${boxShadow(layers)};`
    )
  ];
  let out = `/* ${HEADER} */\n[data-theme="${mode}"] {\n${lines.join("\n")}\n}\n`;
  const vars = (indent) =>
    [
      `${indent}--mokun-window-background: ${css(palette.windowBackground)};`,
      `${indent}--mokun-sidebar-background: ${css(palette.sidebarBackground)};`
    ].join("\n");
  const note =
    "First paint, before document-theme.ts stamps `data-theme` (globals.css reads the ground var).";
  out +=
    mode === "dark"
      ? `/* ${note} */\n@media (prefers-color-scheme: dark) {\n  html:not([data-theme]) {\n${vars("    ")}\n  }\n}\n`
      : `/* ${note} */\nhtml:not([data-theme]) {\n${vars("  ")}\n}\n`;
  return out;
}

function colorComponents({ hex, alpha }) {
  const [r, g, b] = hexToRgb(hex).map(
    (c) =>
      `0x${Math.round(c * 255)
        .toString(16)
        .toUpperCase()
        .padStart(2, "0")}`
  );
  return {
    color: {
      "color-space": "srgb",
      components: { alpha: alpha.toFixed(3), blue: b, green: g, red: r }
    },
    idiom: "universal"
  };
}

function colorset(light, dark, increased) {
  const dim = { appearance: "luminosity", value: "dark" };
  const high = { appearance: "contrast", value: "high" };
  const colors = [colorComponents(light), { appearances: [dim], ...colorComponents(dark) }];
  if (increased) {
    colors.push({ appearances: [high], ...colorComponents(increased.light) });
    colors.push({ appearances: [dim, high], ...colorComponents(increased.dark) });
  }
  return `${JSON.stringify({ colors, info: { author: "xcode", version: 1 } }, null, 2)}\n`;
}

function colorsets(contract, palettes, increased, fixed) {
  const files = new Map();
  files.set(
    "Contents.json",
    `${JSON.stringify({ info: { author: "xcode", version: 1 }, properties: { "provides-namespace": true } }, null, 2)}\n`
  );
  for (const role of Object.keys(palettes.light)) {
    const high = contract.increasedContrast[role]
      ? { light: increased.light[role], dark: increased.dark[role] }
      : undefined;
    files.set(
      `${role}.colorset/Contents.json`,
      colorset(palettes.light[role], palettes.dark[role], high)
    );
  }
  for (const name of Object.keys(fixed.light.flat)) {
    files.set(
      `${name}.colorset/Contents.json`,
      colorset(fixed.light.flat[name], fixed.dark.flat[name])
    );
  }
  return files;
}

function swiftElevation(contract) {
  const layer = ({ y, blur, alpha }) =>
    `Layer(y: ${y}, radius: ${blur}, lightAlpha: ${alpha.light}, darkAlpha: ${alpha.dark})`;
  const levels = Object.entries(contract.elevation);
  const cases = levels.map(([level]) => `    case ${level}`).join("\n");
  const ambient = levels.map(([level, l]) => `        case .${level}: ${layer(l[0])}`).join("\n");
  const contact = levels
    .filter(([, l]) => l.length > 1)
    .map(([level, l]) => `        case .${level}: ${layer(l[1])}`)
    .join("\n");
  return `// ${HEADER}

import CoreGraphics

/// What sits behind every dialog and sheet: \`MokunTheme.scrim\` dims it, this blurs it.
enum MokunBackdrop {
    /// Blur radius in pt (the CSS blur; both are a Gaussian of sigma radius / 2).
    static let blurRadius: CGFloat = ${contract.backdrop.blur}
}

/// Drop-shadow levels (\`.mokunElevation(_:)\`); the colour is always \`MokunTheme.shadowInk\`.
enum MokunElevation: CaseIterable {
${cases}

    /// One shadow layer; \`radius\` is the CSS blur (both are a Gaussian of sigma radius / 2).
    struct Layer: Equatable {
        let y: CGFloat
        let radius: CGFloat
        let lightAlpha: Double
        let darkAlpha: Double
    }

    /// The large soft layer.
    var ambient: Layer {
        switch self {
${ambient}
        }
    }

    /// The tight layer under the edge, when the level has one.
    var contact: Layer? {
        switch self {
${contact}
        default: nil
        }
    }
}
`;
}

function iosTokens(contract) {
  const layer = ({ y, blur, alpha }) =>
    `Layer(y: ${y}, radius: ${blur}, lightAlpha: ${alpha.light}, darkAlpha: ${alpha.dark})`;
  const levels = Object.entries(contract.elevation);
  const steps = Object.entries(contract.opacity)
    .map(([step, value]) => `    static let ${step}: Double = ${value}`)
    .join("\n");
  const cases = levels.map(([level]) => `    case ${level}`).join("\n");
  const ambient = levels.map(([level, l]) => `        case .${level}: ${layer(l[0])}`).join("\n");
  const contact = levels
    .filter(([, l]) => l.length > 1)
    .map(([level, l]) => `        case .${level}: ${layer(l[1])}`)
    .join("\n");
  return `// ${HEADER}

import CoreGraphics

/// The shared alpha scale (Mac \`MokunOpacity\`).
enum CompanionOpacity {
${steps}
}

/// Drop-shadow levels (\`.companionElevation(_:)\`); the colour is always \`CompanionTheme.shadowInk\`.
enum CompanionElevation: CaseIterable {
${cases}

    /// One shadow layer; \`radius\` is the CSS blur (both are a Gaussian of sigma radius / 2).
    struct Layer: Equatable {
        let y: CGFloat
        let radius: CGFloat
        let lightAlpha: Double
        let darkAlpha: Double
    }

    /// The large soft layer.
    var ambient: Layer {
        switch self {
${ambient}
        }
    }

    /// The tight layer under the edge, when the level has one.
    var contact: Layer? {
        switch self {
${contact}
        default: nil
        }
    }
}
`;
}

function dtcg(contract, palettes, interaction, elevation, fixed) {
  const rgbOf = ({ hex, alpha }) => ({
    colorSpace: "srgb",
    components: hexToRgb(hex).map((c) => Number(c.toFixed(5))),
    ...(alpha === 1 ? {} : { alpha }),
    hex: hex.toLowerCase()
  });
  const tokens = {
    $description: `${HEADER} Output only: edit contracts/palette.json, not this file.`
  };
  tokens.opacity = Object.fromEntries(
    Object.entries(contract.opacity).map(([step, value]) => [
      step,
      { $type: "number", $value: value }
    ])
  );
  for (const mode of MODES) {
    tokens[mode] = Object.fromEntries(
      Object.entries(palettes[mode]).map(([role, c]) => [
        role,
        { $type: "color", $value: rgbOf(c) }
      ])
    );
    tokens[`${mode}Interaction`] = Object.fromEntries(
      Object.entries(interaction[mode]).map(([role, c]) => [
        role,
        { $type: "color", $value: rgbOf(c) }
      ])
    );
    tokens[`${mode}Elevation`] = Object.fromEntries(
      Object.entries(elevation[mode]).map(([level, layers]) => [
        level,
        {
          $type: "shadow",
          $value: layers.map(({ y, blur, color }) => ({
            color: rgbOf(color),
            offsetX: { value: 0, unit: "px" },
            offsetY: { value: y, unit: "px" },
            blur: { value: blur, unit: "px" },
            spread: { value: 0, unit: "px" }
          }))
        }
      ])
    );
    for (const [group] of FIXED_GROUPS) {
      tokens[`${mode}${capitalize(group)}`] = Object.fromEntries(
        Object.entries(fixed[mode].groups[group]).map(([name, hex]) => [
          name,
          { $type: "color", $value: rgbOf({ hex, alpha: 1 }) }
        ])
      );
    }
    tokens[`${mode}IncreasedContrast`] = Object.fromEntries(
      Object.entries(contract.increasedContrast).map(([role, from]) => [
        role,
        { $type: "color", $value: `{${mode}.${from}}` }
      ])
    );
  }
  return `${JSON.stringify(tokens, null, 2)}\n`;
}

/** Every generated artifact: repo-relative path -> file text (colorset paths are listed per catalog). */
export function renderOutputs(contract = loadContract()) {
  const palettes = Object.fromEntries(MODES.map((mode) => [mode, computePalette(contract, mode)]));
  const increased = Object.fromEntries(
    MODES.map((mode) => [mode, computeIncreased(contract, palettes[mode])])
  );
  const interaction = Object.fromEntries(
    MODES.map((mode) => [mode, computeInteraction(contract, palettes[mode], mode)])
  );
  const fixed = Object.fromEntries(MODES.map((mode) => [mode, computeFixedGroups(contract, mode)]));
  const elevation = Object.fromEntries(
    MODES.map((mode) => [mode, computeElevation(contract, palettes[mode], mode)])
  );
  const outputs = new Map([
    [
      `${TAURI_THEME}/palette.generated.ts`,
      tauriTs(contract, palettes, interaction, elevation, fixed)
    ],
    [RUNTIME_PALETTE, runtimeTs(palettes)],
    [SWIFT_ELEVATION, swiftElevation(contract)],
    [IOS_TOKENS, iosTokens(contract)],
    [
      `${TAURI_THEME}/palette-light.generated.css`,
      tauriCss(contract, "light", palettes.light, interaction.light, elevation.light)
    ],
    [
      `${TAURI_THEME}/palette-dark.generated.css`,
      tauriCss(contract, "dark", palettes.dark, interaction.dark, elevation.dark)
    ],
    [DTCG_PATH, dtcg(contract, palettes, interaction, elevation, fixed)]
  ]);
  for (const [rel, text] of kotlinPaletteOutputs(contract, palettes, interaction))
    outputs.set(rel, text);
  const sets = colorsets(contract, palettes, increased, fixed);
  for (const folder of COLORSET_FOLDERS) {
    for (const [file, text] of sets) outputs.set(`${folder}/${file}`, text);
  }
  return { outputs, palettes, increased, interaction, elevation, fixed };
}

/** Writes every output and removes colorsets of roles that left the contract. */
export function writeOutputs() {
  const { outputs } = renderOutputs();
  for (const folder of COLORSET_FOLDERS) {
    const dir = path.join(REPO_ROOT, folder);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      if (entry.endsWith(".colorset") && !outputs.has(`${folder}/${entry}/Contents.json`)) {
        rmSync(path.join(dir, entry), { recursive: true });
      }
    }
  }
  for (const [rel, text] of outputs) {
    const file = path.join(REPO_ROOT, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return outputs.size;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`palette: wrote ${writeOutputs()} files`);
}
