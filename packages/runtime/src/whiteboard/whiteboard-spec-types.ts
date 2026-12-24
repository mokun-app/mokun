/**
 * Whiteboard spec types + limits.
 * Browser-safe: the editor core bundles this file, so no node imports.
 */

import type { DesignDevice } from "../contracts/design-devices.js";
import { contrastRatio, type Rgb } from "../design/design-system-contrast.js";
import type { ArtifactComment } from "../tools/artifact/artifact-comment-model.js";
import type { WhiteboardAlign, WhiteboardFont, WhiteboardShadow } from "./whiteboard-design.js";
import type { WhiteboardShapeKind } from "./whiteboard-shapes.js";

export type { WhiteboardAlign, WhiteboardFont, WhiteboardShadow, WhiteboardShapeKind };

export interface WhiteboardBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WhiteboardTweak {
  id: string;
  label: string;
  kind: "color" | "number";
  value: string | number;
  min?: number;
  max?: number;
}

export interface WhiteboardText {
  text: string;
  list?: "bullet" | "number";
  marks?: Array<{
    start: number;
    end: number;
    mark: "bold" | "italic" | "underline" | "strike" | "link";
    href?: string;
  }>;
}

/** Object-level controls every element may carry (Miro/Mural). */
export interface WhiteboardElementCommon {
  /** Degrees clockwise around the box center; box kinds only, omitted = 0. */
  rotation?: number;
  /** Items sharing a group id select and move as one (⌘G). */
  group?: string;
  /** Locked: selectable, but not moved, resized, edited, or deleted. */
  locked?: boolean;
}

export type WhiteboardElement = WhiteboardElementCommon &
  (
    | {
        id: string;
        kind: "text";
        box: WhiteboardBox;
        content: string | WhiteboardText;
        fontSize: number;
        color: string;
        /** Face override. Omitted uses the board face, or the editorial size split. */
        font?: WhiteboardFont;
        align?: WhiteboardAlign;
        lineHeight?: number;
        tracking?: number;
        /** Id into spec.tweaks (kind color). The renderer paints this instead of `color`. */
        colorTweak?: string;
        /** Id into spec.tweaks (kind number). The renderer paints this instead of `fontSize`. */
        sizeTweak?: string;
      }
    | {
        id: string;
        kind: "shape";
        shape: WhiteboardShapeKind;
        box: WhiteboardBox;
        fill: string;
        stroke: string;
        strokeWidth: number;
        radius?: number;
        /** Id into spec.tweaks (kind color). The renderer paints this instead of `fill`. */
        fillTweak?: string;
        /** Text inside the shape, centered (every shape but a line). */
        content?: string | WhiteboardText;
        /** Omitted = 16. */
        fontSize?: number;
        /** Omitted = dark ink. */
        textColor?: string;
        /** Omitted = center. */
        align?: WhiteboardAlign;
        /** Face of the shape's text; omitted = sans. */
        font?: WhiteboardFont;
        /** A mind-map node: Tab adds a child, Enter a sibling; its branch lays itself out. */
        mind?: boolean;
      }
    | {
        id: string;
        kind: "stroke";
        points: Array<{ x: number; y: number }>;
        color: string;
        width: number;
        /** Highlighter: wide, translucent ink (text stays readable through it). */
        highlight?: boolean;
      }
    | {
        /** Sticky note: colored paper that holds its own text (the Miro primitive). */
        id: string;
        kind: "sticky";
        box: WhiteboardBox;
        content: string | WhiteboardText;
        color: string;
        fontSize: number;
        /** Omitted = center. */
        align?: WhiteboardAlign;
        /** Face of the note's text; omitted = sans. */
        font?: WhiteboardFont;
      }
    | {
        /** User-placed picture. `src` is an inline `data:image/…;base64` URL only. */
        id: string;
        kind: "image";
        box: WhiteboardBox;
        src: string;
        alt?: string;
      }
    | {
        /** Grid of plain-text cells; columns and rows share the box evenly. */
        id: string;
        kind: "table";
        box: WhiteboardBox;
        rows: string[][];
        /** First row is a header (bold, tinted). */
        header?: boolean;
        /** Omitted = 14. */
        fontSize?: number;
      }
    | {
        /** Task card (Kanban): title, optional details, assignee, due date, color stripe. */
        id: string;
        kind: "card";
        box: WhiteboardBox;
        title: string;
        text?: string;
        assignee?: string;
        /** ISO date `YYYY-MM-DD`. */
        due?: string;
        color: string;
      }
    | {
        /** Emoji sticker, scaled to its box. */
        id: string;
        kind: "emoji";
        box: WhiteboardBox;
        emoji: string;
      }
    | {
        /**
         * A design page by reference — drawn from its thumbnail, never from its
         * markup. `page` is `<sessionId>/artifacts/<folder>/<page>.html`, the
         * path the preview route names (`whiteboard-page-ref.ts`).
         */
        id: string;
        kind: "page";
        box: WhiteboardBox;
        page: string;
        /** Header label; omitted = the page's file name. */
        title?: string;
        /** Device the page is laid out at; omitted = the viewer's own size. */
        device?: Exclude<DesignDevice, "fit">;
        /** The design board found no such page any more (kept, never dropped). */
        missing?: true;
      }
  );

