// GENERATED from contracts/palette.json by scripts/design/generate-palette.mjs — do not edit; run `npm run palette:generate`.
import type { ThemePalette } from "./tokens";

/** Categorical icon-tile tints (contracts/categorical-tints.json maps kinds onto them). */
export const LIGHT_TINTS = {
  blue: "#4A7DB5",
  teal: "#3B948F",
  purple: "#8E68B0",
  pink: "#C8677C",
  green: "#4C9A5E",
  orange: "#D06F37",
  red: "#BF4F43",
  indigo: "#6776BD",
  gray: "#8D806E"
} as const;

export const DARK_TINTS = {
  blue: "#7CA8DA",
  teal: "#67BDB4",
  purple: "#B992CE",
  pink: "#DF8FA0",
  green: "#78C08A",
  orange: "#EC9463",
  red: "#E57F6D",
  indigo: "#909FDC",
  gray: "#9C8E80"
} as const;

/** Code-syntax hues; keyword and string follow the `accent` and `success` roles. */
export const LIGHT_SYNTAX = {
  number: "#7052B8",
  comment: "#857869",
  function: "#247AA3",
  type: "#944D1F",
  decorator: "#7A42BD",
  property: "#5B4A8A",
  regexp: "#B0532C"
} as const;

export const DARK_SYNTAX = {
  number: "#BDA1F5",
  comment: "#8F8073",
  function: "#66C9ED",
  type: "#DE9163",
  decorator: "#C7A3F5",
  property: "#C9B0E6",
  regexp: "#F09070"
} as const;

/** Drop-shadow levels, smallest first; every layer is `shadowInk` (see `elevation()` in tokens.ts). */
export type ElevationLevel = "raised" | "float" | "overlay" | "popover" | "modal";

/** Layers of each level (px; the first is the large soft one): the numbers behind the CSS variables. */
export const ELEVATION_LAYERS = {
  raised: [{ y: 2, blur: 6, alpha: { light: 0.04, dark: 0.2 } }],
  float: [
    { y: 6, blur: 18, alpha: { light: 0.09, dark: 0.34 } },
    { y: 1, blur: 2, alpha: { light: 0.05, dark: 0.28 } }
  ],
  overlay: [{ y: 8, blur: 18, alpha: { light: 0.14, dark: 0.4 } }],
  popover: [
    { y: 14, blur: 36, alpha: { light: 0.16, dark: 0.46 } },
    { y: 1, blur: 3, alpha: { light: 0.08, dark: 0.3 } }
  ],
  modal: [
    { y: 20, blur: 48, alpha: { light: 0.22, dark: 0.4 } },
    { y: 2, blur: 6, alpha: { light: 0.08, dark: 0.3 } }
  ]
} as const satisfies Record<
  ElevationLevel,
  readonly { y: number; blur: number; alpha: { light: number; dark: number } }[]
>;

/** Each level as a full box-shadow, resolved against the mode's `shadowInk`. */
export const LIGHT_ELEVATION: Record<ElevationLevel, string> = {
  raised: "0 2px 6px rgba(47, 39, 29, 0.04)",
  float: "0 6px 18px rgba(47, 39, 29, 0.09), 0 1px 2px rgba(47, 39, 29, 0.05)",
  overlay: "0 8px 18px rgba(47, 39, 29, 0.14)",
  popover: "0 14px 36px rgba(47, 39, 29, 0.16), 0 1px 3px rgba(47, 39, 29, 0.08)",
  modal: "0 20px 48px rgba(47, 39, 29, 0.22), 0 2px 6px rgba(47, 39, 29, 0.08)"
};

export const DARK_ELEVATION: Record<ElevationLevel, string> = {
  raised: "0 2px 6px rgba(0, 0, 0, 0.2)",
  float: "0 6px 18px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.28)",
  overlay: "0 8px 18px rgba(0, 0, 0, 0.4)",
  popover: "0 14px 36px rgba(0, 0, 0, 0.46), 0 1px 3px rgba(0, 0, 0, 0.3)",
  modal: "0 20px 48px rgba(0, 0, 0, 0.4), 0 2px 6px rgba(0, 0, 0, 0.3)"
};

