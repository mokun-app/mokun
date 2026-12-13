/**
 * The button table of `contracts/button-spec.json`: sizes of a text button and
 * the state layers of every button style, the same numbers as Swift
 * `MokunButtonSpec` (`App/MokunButtonSpec.swift`). `button-spec.test.ts` fails
 * when either client or the contract drifts.
 */

export const buttonSpec = {
  text: { labelRole: "label", labelWeight: "semibold", gap: 6, glyph: 14, radius: 10 },
  sizes: {
    mini: { height: 24, paddingX: 10 },
    compact: { height: 28, paddingX: 12 },
    medium: { height: 32, paddingX: 12 },
    regular: { height: 36, paddingX: 14 },
    large: { height: 40, paddingX: 18 },
    hero: { height: 44, paddingX: 28 }
  },
  primary: {
    gloss: 0.22,
    glossPressed: 0.08,
    rim: 0.2,
    shadow: 0.12,
    shadowPressed: 0.05,
    disabledFill: 0.4,
    disabledLabel: 0.75
  },
  secondary: { fill: 0.9, fillPressed: 0.55, stroke: 0.9, disabled: 0.55 },
  dangerIcon: {
    size: 28,
    radius: 8,
    label: 0.75,
    labelPressed: 0.9,
    fill: 0.2,
    fillPressed: 0.55,
    stroke: 0.2
  },
  toolbar: {
    size: 32,
    radius: 7,
    labelledPaddingX: 8,
    gap: 6,
    labelWeight: "medium",
    hover: 0.75,
    pressed: 0.9,
    active: 0.12,
    activePressed: 0.2,
    disabled: 0.4,
    separator: 0.75
  }
} as const;

export type ButtonStep = keyof typeof buttonSpec.sizes;