/** A text label on a connector; `at` is its place along the path (0 = from, 1 = to). */
export interface WhiteboardConnectorLabel {
  text: string;
  at: number;
}

export type WhiteboardConnectorSide = "top" | "right" | "bottom" | "left";
export type WhiteboardConnectorShape = "curved" | "elbow" | "straight";

export interface WhiteboardPoint {
  x: number;
  y: number;
}

/**
 * Arrow or line. Each end is attached to an element or frame (`from` / `to`,
 * it follows the item) or free on the board (`fromPoint` / `toPoint`, Miro's
 * standalone line end) — exactly one of the pair.
 */
export interface WhiteboardConnector {
  id: string;
  from?: string;
  to?: string;
  fromPoint?: WhiteboardPoint;
  toPoint?: WhiteboardPoint;
  /** Text labels along the path (Miro allows several). */
  labels?: WhiteboardConnectorLabel[];
  /** Bend points the path passes through, in board pixels (dragged from the line). */
  waypoints?: WhiteboardPoint[];
  color: string;
  /** Arrowheads: at `to` (arrow), at both ends (both), or none (line). */
  style: "arrow" | "line" | "both";
  /** Path shape. Omitted = curved (the Miro default). */
  shape?: WhiteboardConnectorShape;
  /** Side of the `from` box the path leaves. Omitted = the side facing the other end. */
  fromSide?: WhiteboardConnectorSide;
  /** Side of the `to` box the path enters. Omitted = the side facing the other end. */
  toSide?: WhiteboardConnectorSide;
  /** Stroke width in board pixels. Omitted = 2. */
  width?: number;
  dash?: boolean;
  /**
   * A flow between two `page` elements may start at a piece of the source
   * page — a CSS selector, "this button leads there". Only meaningful with
   * `from` and `to` attached.
   */
  anchor?: string;
  /**
   * Read from the pages' real links by the design board (`design-board-links.ts`),
   * which keeps it true to them. A connector the user or the model touches stops
   * being derived.
   */
  derived?: true;
}

/** Where a comment pin sits: element/frame + fraction of its box, or a board point. */
export interface WhiteboardCommentAnchor {
  elementId?: string;
  frameId?: string;
  fx?: number;
  fy?: number;
  x?: number;
  y?: number;
}

/** A persisted comment (the shared artifact comment model). Never rendered into the static board. */
export type WhiteboardComment = ArtifactComment<WhiteboardCommentAnchor>;

export interface WhiteboardFrame {
  id: string;
  name: string;
  box: WhiteboardBox;
  /** Ids into spec.tweaks. The same id on two frames is one shared value. */
  tweakIds: string[];
  elements: WhiteboardElement[];
  notes?: string;
  hidden?: boolean;
  /** Locked: the frame cannot be moved, resized, or deleted. */
  locked?: boolean;
  font?: WhiteboardFont;
  radius?: number;
  shadow?: WhiteboardShadow;
}

export interface WhiteboardSpec {
  /** 2 added the `page` element; a version-1 board reads as is and is written as 2. */
  schemaVersion: 2;
  title: string;
  board: {
    color: string;
    font?: WhiteboardFont;
    radius?: number;
    shadow?: WhiteboardShadow;
  };
  tweaks: WhiteboardTweak[];
  frames: WhiteboardFrame[];
  /** Free items on the board itself (board coordinates), painted above frames. */
  elements?: WhiteboardElement[];
  connectors?: WhiteboardConnector[];
  comments?: WhiteboardComment[];
  /** Dot-voting tallies by element id. */
  votes?: Record<string, number>;
  /** Emoji reactions by element id: emoji → count. */
  reactions?: Record<string, Record<string, number>>;
}

/**
 * `frames`, `elementsPerFrame`, `freeElements` and `connectors` are budgets on
 * what one edit may ADD (refused with an error the model reads). A board that
 * is read or saved is never cut to them: the user's strokes and pastes count too.
 */
