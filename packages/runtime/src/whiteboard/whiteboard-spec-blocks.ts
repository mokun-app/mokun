/**
 * Normalization of the structured element kinds — tables, task cards, emoji
 * stickers, and design-page references — plus the object-level attributes every element shares
 * (rotation, group, lock). Browser-safe.
 */

import { isDesignDevice } from "../contracts/design-devices.js";
import {
  defaultPageBox,
  parseWhiteboardPage,
  formatWhiteboardPage
} from "./whiteboard-page-ref.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardBox,
  type WhiteboardElement
} from "./whiteboard-spec-types.js";
import { normalizeWhiteboardColor } from "./whiteboard-colors.js";

type Raw = Record<string, unknown>;
type Flow = ((size: { width?: number; height: number }) => WhiteboardBox) | null;

function text(value: unknown, max: number): string {
  return typeof value === "string"
    ? value.slice(0, max)
    : typeof value === "number"
      ? String(value).slice(0, max)
      : "";
}

function id(value: unknown, prefix: string, assign: (prefix: string) => string): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : assign(prefix);
}

export interface BlockContext {
  flowed: Flow;
  normalizeBox(value: unknown, fallback: WhiteboardBox): WhiteboardBox;
  assignId: (prefix: string) => string;
  dropped: string[];
  index: number;
}

/** Rows of plain-text cells; ragged rows are padded, caps apply. */
function tableRows(value: unknown): string[][] {
  const rows = (Array.isArray(value) ? value : [])
    .slice(0, WHITEBOARD_LIMITS.tableRows)
    .map((row) =>
      (Array.isArray(row) ? row : [row])
        .slice(0, WHITEBOARD_LIMITS.tableCols)
        .map((cell) => text(cell, WHITEBOARD_LIMITS.cellChars))
    );
  const cols = Math.max(1, ...rows.map((row) => row.length));
  const filled =
    rows.length > 0
      ? rows
      : [
          ["", ""],
          ["", ""]
        ];
  return filled.map((row) => [
    ...row,
    ...Array.from({ length: Math.max(0, cols - row.length) }, () => "")
  ]);
}

const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeBlock(raw: Raw, context: BlockContext): WhiteboardElement | null {
  const { flowed } = context;
  if (raw.kind === "table") {
    const rows = tableRows(raw.rows);
    const width = Math.min(960, 160 * (rows[0]?.length ?? 2));
    const height = Math.min(1200, 44 * rows.length);
    const fontSize =
      typeof raw.fontSize === "number" && Number.isFinite(raw.fontSize)
        ? Math.round(Math.max(8, Math.min(48, raw.fontSize)))
        : undefined;
    return {
      id: id(raw.id, "el", context.assignId),
      kind: "table",
      box: context.normalizeBox(
        raw.box,
        flowed ? flowed({ width, height }) : { x: 40, y: 40, width, height }
      ),
      rows,
      ...(raw.header === true ? { header: true } : {}),
      ...(fontSize !== undefined && fontSize !== 14 ? { fontSize } : {})
    };
  }
  if (raw.kind === "card") {
    // A card's first words are its title: one sent with only `text` shows them, never an empty card.
    const titleChars = WHITEBOARD_LIMITS.cardTitleChars;
    const titled = text(raw.title ?? raw.content, titleChars);
    const body = text(raw.text, WHITEBOARD_LIMITS.cardTextChars).trim();
    const title = titled.trim() ? titled : (body.split("\n")[0] ?? "").slice(0, titleChars);
    const details = titled.trim() ? body : body.split("\n").slice(1).join("\n").trim();
    const assignee = text(raw.assignee, WHITEBOARD_LIMITS.assigneeChars).trim();
    const due =
      typeof raw.due === "string" && DUE_RE.test(raw.due.trim()) ? raw.due.trim() : undefined;
    return {
      id: id(raw.id, "el", context.assignId),
      kind: "card",
      box: context.normalizeBox(
        raw.box,
        flowed ? flowed({ width: 280, height: 132 }) : { x: 40, y: 40, width: 280, height: 132 }
      ),
      title,
      ...(details ? { text: details } : {}),
      ...(assignee ? { assignee } : {}),
      ...(due ? { due } : {}),
      color: normalizeWhiteboardColor(raw.color, "#2f6fde", "ink")
    };
  }
  if (raw.kind === "emoji") {
    const emoji = text(raw.emoji, 16).trim();
    // Pictographs only: nothing that could read as markup.
    if (!emoji || /[<>&"'`]/.test(emoji)) {
      context.dropped.push(`element ${context.index + 1}: emoji needs a pictograph`);
      return null;
    }
    return {
      id: id(raw.id, "el", context.assignId),
      kind: "emoji",
      box: context.normalizeBox(
        raw.box,
        flowed ? flowed({ width: 96, height: 96 }) : { x: 40, y: 40, width: 96, height: 96 }
      ),
      emoji
    };
  }
  if (raw.kind === "page") return normalizePage(raw, context);
  return null;
}

/** A design page by reference: a readable ref, an optional device and title; anything else is not a page. */
function normalizePage(raw: Raw, context: BlockContext): WhiteboardElement | null {
  const named = raw.page ?? raw.ref ?? raw.path;
  const page = parseWhiteboardPage(named);
  if (!page) {
    context.dropped.push(
      `element ${context.index + 1}: page needs ref "<chatId>/artifacts/<folder>/<page>.html"${
        typeof named === "string" ? ` (got "${named.slice(0, 80)}")` : ""
      }`
    );
    return null;
  }
  const device = typeof raw.device === "string" ? raw.device.trim().toLowerCase() : undefined;
  if (device !== undefined && !isDesignDevice(device)) {
    context.dropped.push(
      `element ${context.index + 1}: device "${device.slice(0, 40)}" is not a preview device (phone, tablet, desktop)`
    );
  }
  const kept =
    device !== undefined && isDesignDevice(device) && device !== "fit" ? device : undefined;
  const title = text(raw.title, WHITEBOARD_LIMITS.pageTitleChars).trim();
  const size = defaultPageBox(kept);
  return {
    id: id(raw.id, "el", context.assignId),
    kind: "page",
    box: context.normalizeBox(
      raw.box,
      context.flowed ? context.flowed(size) : { x: 40, y: 40, ...size }
    ),
    page: formatWhiteboardPage(page),
    ...(title ? { title } : {}),
    ...(kept ? { device: kept } : {}),
    ...(raw.missing === true ? { missing: true as const } : {})
  };
}

/** Rotation, group, and lock — the attributes every element may carry. */
export function withCommonAttributes(element: WhiteboardElement, raw: Raw): WhiteboardElement {
  const next = { ...element };
  delete next.rotation;
  delete next.group;
  delete next.locked;
  if (
    element.kind !== "stroke" &&
    typeof raw.rotation === "number" &&
    Number.isFinite(raw.rotation)
  ) {
    const degrees = Math.round((((raw.rotation % 360) + 360) % 360) * 10) / 10;
    if (degrees !== 0 && degrees !== 360) next.rotation = degrees;
  }
  if (typeof raw.group === "string" && raw.group.trim())
    next.group = raw.group.trim().slice(0, 120);
  if (raw.locked === true) next.locked = true;
  return next;
}
