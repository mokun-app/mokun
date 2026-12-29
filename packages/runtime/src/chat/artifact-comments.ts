/**
 * Comment pins on HTML chat artifacts (Design tab). The shared comment model
 * (`tools/artifact/artifact-comment-model.ts`, also the whiteboard's) with a DOM
 * anchor — the element the user picked in the preview. Stored beside the
 * page in `.mokun/specs/<file>.comments.json` with a revision, so two clients
 * editing pins never overwrite each other silently. The runtime owns ids,
 * normalization and what a Send carries (`artifact-comments-send.ts`); clients render.
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";

import {
  fingerprintAt,
  normalizeFingerprint,
  normalizeSlideRef,
  reanchorComments,
  slideRefAt,
  type ElementFingerprint,
  type PinSlide,
  type SlideRef
} from "./artifact-comment-anchors.js";

import {
  markArtifactCommentsSent,
  patchArtifactComment,
  type ArtifactComment
} from "../tools/artifact/artifact-comment-model.js";
import { refuse, type DesignRefusal } from "../design/design-error.js";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { validateSandbox } from "../workspace/guards.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";

export interface DomCommentAnchor extends Partial<SlideRef> {
  /** CSS selector of the picked element (the picker's `selector`). */
  selector: string;
  /** The element's tag and text at pin time; read pins follow it when the page changes (`artifact-comment-anchors.ts`). `slideId` / `slidePath` (see `SlideRef`) are set on pins inside a deck slide with an id. */
  fingerprint?: ElementFingerprint;
  /** Short caption of the element (the picker's chip label). */
  label: string;
  /** Element box in CSS px of the viewport it was picked in. */
  rect: { x: number; y: number; width: number; height: number };
  viewport: { width: number; height: number };
}

/** `detached` and `slide` (the pin's slide as the page has it now) are derived on read, never stored. */
export type HtmlArtifactComment = ArtifactComment<DomCommentAnchor> & {
  detached?: true;
  slide?: PinSlide;
};

export interface ArtifactCommentsFile {
  revision: number;
  comments: HtmlArtifactComment[];
}

export type ArtifactCommentOp =
  | { op: "add"; anchor: unknown; text?: string; at?: number; scene?: string }
  | { op: "update"; id: string; text?: string; resolved?: boolean; excluded?: boolean }
  | { op: "remove"; id: string }
  | { op: "mark_sent"; ids: string[] }
  /** Runtime only (no client op parses to it): a turn's change carried these out. */
  | { op: "mark_done"; ids: string[]; from: string };

/** Dump-size limits (Latin-character equivalents), not window budgets. */
const LIMITS = { comments: 200, textChars: 4_000, selectorChars: 600, labelChars: 120 };

/**
 * Longest scene id a pin keeps (the motion kit's `scene:<id>` label).
 * @provenance cap
 */
const SCENE_ID_CHARS = 80;

const EMPTY: ArtifactCommentsFile = { revision: 0, comments: [] };

export function artifactCommentsPath(pageAbs: string): string {
  return path.join(
    path.dirname(pageAbs),
    ".mokun",
    "specs",
    `${path.basename(pageAbs)}.comments.json`
  );
}

function cut(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text.slice(0, latinEquivalentCutIndex(text, max));
}

function finite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** A client-provided anchor, or null when it has no selector. */
export function normalizeDomAnchor(raw: unknown): DomCommentAnchor | null {
  if (!isRecord(raw)) return null;
  const selector = cut(raw.selector, LIMITS.selectorChars);
  if (!selector) return null;
  const rect = isRecord(raw.rect) ? raw.rect : {};
  const viewport = isRecord(raw.viewport) ? raw.viewport : {};
  return {
    selector,
    label: cut(raw.label, LIMITS.labelChars) || selector,
    rect: {
      x: finite(rect.x),
      y: finite(rect.y),
      width: Math.max(0, finite(rect.width)),
      height: Math.max(0, finite(rect.height))
    },
    viewport: {
      width: Math.max(0, finite(viewport.width)),
      height: Math.max(0, finite(viewport.height))
    }
  };
}

/**
 * The moment of a pin placed on a motion page: `at` in seconds (ms precision) and the scene it falls in. Neither
 * is kept without a valid `at`; every other comment has no moment.
 */
export function normalizeCommentMoment(raw: {
  at?: unknown;
  scene?: unknown;
}): { at: number; scene?: string } | null {
  if (typeof raw.at !== "number" || !Number.isFinite(raw.at) || raw.at < 0) return null;
  const scene = cut(raw.scene, SCENE_ID_CHARS);
  return { at: Math.round(raw.at * 1000) / 1000, ...(scene ? { scene } : {}) };
}