export const WHITEBOARD_LIMITS = {
  frames: 40,
  elementsPerFrame: 200,
  freeElements: 400,
  strokePoints: 400,
  textChars: 8_000,
  notesChars: 4_000,
  fontSizeMin: 8,
  fontSizeMax: 200,
  // The board has no edge; these only keep geometry finite, far past anywhere a camera is panned to.
  coordinateMin: -1_000_000,
  coordinateMax: 1_000_000,
  defaultFrameWidth: 720,
  defaultFrameHeight: 400,
  defaultTextWidth: 240,
  defaultTextHeight: 80,
  defaultStickySize: 200,
  connectors: 200,
  connectorLabels: 8,
  waypoints: 24,
  tableRows: 30,
  tableCols: 12,
  cellChars: 500,
  reactionKinds: 8,
  connectorWidthMin: 1,
  connectorWidthMax: 8,
  pageRefChars: 400,
  anchorChars: 200,
  pageTitleChars: 120,
  commentChars: 2_000,
  boardTitleChars: 200,
  frameNameChars: 120,
  connectorLabelChars: 120,
  cardTitleChars: 300,
  cardTextChars: 2_000,
  assigneeChars: 60,
  imageAltChars: 300,
  mindNodeChars: 400,
  tweakLabelChars: 120,
  textMarks: 200,
  /** ~2.2 MB of base64 per picture; the editor downscales before placing. */
  imageSrcChars: 3_000_000
} as const;

/** Sticky paper colors by name (the model may say "yellow"). */
export const WHITEBOARD_STICKY_COLORS: Record<string, string> = {
  yellow: "#fef3bd",
  orange: "#ffd8a8",
  pink: "#fcc2d7",
  purple: "#e5dbff",
  blue: "#d0ebff",
  green: "#d3f9d8",
  gray: "#e9ecef"
};

export const WHITEBOARD_DEFAULT_TEXT_COLOR = "#1a1a1a";
/** Warm paper. Invalid colors fall back here; an explicit `#rrggbb` is kept. */
export const WHITEBOARD_DEFAULT_BOARD_COLOR = "#f4f0e8";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const SHORT_HEX_RE = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/** Named colors as paper (fills: shapes, notes, the board) — the sticky palette. */
const PAPER_NAMES: Record<string, string> = {
  ...WHITEBOARD_STICKY_COLORS,
  red: "#ffc9c9",
  white: "#ffffff",
  black: "#1a1a1a"
};
/** Named colors as ink (text, lines, connectors, pen) — readable on paper. */
const INK_NAMES: Record<string, string> = {
  yellow: "#e39a12",
  orange: "#e0501a",
  pink: "#d63d87",
  purple: "#6d4dd3",
  blue: "#2f6fde",
  green: "#2e9d57",
  gray: "#5f6b7a",
  red: "#e03131",
  white: "#ffffff",
  black: "#1a1a1a"
};

/**
 * `#rrggbb`, `#rgb`, or a palette name (`pink`) — a name is paper for fills
 * and ink for text and lines, so "make it pink" never needs a guessed hex.
 * Anything else drops to the given fallback.
 */
export function normalizeWhiteboardColor(
  value: unknown,
  fallback: string,
  role: "paper" | "ink" = "paper"
): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim().toLowerCase();
  if (HEX_COLOR_RE.test(text)) return text;
  const short = SHORT_HEX_RE.exec(text);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const names = role === "ink" ? INK_NAMES : PAPER_NAMES;
  return Object.hasOwn(names, text) ? names[text]! : fallback;
}

/** The palette names, as a model may send them (same set for paper and ink). */
export const WHITEBOARD_COLOR_NAMES = Object.keys(INK_NAMES);

/** True when `normalizeWhiteboardColor` reads `value` without falling back. */
export function isWhiteboardColor(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  return HEX_COLOR_RE.test(text) || SHORT_HEX_RE.test(text) || Object.hasOwn(PAPER_NAMES, text);
}

/** The palette name a stored hex came from (as paper or as ink), so a kind change can repaint it in its new role. */
export function whiteboardColorName(hex: string): string | undefined {
  const value = hex.toLowerCase();
  return WHITEBOARD_COLOR_NAMES.find(
    (name) => PAPER_NAMES[name] === value || INK_NAMES[name] === value
  );
}

const hexChannels = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** WCAG contrast of two `#rrggbb` colors: 1 (same) … 21 (black on white). */
export function whiteboardContrast(a: string, b: string): number {
  return contrastRatio(hexChannels(a), hexChannels(b));
}
