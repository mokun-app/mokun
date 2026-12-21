/**
 * Visual tokens extracted from the Swift client — do not eyeball replacements.
 *
 * Sources (macOS baseline):
 * - palette: generated from `contracts/palette.json` (`palette.generated.ts`),
 *   the same source that writes the Mac and Companion asset-catalog colors.
 * - type scale: `MokunType`, icon sizes: `MokunIconSize`, control sizes:
 *   `MokunControlSize`, content width: `MokunTheme.contentColumnWidth`.
 * - sidebar metrics: `SidebarMetrics` (`ContentViewSidebar.swift`),
 *   `MokunSidebarMetrics` (`InspectorSupport.swift`).
 * - shell boundaries: `MainShellLayout` → `SHELL_METRICS` in
 *   `application/derived/shell-layout.ts` (the single layout owner; no
 *   column width or breakpoint is duplicated here).
 * - motion: representative durations observed across Swift views (springs
 *   response 0.24–0.34 / damping 0.6–0.88; easeInOut 0.12–0.28s; easeOut
 *   0.1–0.2s). Swift springs have no exact CSS equivalent — these are
 *   reviewed tolerances, validated through visual snapshots, not identity.
 *
 * Font stacks: macOS system faces cannot ship on Linux/Windows. Geist Sans is
 * the bundled SF-style chrome face; TeX Gyre Pagella is the bundled Palatino
 * replacement. Rendering equivalence is claimed only through snapshots.
 */

import {
  DARK_PALETTE,
  DARK_TINTS,
  INCREASED_CONTRAST_ROLES,
  INTERACTION_ALPHA,
  LIGHT_PALETTE,
  LIGHT_TINTS,
  OPACITY,
  type ElevationLevel
} from "./palette.generated";

import { buttonSpec } from "./button-spec";
import {
  MOTION_ALIVE,
  MOTION_APPEAR,
  MOTION_SPRINGS,
  MOTION_STEPS,
  MOTION_SWAP
} from "./motion.generated";

export * from "./type-roles";

export type ThemeMode = "light" | "dark";

export interface ThemePalette {
  windowBackground: string;
  sidebarBackground: string;
  sidebarShelf: string;
  /** Selected sidebar row card: near white in light, a step above the sidebar in dark. */
  rowSelectedFill: string;
  panelBackground: string;
  panelMuted: string;
  /** Pill behind inline code spans (Swift `inlineCodeFill`). */
  inlineCodeFill: string;
  chromeFill: string;
  chromeRaised: string;
  border: string;
  borderSoft: string;
  accent: string;
  accentSoft: string;
  /** Filled accent controls (primary, send, badges): the logo's apricot —
   *  Swift `accentFill`. `accent` stays the orange for lines and glyphs. */
  accentFill: string;
  /** Top / bottom of the raised accent surface (`accentSurface`). */
  accentFillTop: string;
  accentFillBottom: string;
  /** Label on `accentFill`: dark ink, like the logo's line art on apricot. */
  onAccent: string;
  success: string;
  danger: string;
  dangerSoft: string;
  /** Caution / degraded state — amber, kept apart from the orange accent. */
  warning: string;
  warningSoft: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  /** Tool rails, thinking and step details: quieter than `inkMuted` so the
   *  answer (`ink`) stands apart. >= 3.5:1 on every surface, not body text —
   *  Swift `MokunTheme.railInk`. */
  railInk: string;
  /** Drop-shadow ink (`withAlpha(palette.shadowInk, a)`): warm on light, black on dark. */
  shadowInk: string;
  /** Modal / shell backdrop dim, one value in both modes. */
  scrim: string;
  /** The riso print's paper (onboarding's cup panel): white in light, print brown in dark. */
  printPaper: string;
  /** The riso print's edge line, beside `printPaper`. */
  printEdge: string;
}

/** Generated from `contracts/palette.json` (`npm run palette:generate`); docs/Theming.md. */
export const lightPalette = LIGHT_PALETTE;
export const darkPalette = DARK_PALETTE;

/**
 * OS "Increase contrast" (`prefers-contrast: more`): every ink and line token
 * moves one step stronger — the same mapping as `MokunTheme` on the Mac.
 * Set by the shell (`usePrefersMoreContrast`), which re-renders on change.
 */
let increasedContrast = false;