/** The blur (px) behind every dialog, next to the `scrim` dim; the same value is `--mokun-backdrop-blur`. */
export const BACKDROP_BLUR = 7;

/** The shared alpha scale (Swift `MokunOpacity`). */
export const OPACITY = {
  nearSolid: 0.9,
  strong: 0.75,
  dimmed: 0.55,
  faint: 0.4,
  tint: 0.12,
  tintStrong: 0.2,
  hoverFill: 0.08,
  subtleFill: 0.05,
  hitTarget: 0.001
} as const;

/** Interaction layers (hover, focus, pressed, scrollbar, selection) as CSS colors; the same values are `--mokun-*` variables. */
export const LIGHT_INTERACTION = {
  hoverFill: "rgba(31, 29, 28, 0.055)",
  scrollbarThumb: "rgba(31, 29, 28, 0.22)",
  scrollbarThumbHover: "rgba(31, 29, 28, 0.38)",
  focusRing: "#a1500e",
  windowClose: "#c42b1c",
  windowClosePressed: "rgba(196, 43, 28, 0.9)",
  fieldFocusStroke: "rgba(161, 80, 14, 0.34)",
  selection: "rgba(161, 80, 14, 0.26)",
  rowSelected: "rgba(161, 80, 14, 0.16)",
  primaryDisabled: "rgba(247, 160, 102, 0.4)",
  primaryLabelDisabled: "rgba(58, 29, 8, 0.75)",
  primaryShadow: "rgba(161, 80, 14, 0.12)",
  primaryShadowPressed: "rgba(161, 80, 14, 0.05)",
  secondaryFill: "rgba(254, 254, 254, 0.9)",
  secondaryPressed: "rgba(254, 254, 254, 0.55)",
  iconFill: "rgba(254, 254, 254, 0.58)",
  iconPressed: "rgba(240, 239, 237, 0.9)",
  iconStrokePressed: "rgba(232, 231, 228, 0.88)",
  dangerIconPressed: "rgba(222, 166, 143, 0.55)",
  dangerLabelPressed: "rgba(154, 65, 50, 0.9)",
  toolbarHover: "rgba(240, 239, 237, 0.75)",
  toolbarActivePressed: "rgba(161, 80, 14, 0.2)"
} as const;

export const DARK_INTERACTION = {
  hoverFill: "rgba(235, 233, 229, 0.07)",
  scrollbarThumb: "rgba(235, 233, 229, 0.2)",
  scrollbarThumbHover: "rgba(235, 233, 229, 0.34)",
  focusRing: "#f2a268",
  windowClose: "#c42b1c",
  windowClosePressed: "rgba(196, 43, 28, 0.9)",
  fieldFocusStroke: "rgba(242, 162, 104, 0.34)",
  selection: "rgba(242, 162, 104, 0.36)",
  rowSelected: "rgba(242, 162, 104, 0.24)",
  primaryDisabled: "rgba(247, 160, 102, 0.4)",
  primaryLabelDisabled: "rgba(43, 20, 4, 0.75)",
  primaryShadow: "rgba(242, 162, 104, 0.12)",
  primaryShadowPressed: "rgba(242, 162, 104, 0.05)",
  secondaryFill: "rgba(42, 42, 39, 0.9)",
  secondaryPressed: "rgba(42, 42, 39, 0.55)",
  iconFill: "rgba(42, 42, 39, 0.58)",
  iconPressed: "rgba(45, 45, 44, 0.9)",
  iconStrokePressed: "rgba(51, 51, 49, 0.88)",
  dangerIconPressed: "rgba(111, 56, 45, 0.55)",
  dangerLabelPressed: "rgba(223, 122, 101, 0.9)",
  toolbarHover: "rgba(45, 45, 44, 0.75)",
  toolbarActivePressed: "rgba(242, 162, 104, 0.2)"
} as const;

