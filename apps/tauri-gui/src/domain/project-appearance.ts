/**
 * Project appearance plane — Phosphor icon catalog and soft project palette.
 *
 * Authority: Swift `App/ProjectAppearance.swift` (`PhosphorIcons.catalog`,
 * `ProjectPalette.colors`). The bundled `Phosphor.ttf` (MIT) is copied from the
 * Swift client so icon ids render the same glyphs by codepoint; the palette
 * hexes are the sRGB triples from `ProjectPalette` converted once here.
 *
 * Pure module: no React, no icons re-derived from tool names. Unknown ids fall
 * back to the folder/amber defaults (same as Swift `resolve`).
 */

import { uiText } from "../i18n/ui-text.js";

export interface ProjectIconEntry {
  id: string;
  label: string;
  /** Unicode codepoint in the bundled Phosphor regular font. */
  codePoint: number;
}

export const PROJECT_ICON_CATALOG: readonly ProjectIconEntry[] = [
  { id: "folder", label: uiText("projects.appearance.icons.folder"), codePoint: 0xe24a },
  { id: "folder-open", label: uiText("projects.appearance.icons.folderOpen"), codePoint: 0xe256 },
  {
    id: "rocket-launch",
    label: uiText("projects.appearance.icons.rocketLaunch"),
    codePoint: 0xe3fe
  },
  { id: "briefcase", label: uiText("projects.appearance.icons.briefcase"), codePoint: 0xe0ee },
  { id: "book-open", label: uiText("projects.appearance.icons.bookOpen"), codePoint: 0xe0e6 },
  { id: "notebook", label: uiText("projects.appearance.icons.notebook"), codePoint: 0xe34e },
  { id: "note-pencil", label: uiText("projects.appearance.icons.notePencil"), codePoint: 0xe34c },
  { id: "file-text", label: uiText("projects.appearance.icons.fileText"), codePoint: 0xe23a },
  { id: "code", label: uiText("projects.appearance.icons.code"), codePoint: 0xe1bc },
  {
    id: "terminal-window",
    label: uiText("projects.appearance.icons.terminalWindow"),
    codePoint: 0xeae8
  },
  { id: "bug", label: uiText("projects.appearance.icons.bug"), codePoint: 0xe5f4 },
  { id: "gear", label: uiText("projects.appearance.icons.gear"), codePoint: 0xe270 },
  { id: "wrench", label: uiText("projects.appearance.icons.wrench"), codePoint: 0xe5d4 },
  { id: "flask", label: uiText("projects.appearance.icons.flask"), codePoint: 0xe79e },
  { id: "lightbulb", label: uiText("projects.appearance.icons.lightbulb"), codePoint: 0xe2dc },
  { id: "brain", label: uiText("projects.appearance.icons.brain"), codePoint: 0xe74e },
  { id: "sparkle", label: uiText("projects.appearance.icons.sparkle"), codePoint: 0xe6a2 },
  { id: "star", label: uiText("projects.appearance.icons.star"), codePoint: 0xe46a },
  { id: "heart", label: uiText("projects.appearance.icons.heart"), codePoint: 0xe2a8 },
  { id: "palette", label: uiText("projects.appearance.icons.palette"), codePoint: 0xe6c8 },
  { id: "paint-brush", label: uiText("projects.appearance.icons.paintBrush"), codePoint: 0xe6f0 },
  { id: "camera", label: uiText("projects.appearance.icons.camera"), codePoint: 0xe10e },
  { id: "image", label: uiText("projects.appearance.icons.image"), codePoint: 0xe2ca },
  { id: "music-notes", label: uiText("projects.appearance.icons.musicNotes"), codePoint: 0xe340 },
  { id: "video", label: uiText("projects.appearance.icons.video"), codePoint: 0xe740 },
  { id: "chart-bar", label: uiText("projects.appearance.icons.chartBar"), codePoint: 0xe150 },
  {
    id: "chart-line-up",
    label: uiText("projects.appearance.icons.chartLineUp"),
    codePoint: 0xe156
  },
  {
    id: "presentation-chart",
    label: uiText("projects.appearance.icons.presentationChart"),
    codePoint: 0xe656
  },
  { id: "table", label: uiText("projects.appearance.icons.table"), codePoint: 0xe476 },
  { id: "database", label: uiText("projects.appearance.icons.database"), codePoint: 0xe1de },
  { id: "globe", label: uiText("projects.appearance.icons.globe"), codePoint: 0xe288 },
  { id: "planet", label: uiText("projects.appearance.icons.planet"), codePoint: 0xe652 },
  { id: "compass", label: uiText("projects.appearance.icons.compass"), codePoint: 0xe1c8 },
  { id: "map-pin", label: uiText("projects.appearance.icons.mapPin"), codePoint: 0xe316 },
  {
    id: "airplane-tilt",
    label: uiText("projects.appearance.icons.airplaneTilt"),
    codePoint: 0xe5d6
  },
  { id: "house", label: uiText("projects.appearance.icons.house"), codePoint: 0xe2c2 },
  { id: "buildings", label: uiText("projects.appearance.icons.buildings"), codePoint: 0xe102 },
  {
    id: "shopping-cart",
    label: uiText("projects.appearance.icons.shoppingCart"),
    codePoint: 0xe41e
  },
  {
    id: "currency-dollar",
    label: uiText("projects.appearance.icons.currencyDollar"),
    codePoint: 0xe550
  },
  { id: "calendar", label: uiText("projects.appearance.icons.calendar"), codePoint: 0xe108 },
  { id: "clock", label: uiText("projects.appearance.icons.clock"), codePoint: 0xe19a },
  { id: "target", label: uiText("projects.appearance.icons.target"), codePoint: 0xe47c },
  { id: "flag", label: uiText("projects.appearance.icons.flag"), codePoint: 0xe244 },
  { id: "trophy", label: uiText("projects.appearance.icons.trophy"), codePoint: 0xe67e },
  {
    id: "graduation-cap",
    label: uiText("projects.appearance.icons.graduationCap"),
    codePoint: 0xe62c
  },
  { id: "chat-circle", label: uiText("projects.appearance.icons.chatCircle"), codePoint: 0xe168 },
  { id: "envelope", label: uiText("projects.appearance.icons.envelope"), codePoint: 0xe214 },
  { id: "users", label: uiText("projects.appearance.icons.users"), codePoint: 0xe4d6 },
  { id: "shield-check", label: uiText("projects.appearance.icons.shieldCheck"), codePoint: 0xe40c },
  { id: "leaf", label: uiText("projects.appearance.icons.leaf"), codePoint: 0xe2da },
  { id: "tree", label: uiText("projects.appearance.icons.tree"), codePoint: 0xe6da },
  { id: "sun", label: uiText("projects.appearance.icons.sun"), codePoint: 0xe472 },
  { id: "moon", label: uiText("projects.appearance.icons.moon"), codePoint: 0xe330 },
  { id: "fire", label: uiText("projects.appearance.icons.fire"), codePoint: 0xe242 },
  { id: "lightning", label: uiText("projects.appearance.icons.lightning"), codePoint: 0xe2de },
  { id: "atom", label: uiText("projects.appearance.icons.atom"), codePoint: 0xe5e4 },
  { id: "robot", label: uiText("projects.appearance.icons.robot"), codePoint: 0xe762 },
  {
    id: "game-controller",
    label: uiText("projects.appearance.icons.gameController"),
    codePoint: 0xe26e
  },
  { id: "puzzle-piece", label: uiText("projects.appearance.icons.puzzlePiece"), codePoint: 0xe596 },
  { id: "gift", label: uiText("projects.appearance.icons.gift"), codePoint: 0xe276 },
  { id: "coffee", label: uiText("projects.appearance.icons.coffee"), codePoint: 0xe1c2 },
  {
    id: "magnifying-glass",
    label: uiText("projects.appearance.icons.magnifyingGlass"),
    codePoint: 0xe30c
  },
  { id: "tag", label: uiText("projects.appearance.icons.tag"), codePoint: 0xe478 },
  {
    id: "bookmark-simple",
    label: uiText("projects.appearance.icons.bookmarkSimple"),
    codePoint: 0xe0ea
  },
  {
    id: "pencil-simple",
    label: uiText("projects.appearance.icons.pencilSimple"),
    codePoint: 0xe3b4
  },
  { id: "microphone", label: uiText("projects.appearance.icons.microphone"), codePoint: 0xe326 }
] as const;