export function setIncreasedContrast(on: boolean): void {
  increasedContrast = on;
}

function strengthened(palette: ThemePalette): ThemePalette {
  const out = { ...palette };
  for (const [role, from] of Object.entries(INCREASED_CONTRAST_ROLES) as [
    keyof ThemePalette,
    keyof ThemePalette
  ][]) {
    out[role] = palette[from];
  }
  return out;
}

const lightIncreased = strengthened(lightPalette);
const darkIncreased = strengthened(darkPalette);

/**
 * The raised accent surface every filled accent control shares — Swift
 * `MokunAccentFill`: a top-to-bottom bevel of the logo apricot, a light top
 * edge, a fine accent rim and a small neutral drop shadow. Pressing flattens it.
 */
export function accentSurface(
  palette: ThemePalette,
  pressed = false
): {
  background: string;
  boxShadow: string;
} {
  const spec = buttonSpec.primary;
  return {
    background: pressed
      ? `linear-gradient(180deg, ${palette.accentFillBottom}, ${palette.accentFill})`
      : `linear-gradient(180deg, ${palette.accentFillTop}, ${palette.accentFillBottom})`,
    boxShadow: [
      `inset 0 1px 0 rgba(255, 255, 255, ${pressed ? spec.glossPressed : spec.gloss})`,
      `inset 0 0 0 1px ${withAlpha(palette.accent, spec.rim)}`,
      `0 1px ${pressed ? 1 : 2}px ${withAlpha(palette.shadowInk, pressed ? spec.shadowPressed : spec.shadow)}`
    ].join(", ")
  };
}

export function paletteFor(mode: ThemeMode): ThemePalette {
  if (increasedContrast) return mode === "dark" ? darkIncreased : lightIncreased;
  return mode === "dark" ? darkPalette : lightPalette;
}

/**
 * Categorical tints for icon tiles (menu rows, file-kind tiles, source
 * avatars) — the React stand-in for Swift's system `.blue` / `.teal` /
 * `.purple` … on those surfaces. Hues are pulled toward the warm paper
 * palette (same family as the project colors) and lifted for dark mode so
 * a glyph in the tint stays legible on its own 13 % tile.
 */
export type TintId = keyof typeof LIGHT_TINTS;

/** A named tint or the theme accent. */
export type TintKey = TintId | "accent";

/** Generated from `contracts/palette.json`; the Mac reads the same hex as `MokunTheme.tint*`. */
export const lightTints: Readonly<Record<TintId, string>> = LIGHT_TINTS;
export const darkTints: Readonly<Record<TintId, string>> = DARK_TINTS;

export function tintColor(mode: ThemeMode, key: TintKey): string {
  if (key === "accent") return paletteFor(mode).accent;
  return (mode === "dark" ? darkTints : lightTints)[key];
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16)
  ];
}

/**
 * `Color.opacity(a)` equivalent: `fg` at `alpha` over transparency.
 * CSS accepts `rgba(r, g, b, a)` directly, so this is loss-free.
 */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * SwiftUI `.fill(fg.opacity(a))` painted over `bg` (inside the same layer
 * stack): composites `fg` at `alpha` over opaque `bg` and returns an opaque
 * hex — the exact color Swift renders for that stack.
 */
export function blendOver(fgHex: string, alpha: number, bgHex: string): string {
  const [fr, fgc, fb] = hexToRgb(fgHex);
  const [br, bgc, bb] = hexToRgb(bgHex);
  const mix = (f: number, b: number): number => Math.round(f * alpha + b * (1 - alpha));
  const hex2 = (n: number): string => n.toString(16).padStart(2, "0");
  return `#${hex2(mix(fr, br))}${hex2(mix(fgc, bgc))}${hex2(mix(fb, bb))}`;
}

/**
 * Derived sidebar fills quoted from `ContentViewSidebar.swift` /
 * `SessionListSupport.swift` (SwiftUI opacity layers, composited over the
 * sidebar background exactly as the `.background(...)` stacks sit there).
 */