/** The alpha of each interaction layer per mode. */
export const INTERACTION_ALPHA = {
  hoverFill: { light: 0.055, dark: 0.07 },
  scrollbarThumb: { light: 0.22, dark: 0.2 },
  scrollbarThumbHover: { light: 0.38, dark: 0.34 },
  focusRing: { light: 1, dark: 1 },
  windowClose: { light: 1, dark: 1 },
  windowClosePressed: { light: 0.9, dark: 0.9 },
  fieldFocusStroke: { light: 0.34, dark: 0.34 },
  selection: { light: 0.26, dark: 0.36 },
  rowSelected: { light: 0.16, dark: 0.24 },
  primaryDisabled: { light: 0.4, dark: 0.4 },
  primaryLabelDisabled: { light: 0.75, dark: 0.75 },
  primaryShadow: { light: 0.12, dark: 0.12 },
  primaryShadowPressed: { light: 0.05, dark: 0.05 },
  secondaryFill: { light: 0.9, dark: 0.9 },
  secondaryPressed: { light: 0.55, dark: 0.55 },
  iconFill: { light: 0.58, dark: 0.58 },
  iconPressed: { light: 0.9, dark: 0.9 },
  iconStrokePressed: { light: 0.88, dark: 0.88 },
  dangerIconPressed: { light: 0.55, dark: 0.55 },
  dangerLabelPressed: { light: 0.9, dark: 0.9 },
  toolbarHover: { light: 0.75, dark: 0.75 },
  toolbarActivePressed: { light: 0.2, dark: 0.2 }
} as const;

export const LIGHT_PALETTE: ThemePalette = {
  windowBackground: "#FBFAF8",
  sidebarBackground: "#FAF9F5",
  sidebarShelf: "#F3F2EE",
  panelBackground: "#FEFEFE",
  rowSelectedFill: "#DAD9D5",
  panelMuted: "#F0EFED",
  inlineCodeFill: "#ECEBE9",
  chromeFill: "#F0EFED",
  chromeRaised: "#FEFEFE",
  border: "#D8D7D3",
  borderSoft: "#E8E7E4",
  accent: "#A1500E",
  accentSoft: "#EBC593",
  accentFill: "#F7A066",
  accentFillTop: "#FFB67F",
  accentFillBottom: "#F58A45",
  onAccent: "#3A1D08",
  success: "#2A6840",
  danger: "#9A4132",
  dangerSoft: "#DEA68F",
  warning: "#77570F",
  warningSoft: "#E8D396",
  ink: "#1F1D1C",
  inkSecondary: "#3A3836",
  inkMuted: "#54514E",
  railInk: "#5A5652",
  shadowInk: "#2F271D",
  scrim: "rgba(0, 0, 0, 0.26)",
  printPaper: "#ffffff",
  printEdge: "#1f1410"
};

export const DARK_PALETTE: ThemePalette = {
  windowBackground: "#232221",
  sidebarBackground: "#222220",
  sidebarShelf: "#1D1C1B",
  panelBackground: "#2A2A27",
  rowSelectedFill: "#32322F",
  panelMuted: "#2D2D2C",
  inlineCodeFill: "#323230",
  chromeFill: "#2D2D2C",
  chromeRaised: "#2A2A27",
  border: "#434340",
  borderSoft: "#333331",
  accent: "#F2A268",
  accentSoft: "#BB8558",
  accentFill: "#F7A066",
  accentFillTop: "#FFB67F",
  accentFillBottom: "#F58A45",
  onAccent: "#2B1404",
  success: "#6BC285",
  danger: "#DF7A65",
  dangerSoft: "#6F382D",
  warning: "#E3B855",
  warningSoft: "#5E4819",
  ink: "#EBE9E5",
  inkSecondary: "#CECBC6",
  inkMuted: "#ACA8A2",
  railInk: "#A19D97",
  shadowInk: "#000000",
  scrim: "rgba(0, 0, 0, 0.26)",
  printPaper: "#1f1410",
  printEdge: "#3a2a20"
};

/** Increase Contrast: each role takes the value of the named role of the same mode. */
export const INCREASED_CONTRAST_ROLES: Readonly<
  Partial<Record<keyof ThemePalette, keyof ThemePalette>>
> = {
  inkSecondary: "ink",
  inkMuted: "inkSecondary",
  railInk: "inkMuted",
  borderSoft: "border",
  border: "inkMuted"
};