function normalizeComment(raw: unknown): HtmlArtifactComment | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const anchor = normalizeDomAnchor(raw.anchor);
  if (!anchor) return null;
  const fingerprint = isRecord(raw.anchor)
    ? normalizeFingerprint(raw.anchor.fingerprint)
    : undefined;
  const createdAt =
    typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt))
      ? raw.createdAt
      : new Date().toISOString();
  return {
    id: raw.id,
    anchor: {
      ...anchor,
      ...(fingerprint ? { fingerprint } : {}),
      ...(isRecord(raw.anchor) ? normalizeSlideRef(raw.anchor) : {})
    },
    text: cut(raw.text, LIMITS.textChars),
    author: raw.author === "mokun" ? "mokun" : "user",
    createdAt,
    ...(raw.resolved === true ? { resolved: true } : {}),
    ...(raw.excluded === true ? { excluded: true } : {}),
    ...normalizeCommentMoment(raw),
    ...(typeof raw.sentAt === "string" && !Number.isNaN(Date.parse(raw.sentAt))
      ? { sentAt: raw.sentAt }
      : {}),
    ...(typeof raw.doneFrom === "string" && raw.resolved === true ? { doneFrom: raw.doneFrom } : {})
  };
}

/**
 * A comments file that is not valid pin JSON would be overwritten by the next
 * edit; move it aside (`<file>.corrupt`, newest kept) so the pins stay recoverable.
 */
function setAsideCorruptComments(file: string): void {
  try {
    renameSync(file, `${file}.corrupt`);
  } catch (error) {
    noteSuppressedError("artifact-comments.set-aside", error, "best-effort");
  }
}

/** The pins as stored (selectors as pinned, no derived state). */
export function readStoredComments(pageAbs: string): ArtifactCommentsFile {
  const file = artifactCommentsPath(pageAbs);
  if (!existsSync(file)) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(parsed)) {
      setAsideCorruptComments(file);
      return EMPTY;
    }
    const seen = new Set<string>();
    const comments = (Array.isArray(parsed.comments) ? parsed.comments : [])
      .map(normalizeComment)
      .filter((comment): comment is HtmlArtifactComment => {
        if (comment === null || seen.has(comment.id)) return false;
        seen.add(comment.id);
        return true;
      })
      .slice(0, LIMITS.comments);
    return { revision: Math.max(0, Math.trunc(finite(parsed.revision))), comments };
  } catch (error) {
    noteSuppressedError("artifact-comments.read", error, "best-effort");
    if (error instanceof SyntaxError) setAsideCorruptComments(file);
    return EMPTY;
  }
}

/** The page file's source, or null when it cannot be read. */
export function readPageSource(pageAbs: string): string | null {
  try {
    return readFileSync(pageAbs, "utf8");
  } catch (error) {
    noteSuppressedError("artifact-comments.read-page", error, "probe");
    return null;
  }
}

/** The pins checked against the page as it is now: followed to a moved element, or `detached`. */
function anchoredComments(pageAbs: string, file: ArtifactCommentsFile): ArtifactCommentsFile {
  const html = file.comments.some((comment) => comment.anchor.fingerprint)
    ? readPageSource(pageAbs)
    : null;
  return html === null ? file : { ...file, comments: reanchorComments(html, file.comments) };
}

export function readArtifactComments(pageAbs: string): ArtifactCommentsFile {
  return anchoredComments(pageAbs, readStoredComments(pageAbs));
}

function writeArtifactComments(pageAbs: string, file: ArtifactCommentsFile): void {
  const target = validateSandbox(path.dirname(pageAbs), artifactCommentsPath(pageAbs));
  openHarnessOwnedDirSync(path.dirname(pageAbs), ".mokun/specs");
  writeFileAtomic(target, `${JSON.stringify(file, null, 2)}\n`);
}

/**
 * The open pins of `fromPage` (not resolved, not yet sent) as the first pins of
 * `toPage`, the copy of the same page: a pin holds a selector, a fingerprint
 * and a slide id, nothing that names where the page sits, so only the file they
 * are kept in follows the copy. Resolved and sent pins stay with the source.
 * Nothing is written when `toPage` already has pins or there is nothing open.
 */
export function carryOpenArtifactComments(fromPage: string, toPage: string): number {
  const open = readStoredComments(fromPage).comments.filter(
    (comment) => !comment.resolved && !comment.sentAt
  );
  if (open.length === 0 || readStoredComments(toPage).comments.length > 0) return 0;
  writeArtifactComments(toPage, { revision: 1, comments: open });
  return open.length;
}