export function sidebarDerivedColors(palette: ThemePalette) {
  const bg = palette.sidebarBackground;
  return {
    /** Switcher card: chromeRaised 0.72 + borderSoft 0.88 stroke. */
    switcherFill: blendOver(palette.chromeRaised, 0.72, bg),
    switcherStroke: withAlpha(palette.borderSoft, 0.88),
    /** Selected chat / active page / open design: a card in the centre sheet's tone (see `selectedRowCardStyle`). */
    selectedRowFill: "var(--mokun-panel-background)",
    selectedRowStroke: "var(--mokun-border-soft)",
    /** Utility shelf: flat on the ground, a top hairline 0.45. */
    shelfHairline: withAlpha(palette.borderSoft, 0.45),
    /** Column dividers: borderSoft 0.75 (sidebar) / 0.8 (trailing edge). */
    divider: withAlpha(palette.borderSoft, 0.75),
    trailingEdge: withAlpha(palette.borderSoft, 0.8),
    /** Count capsule (design folder rows). */
    countCapsule: withAlpha(palette.panelMuted, 0.58),
    /** Rename editor: panelBackground fill + borderSoft 0.86 stroke. */
    renameFill: palette.panelBackground,
    renameStroke: withAlpha(palette.borderSoft, 0.86)
  };
}

/**
 * The selected sidebar row as a small raised card: fill, hairline and shadow.
 * The hairline is an inset shadow so the row keeps its box; `ring` (an open
 * context menu's focus ring) stacks on top.
 */
export function selectedRowCardStyle(
  derived: ReturnType<typeof sidebarDerivedColors>,
  selected: boolean,
  ring?: string
): { background: string | undefined; boxShadow: string } {
  const shadows = selected
    ? [`inset 0 0 0 1px ${derived.selectedRowStroke}`, elevation("raised")]
    : [];
  if (ring) shadows.unshift(ring);
  return {
    background: selected ? derived.selectedRowFill : undefined,
    boxShadow: shadows.length > 0 ? shadows.join(", ") : "none"
  };
}

/**
 * The ambient wash behind the composer (accent-fill tone, static, barely
 * visible) at the conversation card's bottom centre.
 * @provenance design
 */
const COMPOSER_WASH_ALPHA = { light: 0.055, dark: 0.04 } as const;

/**
 * How opaque the ground lies over the window's backdrop (Swift `ShellGroundGlass.tint`).
 * @provenance design
 */
export const GROUND_GLASS_ALPHA = 0;

/** The window's ground: the plain ground tone, translucent over a window backdrop. */
export function groundBackdrop(mode: ThemeMode, translucent = false): { backgroundColor: string } {
  const tone = paletteFor(mode).sidebarBackground;
  return { backgroundColor: translucent ? withAlpha(tone, GROUND_GLASS_ALPHA) : tone };
}

/** Layer for the conversation card's bottom edge: a 760x300 ellipse behind the composer. */
export function composerWashLayer(mode: ThemeMode): string {
  const tone = withAlpha(paletteFor(mode).accentFill, COMPOSER_WASH_ALPHA[mode]);
  return `radial-gradient(ellipse 760px 300px at 50% 100%, ${tone} 0%, transparent 100%)`;
}

export const chipSpec = {
  paddingRegular: 8,
  paddingCompact: 6,
  gap: 6
} as const;