export const DEFAULT_PROJECT_ICON_ID = "folder";
export const SHARED_CHAT_ICON_ID = "chat-circle";

export interface ProjectColorEntry {
  id: string;
  label: string;
  /** Hex for the light theme (sRGB from `ProjectPalette`). */
  light: string;
  /** Hex for the dark theme (sRGB from `ProjectPalette`). */
  dark: string;
}

export const PROJECT_COLORS: readonly ProjectColorEntry[] = [
  {
    id: "amber",
    label: uiText("projects.appearance.colors.amber"),
    light: "#F08B42",
    dark: "#F7A066"
  },
  {
    id: "terracotta",
    label: uiText("projects.appearance.colors.terracotta"),
    light: "#CD6B54",
    dark: "#E18E78"
  },
  {
    id: "rose",
    label: uiText("projects.appearance.colors.rose"),
    light: "#C8677C",
    dark: "#DF8FA0"
  },
  {
    id: "plum",
    label: uiText("projects.appearance.colors.plum"),
    light: "#946CA9",
    dark: "#B992CE"
  },
  {
    id: "indigo",
    label: uiText("projects.appearance.colors.indigo"),
    light: "#6776BD",
    dark: "#909FDC"
  },
  {
    id: "teal",
    label: uiText("projects.appearance.colors.teal"),
    light: "#3B948F",
    dark: "#67BDB4"
  },
  {
    id: "sage",
    label: uiText("projects.appearance.colors.sage"),
    light: "#739A66",
    dark: "#95BE85"
  },
  {
    id: "slate",
    label: uiText("projects.appearance.colors.slate"),
    light: "#737B86",
    dark: "#9EA8B4"
  }
] as const;