function applyOp(
  comments: HtmlArtifactComment[],
  op: ArtifactCommentOp,
  page: string | null
): HtmlArtifactComment[] {
  switch (op.op) {
    case "add": {
      const anchor = normalizeDomAnchor(op.anchor);
      if (!anchor || comments.length >= LIMITS.comments) return comments;
      const fingerprint = page === null ? null : fingerprintAt(page, anchor.selector);
      const slide = page === null ? undefined : slideRefAt(page, anchor.selector);
      return [
        ...comments,
        {
          id: `cm-${randomBytes(4).toString("hex")}`,
          anchor: { ...anchor, ...(fingerprint ? { fingerprint } : {}), ...slide },
          text: cut(op.text, LIMITS.textChars),
          author: "user",
          createdAt: new Date().toISOString(),
          ...normalizeCommentMoment(op)
        }
      ];
    }
    case "update":
      return comments.map((item) =>
        item.id === op.id
          ? patchArtifactComment(item, {
              ...(op.text !== undefined ? { text: cut(op.text, LIMITS.textChars) } : {}),
              ...(op.resolved !== undefined ? { resolved: op.resolved === true } : {}),
              ...(op.excluded !== undefined ? { excluded: op.excluded === true } : {})
            })
          : item
      );
    case "remove":
      return comments.filter((item) => item.id !== op.id);
    case "mark_sent":
      return markArtifactCommentsSent(comments, op.ids);
    case "mark_done":
      return comments.map((item) =>
        op.ids.includes(item.id) ? { ...item, resolved: true, doneFrom: op.from } : item
      );
  }
}

/** Parse a client op list; unknown shapes are dropped. */
export function parseArtifactCommentOps(raw: unknown): ArtifactCommentOp[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry): ArtifactCommentOp[] => {
    if (!isRecord(entry)) return [];
    const id = typeof entry.id === "string" ? entry.id : "";
    switch (entry.op) {
      case "add":
        return [
          {
            op: "add",
            anchor: entry.anchor,
            ...(typeof entry.text === "string" ? { text: entry.text } : {}),
            ...(typeof entry.at === "number" ? { at: entry.at } : {}),
            ...(typeof entry.scene === "string" ? { scene: entry.scene } : {})
          }
        ];
      case "update":
        return id
          ? [
              {
                op: "update",
                id,
                ...(typeof entry.text === "string" ? { text: entry.text } : {}),
                ...(typeof entry.resolved === "boolean" ? { resolved: entry.resolved } : {}),
                ...(typeof entry.excluded === "boolean" ? { excluded: entry.excluded } : {})
              }
            ]
          : [];
      case "remove":
        return id ? [{ op: "remove", id }] : [];
      case "mark_sent":
        return Array.isArray(entry.ids)
          ? [{ op: "mark_sent", ids: entry.ids.filter((v): v is string => typeof v === "string") }]
          : [];
      default:
        return [];
    }
  });
}

/**
 * Apply ops on top of `baseRevision`. A stale base is refused with the
 * current file so the client re-applies on what is there.
 */
export function updateArtifactComments(
  pageAbs: string,
  baseRevision: number,
  ops: readonly ArtifactCommentOp[]
):
  | { ok: true; file: ArtifactCommentsFile }
  | { ok: false; conflict: true; file: ArtifactCommentsFile }
  | (DesignRefusal & { conflict: false; file: ArtifactCommentsFile }) {
  const current = readStoredComments(pageAbs);
  const shown = anchoredComments(pageAbs, current);
  if (baseRevision !== current.revision) return { ok: false, conflict: true, file: shown };
  // An add that cannot land is refused with its reason — never dropped silently.
  const adds = ops.filter((op) => op.op === "add");
  if (adds.some((op) => normalizeDomAnchor(op.anchor) === null)) {
    return { ...refuse("comment_no_anchor"), conflict: false, file: shown };
  }
  if (current.comments.length + adds.length > LIMITS.comments) {
    return {
      ...refuse("comments_full", { count: LIMITS.comments }),
      conflict: false,
      file: shown
    };
  }
  const page = adds.length > 0 ? readPageSource(pageAbs) : null;
  const comments = ops.reduce((all, op) => applyOp(all, op, page), current.comments);
  const next = { revision: current.revision + 1, comments };
  writeArtifactComments(pageAbs, next);
  return { ok: true, file: anchoredComments(pageAbs, next) };
}

/**
 * Pins a per-pin Send names (`pinIds`), in list order: open, written by the
 * user, with text. Picking a pin by id is the user's explicit choice, so it
 * also carries a pin left out of the bulk Send (`excluded`) or sent before.
 */
export function selectedArtifactComments(
  comments: readonly HtmlArtifactComment[],
  pinIds: readonly string[]
): HtmlArtifactComment[] {
  const wanted = new Set(pinIds);
  return comments.filter(
    (item) =>
      wanted.has(item.id) && !item.resolved && item.author === "user" && item.text.trim().length > 0
  );
}

/** The wire's optional `pinIds`: absent (or not a list) = every open pin. */
export function parseArtifactCommentPinIds(raw: unknown): string[] | undefined {
  return Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === "string" && id.length > 0)
    : undefined;
}