/** Clamp helper mirroring `MokunType.clamped`. */
export function clampTypeSize(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** `MokunType.chatSize`: base + offset clamped into [min, max]. */
export function chatSize(base: number, offset: number, min: number, max: number): number {
  return clampTypeSize(base + offset, min, max);
}

/**
 * `MokunType.proseMatchedSansSize` / `proseMatchedMonoSize`: system faces read
 * ~1pt larger next to Palatino prose and a rail must not outweigh the serif, so chrome sits 2pt under, floored at 11.
 */
export function proseMatchedSize(base: number): number {
  return Math.max(11, base - 2);
}

/**
 * Spacing scale (px) for padding / margin / gap — Swift `MokunSpace.scale`.
 * Values above the last step are page-scale layout and free.
 */
export const spaceScale = [0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 64] as const;

/** Glyph sizes by role — Swift `MokunIconSize`. */
export const iconSizes = {
  statusDot: 6,
  chevron: 10,
  tiny: 11,
  /** Beside caption text. */
  caption: 12,
  inline: 13,
  control: 14,
  /** Beside a section title. */
  title: 15,
  toolbar: 16,
  large: 20,
  prominent: 22,
  empty: 24,
  hero: 26,
  display: 28
} as const;

/** Square tiles that hold a glyph (icon tile, toolbar button, project badge) — Swift `MokunTileSize`. */
export const tileSizes = { xs: 20, sm: 24, md: 28, lg: 36, xl: 40 } as const;

/** Control heights — Swift `MokunControlSize` (scale 24 · 28 · 32 · 36 · 40 · 44). */
export const controlSizes = {
  miniIcon: 24,
  compactIcon: 28,
  regularIcon: 32,
  toolbarIcon: 36,
  compactPill: 32,
  fontStepper: 24,
  primaryButtonMinHeight: 40,
  heroButtonMinHeight: 44,
  secondaryButtonHeight: 36,
  primaryButtonPaddingX: 16,
  secondaryButtonPaddingX: 12,
  textFieldHeight: 40,
  toolbarButton: 32,
  row: 36,
  menuRow: 36,
  treeRow: 32,
  segment: 32,
  /** Menus, text fields and the segmented track of a settings row (Swift `SettingsControlMetrics.height`). */
  settingsControl: 32
} as const;

/** Text-field heights by size: Swift `mokunTextFieldChrome(height:)`; large is `MokunControlSize.textField`. */
export const fieldHeights = {
  compact: 28,
  regular: 32,
  /** A settings row's field: the row's control height at the body size. */
  settings: controlSizes.settingsControl,
  large: controlSizes.textFieldHeight
} as const;

export const controlHeightScale = [24, 28, 32, 36, 40, 44] as const;

/**
 * Header metrics — Swift `MokunHeaderMetrics` (`Views/MokunHeaders.swift`), same names.
 * A pane header is the one-row bar of a side pane / panel; a page header is the title +
 * subtitle + actions block of a Settings / destination page.
 */
export const headerMetrics = {
  paneHeight: controlSizes.row,
  paneLeadingInset: 14,
  paneTrailingInset: 8,
  paneActionSpacing: 2,
  pageInset: 32,
  pageTopInset: 28,
  pageBottomInset: 20,
  pageTrailingInset: 64,
  pageTitleSpacing: 6,
  pageActionSpacing: 8
} as const;

/** Divider strengths — Swift `MokunDividerStrength`: the `borderSoft` alpha of a line. */
export const dividerAlpha = { hairline: OPACITY.dimmed, section: OPACITY.strong } as const;
export type DividerStrength = keyof typeof dividerAlpha;

/** Corner radii by role — Swift `MokunRadius` (`App/MokunFonts.swift`). */
export const radii = {
  tick: 2,
  badge: 4,
  inlineCode: 5,
  glyph: 2,
  thumbnail: 4,
  segment: 6,
  toolbarButton: 7,
  row: 8,
  tile: 9,
  textField: 9,
  control: 10,
  cluster: 11,
  panel: 12,
  popover: 12,
  card: 14,
  bubble: 16,
  emptyCard: 18,
  composer: 20,
  /** Fully rounded capsule or dot (Tauri-only: CSS needs a radius, SwiftUI uses `Capsule`). */
  pill: 999
} as const;

/**
 * A drop-shadow level as a `box-shadow` value — Swift `MokunElevation`. The
 * generated stylesheet resolves the variable against the mode's `shadowInk`,
 * so a surface needs no palette for its shadow. Levels: contracts/palette.json.
 */
export function elevation(level: ElevationLevel): string {
  return `var(--mokun-elevation-${level})`;
}

/**
 * Named alpha steps — Swift `MokunOpacity` (`App/MokunOpacity.swift`), generated from
 * `contracts/palette.json`. Use a step for a stroke, wash or dimmed ink that equals it;
 * off-scale values stay quoted from the Swift view they mirror.
 */
export const opacity = OPACITY;

/**
 * Sidebar row metrics only. Column widths, breakpoints and the titlebar
 * height are layout facts owned by `SHELL_METRICS`
 * (`application/derived/shell-layout.ts`, pinned by `contracts/shell-layout.json`).
 */
export const sidebarMetrics = {
  rowHeight: 36,
  projectHeight: 52,
  rowCornerRadius: 8,
  iconColumnWidth: 22
} as const;

/**
 * Motion by role — Swift `MokunMotion`. `quick`, `standard` and `fade` read
 * `contracts/motion.json` (`motion.generated.ts`); the keywords below are the
 * curves the contract draws.
 * Inline `transition` strings and CSS (`--mokun-motion-*` / `--mokun-duration-*`
 * in globals.css) use these (ratchets in tokens.test.ts); `prefers-reduced-motion`
 * zeroes every transition globally.
 */
export const motionDuration = {
  quick: MOTION_STEPS.quick.durationMs,
  standard: MOTION_STEPS.standard.durationMs,
  pop: 260,
  fade: MOTION_STEPS.fade.durationMs,
  fill: 500,
  pulse: 900,
  breathe: 1500
} as const;

export const motion = {
  /** Hover, press, disclosure, small state flips (Swift `quick`). */
  quick: `${MOTION_STEPS.quick.durationMs}ms ease-out`,
  /** Expand / collapse, panels, layout changes, crossfades (Swift `standard`). */
  standard: `${MOTION_STEPS.standard.durationMs}ms ease-in-out`,
  /** The playful confirmation pop (copied ✓) — Swift `pop`. */
  pop: "260ms cubic-bezier(0.34, 1.56, 0.64, 1)",
  /** A card that leaves on its own (toast): slower than `standard` (Swift `fade`). */
  fade: `${MOTION_STEPS.fade.durationMs}ms ease-out`,
  /** A bar filling toward its value, no overshoot (Swift `fill`). */
  fill: "500ms ease-out",
  /** Heartbeat of a mark that says "working right now", each way (Swift `pulse`). */
  pulse: "900ms ease-in-out",
  /** A loading placeholder's idle breathing, each way (Swift `breathe`). */
  breathe: "1500ms ease-in-out",
  /** Reduced-motion override value. */
  none: "0ms"
} as const;

const pressDurationMs = MOTION_SPRINGS.press.settleMs;
const sendDurationMs = MOTION_SPRINGS.send.settleMs;

/**
 * The motion contract's named moments (`contracts/motion.json`), by what they animate.
 * `transition` strings drop into inline styles; the spring ones carry a sampled `linear()` easing.
 * `prefers-reduced-motion` zeroes transitions globally like every other role.
 */
export const motionNamed = {
  /** A pressed control scales to `scale` and springs back (Swift `MokunMotion.press`). */
  press: {
    scale: MOTION_SPRINGS.press.scale,
    durationMs: pressDurationMs,
    transition: `transform ${pressDurationMs}ms ${MOTION_SPRINGS.press.easing}`
  },
  /** The composer's send moment, softer than `press` (Swift `MokunMotion.send`). */
  send: {
    durationMs: sendDurationMs,
    transition: `transform ${sendDurationMs}ms ${MOTION_SPRINGS.send.easing}`
  },
  /** Opacity 0 to 1 and a rise of `rise` px over `quick` (Swift `MokunMotion.appearRise`). */
  appear: {
    rise: MOTION_APPEAR.rise,
    durationMs: MOTION_STEPS[MOTION_APPEAR.step].durationMs,
    curve: `cubic-bezier(${MOTION_STEPS[MOTION_APPEAR.step].curve.join(", ")})`
  },
  /** Content replaced in place cross-fades over `quick`. */
  swap: {
    durationMs: MOTION_STEPS[MOTION_SWAP.step].durationMs,
    transition: `opacity ${MOTION_STEPS[MOTION_SWAP.step].durationMs}ms cubic-bezier(${MOTION_STEPS[MOTION_SWAP.step].curve.join(", ")})`
  },
  /** The slow breathing of a live indicator and the caret's blink, in seconds. */
  alive: MOTION_ALIVE
} as const;

/**
 * The first send of a conversation (`use-first-send-glide.ts`): the greeting and starters leave
 * while the composer glides to its bottom slot and the transcript rises in behind it. The curve is
 * Swift `MokunMotion.glide`'s; the offsets are points, the times milliseconds.
 */
export const firstSend = {
  curve: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  /** The composer's flight; its position only, never its width. */
  glideMs: 450,
  /** What leaves moves up by `leaveRise` and blurs by `leaveBlur` over `motionDuration.standard`. */
  leaveRise: 8,
  leaveBlur: 4,
  /** The transcript starts after `enterDelayMs`, rises `enterRise` over `enterMs`. */
  enterDelayMs: 120,
  enterRise: 12,
  enterMs: 260
} as const;

/**
 * Full cycle of the looping keyframes in globals.css (`--mokun-cycle-*`).
 * `breath` is one resting breath, slow enough that a working dot never reads as an alert.
 */
export const motionCycle = {
  spin: 900,
  glow: 1400,
  shimmer: 1600,
  /** The running tool's three dots, one lit window per dot (6 frames of 200 ms). */
  ellipsis: 1200,
  sonar: 1800,
  breath: 4000
} as const;

/**
 * How long transient feedback stays — Swift `MokunMotion.toastSeconds` /
 * `toastActionSeconds` / `copiedSeconds` (pinned in tokens.test.ts). A toast
 * that offers an action stays longer so the action can be reached.
 */
export const transientMs = {
  toast: 4000,
  toastWithAction: 6000,
  /** The "Copied" check that replaces a copy control's glyph. */
  copied: 1400
} as const;

/**
 * Notice card metrics, one spec for every in-surface banner — Swift
 * `MokunNoticeMetrics`: tone at `fillAlpha` fill / `strokeAlpha` stroke, a
 * `glyph`-point tone glyph, caption-size medium text.
 */
export const noticeMetrics = {
  fillAlpha: 0.1,
  strokeAlpha: 0.28,
  glyph: 14,
  gap: 10,
  paddingH: 12,
  paddingV: 8
} as const;

/**
 * Stacking order, low to high. Every `zIndex` / `z-index` reads this table
 * (ratchet in tokens.test.ts; `globals.css` mirrors it as `--mokun-z-*`).
 * Layers that open from inside another (a menu in a modal, an alert over a
 * dialog) sit above it by construction, so no site needs its own number.
 */
export const layers = {
  /** Siblings inside one component that must not fall behind each other. */
  base: 0,
  content: 1,
  /** In-pane floating parts: browser overlays, toolbars, chips. */
  raised: 10,
  /** Pinned headers, drag regions, resize handles, drop targets. */
  sticky: 20,
  /** Window title bar and window controls. */
  chrome: 30,
  /** Full-window shell sheets (settings, customize). */
  overlay: 40,
  /** Dialogs and command palettes. */
  modal: 50,
  /** Anchored popovers and composer pickers. */
  popover: 60,
  /** Context and popup menus, above any modal that opens them. */
  menu: 70,
  /** Confirmations, above every dialog. */
  alert: 80,
  toast: 90
} as const;

export const statusColors = {
  generating: "accent",
  success: "success",
  danger: "danger",
  muted: "inkMuted"
} as const satisfies Record<string, keyof ThemePalette>;

export const focusRing = {
  width: 2,
  colorKey: "accent",
  offset: 1
} as const satisfies { width: number; colorKey: keyof ThemePalette; offset: number };

/** The alpha of a button-state layer that is the same in both modes. */
const state = (role: keyof typeof INTERACTION_ALPHA): number => INTERACTION_ALPHA[role].light;

/**
 * Per-state opacity layers of the Swift button styles in `MokunFonts.swift`
 * (`MokunPrimaryButtonStyle`, `MokunSecondaryButtonStyle`,
 * `MokunIconButtonStyle`, `MokunDangerIconButtonStyle`). Swift has no hover
 * state (plain/custom styles on macOS) and disables its focus effect; the
 * CSS state plane in globals.css adds only a faint hover for Windows/Linux.
 * The layers that are also `--mokun-*` variables read the contract's
 * `interaction` table; the rest are inline-only values.
 */
export const buttonStateOpacity = {
  primary: {
    fill: 1,
    disabled: state("primaryDisabled"),
    labelDisabled: state("primaryLabelDisabled"),
    shadow: state("primaryShadow"),
    shadowPressed: state("primaryShadowPressed")
  },
  secondary: {
    fill: state("secondaryFill"),
    pressed: state("secondaryPressed"),
    stroke: buttonSpec.secondary.stroke,
    disabled: buttonSpec.secondary.disabled
  },
  icon: {
    disabled: buttonSpec.toolbar.disabled,
    fill: state("iconFill"),
    pressed: state("iconPressed"),
    stroke: 0.62,
    strokePressed: state("iconStrokePressed")
  },
  dangerIcon: {
    label: buttonSpec.dangerIcon.label,
    labelPressed: state("dangerLabelPressed"),
    fill: buttonSpec.dangerIcon.fill,
    pressed: state("dangerIconPressed"),
    stroke: buttonSpec.dangerIcon.stroke
  }
} as const;
