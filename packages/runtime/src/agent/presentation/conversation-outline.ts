/**
 * Conversation outline: chapter dividers (`mark_chapter`), suggested side
 * tasks (`suggest_side_task`) and the table of contents clients float beside
 * a long transcript. The runtime decides the entries; clients draw the dashes,
 * the divider rows and the chip, and jump with the entry's anchor id.
 *
 * Small local models rarely mark chapters, so a conversation without any
 * falls back to one entry per user request — the outline is useful either way.
 */

import type { StoreMessage } from "../store/agent-store-types.js";
import { truncate } from "../../utils/text-utils.js";

export interface ChapterPresentation {
  title: string;
  summary?: string;
}

export type SideTaskStatus = "offered" | "started" | "dismissed";

export interface SideTaskPresentation {
  title: string;
  /** One or two plain sentences for the card. */
  summary: string;
  /** Self-contained first message of the new session. */
  prompt: string;
  status: SideTaskStatus;
  /** The session `startSideTask` created. */
  sessionId?: string;
}

export interface ConversationOutlineEntry {
  /** Message id to scroll to (the chapter's tool row, or the user message). */
  anchorMessageId: string;
  title: string;
  summary?: string;
  kind: "chapter" | "request";
}

export interface ConversationOutline {
  entries: ConversationOutlineEntry[];
}

const TITLE_MAX = 80; // @provenance cap
const SUMMARY_MAX = 240; // @provenance cap
const PROMPT_MAX = 16_000; // @provenance cap
/** Fewer entries than this is no table of contents worth floating. */
export const OUTLINE_MIN_ENTRIES = 3; // @provenance design

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${truncate(text, max - 1, "").trimEnd()}…` : text;
}

export function chapterFromArgs(args: Record<string, unknown>): ChapterPresentation | undefined {
  const title = clip(args.title, TITLE_MAX);
  if (!title) return undefined;
  const summary = clip(args.summary, SUMMARY_MAX);
  return summary ? { title, summary } : { title };
}

export function sideTaskFromArgs(args: Record<string, unknown>): SideTaskPresentation | undefined {
  const title = clip(args.title, TITLE_MAX);
  const prompt =
    typeof args.prompt === "string" ? truncate(args.prompt.trim(), PROMPT_MAX, "") : "";
  if (!title || !prompt) return undefined;
  return { title, summary: clip(args.summary, SUMMARY_MAX), prompt, status: "offered" };
}

/** The outline tools: their steps are chapter and side-task rows of the timeline, never rail steps. */
export function isOutlineTool(toolName: string | undefined): boolean {
  return toolName === "mark_chapter" || toolName === "suggest_side_task";
}

/**
 * Whether a step is an outline row. A frontdoor call (`session action=suggest`) is judged by the
 * handler its arguments resolve to, which the presentation builder stamps as `outline`; the raw
 * name alone covers steps stored before the stamp.
 */
export function isOutlineStep(step: { toolName?: string; outline?: boolean }): boolean {
  return step.outline === true || isOutlineTool(step.toolName);
}

/** The `outline` stamp a step takes from the presentation it was built from. */
export function outlineStamp(
  presentation:
    | { outline?: boolean; chapter?: ChapterPresentation; sideTask?: SideTaskPresentation }
    | undefined
): { outline?: true } {
  return presentation?.outline || presentation?.chapter || presentation?.sideTask
    ? { outline: true }
    : {};
}

/**
 * Presentation fields the outline tools add to their step (empty for every other tool).
 * `toolName` is the effective handler, so a frontdoor action and its legacy name present alike.
 */
export function outlineToolPresentationFields(
  toolName: string,
  args: Record<string, unknown>
): { outline?: true; chapter?: ChapterPresentation; sideTask?: SideTaskPresentation } {
  if (toolName === "mark_chapter") {
    const chapter = chapterFromArgs(args);
    return { outline: true, ...(chapter ? { chapter } : {}) };
  }
  if (toolName === "suggest_side_task") {
    const sideTask = sideTaskFromArgs(args);
    return { outline: true, ...(sideTask ? { sideTask } : {}) };
  }
  return {};
}

/** The first non-empty line of a request, clipped — the outline entry until a model title exists. */
export function requestTitle(text: string): string {
  const firstLine = text.split("\n").find((line) => line.trim()) ?? "";
  return clip(firstLine, TITLE_MAX);
}

export function isOutlineRequest(message: StoreMessage): boolean {
  return (
    message.role === "user" && message.audience !== "control" && requestTitle(message.text) !== ""
  );
}

/**
 * The outline of `messages`, or null when it would have fewer than
 * {@link OUTLINE_MIN_ENTRIES} entries. With marked chapters: the opening
 * request, then each chapter. Without: every user request, titled by the
 * model's short title when the idle side call stored one (`requestTitle`).
 */
export function deriveConversationOutline(
  messages: readonly StoreMessage[]
): ConversationOutline | null {
  // Every state snapshot asks; the store replaces the array on each change.
  const cached = outlineCache.get(messages);
  if (cached !== undefined) return cached;
  const outline = computeOutline(messages);
  outlineCache.set(messages, outline);
  return outline;
}

const outlineCache = new WeakMap<readonly StoreMessage[], ConversationOutline | null>();

function computeOutline(messages: readonly StoreMessage[]): ConversationOutline | null {
  const chapters: ConversationOutlineEntry[] = [];
  const requests: ConversationOutlineEntry[] = [];
  for (const message of messages) {
    const chapter = message.presentation?.chapter;
    if (chapter && message.presentation?.phase !== "failed") {
      chapters.push({
        anchorMessageId: message.id,
        title: chapter.title,
        ...(chapter.summary ? { summary: chapter.summary } : {}),
        kind: "chapter"
      });
    } else if (isOutlineRequest(message)) {
      requests.push({
        anchorMessageId: message.id,
        title: message.requestTitle ?? requestTitle(message.text),
        kind: "request"
      });
    }
  }
  const entries = chapters.length > 0 ? [...requests.slice(0, 1), ...chapters] : requests;
  return entries.length >= OUTLINE_MIN_ENTRIES ? { entries } : null;
}
