// Kotlin output of the palette generator: the Android design module's colour tokens as plain ARGB
// longs (no Compose import), so the generated file compiles in any module and `MokunTheme` wraps them.

import { hexToRgb } from "./oklch.mjs";

const HEADER =
  "GENERATED from contracts/palette.json by scripts/design/generate-palette.mjs — do not edit; run `npm run palette:generate`.";

export const ANDROID_TOKENS_DIR =
  "packages/android-gui/design/src/main/kotlin/app/mokun/design/tokens";

/** Resources the app needs before Compose draws: the window ground behind the first frame. */
export const ANDROID_APP_RES = "packages/android-gui/app/src/main/res";

const capitalize = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/** `0xAARRGGBB` for a colour with its own alpha folded in. */
function argb({ hex, alpha }) {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(c * 255));
  const a = Math.round(alpha * 255);
  const part = (n) => n.toString(16).toUpperCase().padStart(2, "0");
  return `0x${part(a)}${part(r)}${part(g)}${part(b)}`;
}

function dataClass(name, doc, keys) {
  const fields = keys.map((key) => `    val ${key}: Long`).join(",\n");
  return `/** ${doc} */\npublic data class ${name}(\n${fields},\n)\n`;
}

function instance(name, className, values) {
  const rows = Object.entries(values)
    .map(([key, color]) => `    ${key} = ${argb(color)},`)
    .join("\n");
  return `public val ${name}: ${className} = ${className}(\n${rows}\n)\n`;
}

const numberLiteral = (n) => (Number.isInteger(n) ? `${n}.0` : String(n));

function elevationEnum(contract) {
  const layer = ({ y, blur, alpha }) =>
    `ShadowLayer(y = ${numberLiteral(y)}f, blur = ${numberLiteral(blur)}f, lightAlpha = ${numberLiteral(alpha.light)}f, darkAlpha = ${numberLiteral(alpha.dark)}f)`;
  const cases = Object.entries(contract.elevation)
    .map(([level, layers]) => {
      const contact = layers[1] ? layer(layers[1]) : "null";
      return `    ${level.toUpperCase()}(${layer(layers[0])}, ${contact}),`;
    })
    .join("\n");
  return `/** One drop-shadow layer; \`blur\` is the CSS blur in dp, the colour is always \`shadowInk\`. */
public data class ShadowLayer(val y: Float, val blur: Float, val lightAlpha: Float, val darkAlpha: Float)

/** Drop-shadow levels, smallest first: the large soft layer and an optional tight contact layer. */
public enum class ElevationLevel(public val ambient: ShadowLayer, public val contact: ShadowLayer?) {
${cases}
    ;
}
`;
}

/** The generated Kotlin file of all palette tokens, as repo-relative path -> text. */
export function kotlinPaletteOutputs(contract, palettes, interaction) {
  const roleKeys = Object.keys(palettes.light);
  const tintKeys = Object.keys(contract.tints.light);
  const syntaxKeys = Object.keys(contract.syntax.light);
  const interactionKeys = Object.keys(contract.interaction);
  const tints = (mode) =>
    Object.fromEntries(tintKeys.map((k) => [k, { hex: contract.tints[mode][k], alpha: 1 }]));
  const syntax = (mode) =>
    Object.fromEntries(syntaxKeys.map((k) => [k, { hex: contract.syntax[mode][k], alpha: 1 }]));
  const alias = (mode) => {
    const base = `${capitalize(mode)}Palette`;
    const rows = Object.entries(contract.increasedContrast)
      .map(([role, from]) => `    ${role} = ${base}.${from},`)
      .join("\n");
    return `public val ${capitalize(mode)}IncreasedContrastPalette: PaletteRoles = ${base}.copy(\n${rows}\n)\n`;
  };
  const body = [
    `// ${HEADER}`,
    "",
    "package app.mokun.design.tokens",
    "",
    "// Colours are 0xAARRGGBB longs; interaction layers carry their alpha.",
    "",
    dataClass("PaletteRoles", "Every palette role of one mode.", roleKeys),
    instance("LightPalette", "PaletteRoles", palettes.light),
    instance("DarkPalette", "PaletteRoles", palettes.dark),
    "/** Increase Contrast: each aliased role takes the value of another role of the same mode. */",
    alias("light"),
    alias("dark"),
    dataClass(
      "InteractionLayers",
      "Hover, focus, pressed, scrollbar and selection layers of one mode.",
      interactionKeys
    ),
    instance("LightInteraction", "InteractionLayers", interaction.light),
    instance("DarkInteraction", "InteractionLayers", interaction.dark),
    dataClass("TintColors", "Categorical icon-tile tints of one mode.", tintKeys),
    instance("LightTints", "TintColors", tints("light")),
    instance("DarkTints", "TintColors", tints("dark")),
    dataClass("SyntaxColors", "Code-syntax hues of one mode.", syntaxKeys),
    instance("LightSyntax", "SyntaxColors", syntax("light")),
    instance("DarkSyntax", "SyntaxColors", syntax("dark")),
    elevationEnum(contract),
    "/** The blur in dp behind every dialog, next to the scrim dim. */",
    `public const val BackdropBlur: Float = ${numberLiteral(contract.backdrop.blur)}f`,
    "",
    "/** The shared alpha scale. */",
    "public object Opacity {",
    ...Object.entries(contract.opacity).map(
      ([step, value]) => `    public const val ${step}: Float = ${numberLiteral(value)}f`
    ),
    "}",
    ""
  ].join("\n");
  const xml = (mode) =>
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      `<!-- ${HEADER} -->`,
      "<resources>",
      `    <color name="window_background">#${argb(palettes[mode].windowBackground).slice(2)}</color>`,
      "</resources>",
      ""
    ].join("\n");
  return new Map([
    [`${ANDROID_TOKENS_DIR}/PaletteTokens.generated.kt`, body],
    [`${ANDROID_APP_RES}/values/palette.generated.xml`, xml("light")],
    [`${ANDROID_APP_RES}/values-night/palette.generated.xml`, xml("dark")]
  ]);
}