export const DEFAULT_PROJECT_COLOR_ID = "amber";

const ICON_BY_ID: ReadonlyMap<string, ProjectIconEntry> = new Map(
  PROJECT_ICON_CATALOG.map((entry) => [entry.id, entry])
);
const COLOR_BY_ID: ReadonlyMap<string, ProjectColorEntry> = new Map(
  PROJECT_COLORS.map((entry) => [entry.id, entry])
);

const DEFAULT_ICON: ProjectIconEntry = ICON_BY_ID.get(DEFAULT_PROJECT_ICON_ID) ?? {
  id: DEFAULT_PROJECT_ICON_ID,
  label: uiText("projects.appearance.icons.folder"),
  codePoint: 0xe24a
};
const DEFAULT_COLOR: ProjectColorEntry = COLOR_BY_ID.get(DEFAULT_PROJECT_COLOR_ID) ?? {
  id: DEFAULT_PROJECT_COLOR_ID,
  label: uiText("projects.appearance.colors.amber"),
  light: "#F08B42",
  dark: "#F7A066"
};

/** Resolve an icon id, falling back to the default folder icon. */
export function resolveProjectIcon(id: string | null | undefined): ProjectIconEntry {
  if (typeof id === "string" && id.length > 0) {
    const match = ICON_BY_ID.get(id);
    if (match) return match;
  }
  return DEFAULT_ICON;
}

/** Resolve a color id, falling back to the accent (amber). */
export function resolveProjectColor(id: string | null | undefined): ProjectColorEntry {
  if (typeof id === "string" && id.length > 0) {
    const match = COLOR_BY_ID.get(id);
    if (match) return match;
  }
  return DEFAULT_COLOR;
}

/** Hex for a project color under the active theme. */
export function projectColorHex(id: string | null | undefined, theme: "light" | "dark"): string {
  const color = resolveProjectColor(id);
  return theme === "dark" ? color.dark : color.light;
}

/** The Phosphor glyph character for an icon id (empty if the codepoint is invalid). */
export function projectIconGlyph(id: string | null | undefined): string {
  const entry = resolveProjectIcon(id);
  return String.fromCodePoint(entry.codePoint);
}

const FNV_OFFSET = 14_695_981_039_346_656_037n;
const FNV_PRIME = 1_099_511_628_211n;
const U64 = (1n << 64n) - 1n;

/**
 * A code workspace has no colour of its own: the palette entry its name picks, the same on every
 * launch and the same as the Mac's (`CodeWorkspaceTree.displayColorId`, FNV-1a over the UTF-8 bytes).
 */
export function nameColorId(name: string): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(name)) {
    hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & U64;
  }
  return (
    PROJECT_COLORS[Number(hash % BigInt(PROJECT_COLORS.length))]?.id ?? DEFAULT_PROJECT_COLOR_ID
  );
}
