/**
 * Quick edit — a small change to a selection in a design viewer ("bolder",
 * "more air") answered by one warm side call (`agent/side-call/warm-side-call.ts`)
 * instead of an agent turn. The model gets the selected markup as the page
 * file holds it and answers exact text replacements inside it; nothing it
 * says is applied unless every replacement is evidence-checked here against
 * the page file: its `old` text occurs exactly once, inside the selection,
 * and the result stays within the budget. Any miss refuses the whole answer —
 * the caller then sends the request as an ordinary turn. Pure: page text in,
 * edited text out; the write is the Design tab's one user-write path.
 */

import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";
import {
  pickedElementSelector,
  type PickedElement
} from "../tools/browser-pane/browser-pane-pick-reference.js";
import { extractLeakedInbandCalls } from "../agent/dialect/inband-extract.js";
import { parseJsonLenient } from "../agent/dialect/json-repair.js";
import { coerceLooseJsonValue } from "../agent/dialect/tool-arg-json.js";
import { toolWritesFiles } from "../tools/tool-effects.js";
import { scaleToolBudget } from "../utils/tool-call-context.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";
import { countTokens } from "../utils/tokenizer.js";
import { isRecord } from "../utils/unknown-record.js";
import { VOID_TAGS } from "./design-html-tree.js";
import { budgetSelection, mergeRanges, sourceOuterRange } from "./design-selection-context.js";
import { formatDesignViewState, type DesignViewState } from "./design-view-state.js";

/**
 * Markup of the whole selection a quick edit takes at the core default window
 * (a card-sized component); a larger selection is a turn's work.
 * @provenance design
 */
const QUICK_EDIT_SELECTION_BASE_CHARS = 6_000;
/** Replacements one answer may carry. @provenance cap */
const QUICK_EDIT_MAX_EDITS = 8;
/** JSON scaffolding of an answer around its strings, per replacement, in tokens. @provenance derived */
const REPLY_TOKENS_PER_EDIT = 16;
/** Replacements named in the history notice; the count covers the rest. @provenance cap */
const NOTICE_MAX_EDITS = 6;
/** One quoted string in the notice, in Latin-character equivalents. @provenance cap */
const NOTICE_SNIPPET_CHARS = 120;
/** The user's sentence in the notice and the run label. @provenance cap */
const SENTENCE_CHARS = 160;

/** Why an answer or a selection cannot be applied as a quick edit. */
export type QuickEditRefusal =
  | "selection_unresolved"
  | "selection_too_large"
  | "invalid_answer"
  | "declined"
  | "not_found"
  | "ambiguous"
  | "outside_selection"
  | "overlapping"
  | "oversized"
  | "unbalanced"
  | "script";

export type QuickEditResult<T> = { ok: true; value: T } | { ok: false; reason: QuickEditRefusal };

const refused = (reason: QuickEditRefusal): { ok: false; reason: QuickEditRefusal } => ({
  ok: false,
  reason
});

/** The selection as the page file holds it. */
export interface QuickEditSelection {
  elements: Array<{ selector: string; html: string; styles: string }>;
  /** Merged spans of the selected elements in the page file. */
  ranges: Array<{ start: number; end: number }>;
  /** Most replacement text an answer may add. */
  maxNewChars: number;
}

/** One replacement of an answer. */
export interface QuickEdit {
  old: string;
  new: string;
}

/**
 * The picked elements located in the page file by their structural selector.
 * Refuses an element the file cannot name once (shadow root, frame, a path
 * the file does not hold) and a selection too large to be a small change.
 */
export function resolveQuickEditSelection(
  pageHtml: string,
  picked: readonly PickedElement[],
  windowTokens?: number
): QuickEditResult<QuickEditSelection> {
  const maxChars = scaleToolBudget(QUICK_EDIT_SELECTION_BASE_CHARS, windowTokens);
  const budgeted = budgetSelection([...picked], pageHtml, windowTokens);
  const located: Array<{ selector: string; start: number; end: number; styles: string }> = [];
  for (const [index, element] of picked.entries()) {
    if (element.shadow || element.frameUrl) return refused("selection_unresolved");
    const selector = pickedElementSelector(element.path);
    const range = sourceOuterRange(pageHtml, selector);
    if (!range) return refused("selection_unresolved");
    const styles = Object.entries(budgeted[index]?.computedStyles ?? {})
      .map(([property, value]) => `${property}: ${value}`)
      .join("; ");
    located.push({ selector, ...range, styles });
  }
  if (located.length === 0) return refused("selection_unresolved");
  const ranges = mergeRanges(located);
  if (ranges.reduce((sum, range) => sum + range.end - range.start, 0) > maxChars) {
    return refused("selection_too_large");
  }
  return {
    ok: true,
    value: {
      elements: located.map(({ selector, start, end, styles }) => ({
        selector,
        html: pageHtml.slice(start, end),
        styles
      })),
      ranges,
      maxNewChars: maxChars
    }
  };
}

/**
 * The side call's brief: the whole instruction and payload for the last user
 * message of the warm form (the live prefix stays byte-identical in front).
 */
export function buildQuickEditBrief(input: {
  sentence: string;
  pageRef: string;
  view: DesignViewState | null;
  selection: QuickEditSelection;
}): string {
  const { selection } = input;
  const view = formatDesignViewState(input.view);
  const elements = selection.elements.map(
    (element, index) =>
      `Selected element ${index + 1} of ${selection.elements.length} (\`${element.selector}\`)\n` +
      `\`\`\`html\n${element.html}\n\`\`\`` +
      (element.styles ? `\nComputed styles: ${element.styles}` : "")
  );
  return [
    "Quick edit of a design page. This is a side request: reply with one JSON object only. Call no tool and write no file.",
    "",
    `Request from the user: ${input.sentence.trim()}`,
    `Page: \`${input.pageRef}\`${view ? ` — ${view}` : ""}`,
    "",
    "Change only the selected element(s) below, as exact text replacements in the page file. " +
      'Copy each "old" character for character from the markup shown; it must occur exactly once in the whole page file, ' +
      'so start from the element\'s own start tag and include enough of it to be unique. "new" replaces it. ' +
      "You cannot see the page's stylesheet: change the element's own attributes, inline style or content. " +
      "Keep every replacement small; add no script. " +
      'If the request cannot be done this way (it needs the stylesheet, other elements or a new structure), reply {"replacements": []}.',
    'Reply shape: {"replacements": [{"old": "…", "new": "…"}]}',
    "",
    ...elements
  ].join("\n");
}

/**
 * Tokens a reply may take: every replacement can carry as much as the
 * selection holds, twice (its old and new text), plus the JSON around them.
 */
export function quickEditReplyTokens(selection: QuickEditSelection): number {
  const markup = selection.elements.reduce((sum, element) => sum + countTokens(element.html), 0);
  return 2 * markup + QUICK_EDIT_MAX_EDITS * REPLY_TOKENS_PER_EDIT;
}

/** The replacements an answer names; `declined` is the model saying it needs a turn. */
export function parseQuickEditReply(text: string): QuickEditResult<QuickEdit[]> {
  const parsed = parseJsonLenient(text, { expectRoot: "object" });
  if (!parsed.ok || !isRecord(parsed.value) || !Array.isArray(parsed.value.replacements)) {
    return refused("invalid_answer");
  }
  return readEdits(
    parsed.value.replacements.map((row: unknown) =>
      isRecord(row) ? { old: row.old, new: row.new } : null
    )
  );
}

function readEdits(
  rows: ReadonlyArray<{ old: unknown; new: unknown } | null>
): QuickEditResult<QuickEdit[]> {
  if (rows.length === 0) return refused("declined");
  if (rows.length > QUICK_EDIT_MAX_EDITS) return refused("invalid_answer");
  const edits: QuickEdit[] = [];
  for (const row of rows) {
    if (!row || typeof row.old !== "string" || typeof row.new !== "string") {
      return refused("invalid_answer");
    }
    if (!row.old || row.old === row.new) return refused("invalid_answer");
    edits.push({ old: row.old, new: row.new });
  }
  return { ok: true, value: edits };
}

const samePage = (ref: string, pageRef: string): boolean =>
  ref.trim().replace(/^\.\//, "").toLowerCase() === pageRef.toLowerCase();

/**
 * The answer a model gave as a tool call instead of JSON: on a transport where
 * tools are text, "call no tool" does not hold, and a local model may answer the
 * brief with a `workspace_replace` of the selected page. A call of a file-writing
 * tool (`tool-effects.ts`) that replaces text in this page (and nothing else) is
 * read as the same replacements; any other call is not an answer. The edits
 * then pass the same checks as a JSON reply.
 */
export function quickEditsFromToolCall(
  text: string,
  pageRef: string
): QuickEditResult<QuickEdit[]> {
  const { calls } = extractLeakedInbandCalls(text, []);
  if (calls.length === 0) return refused("invalid_answer");
  const rows: Array<{ old: unknown; new: unknown } | null> = [];
  for (const call of calls) {
    const args = coerceLooseJsonValue(call.function.arguments);
    if (!toolWritesFiles(call.function.name) || !isRecord(args)) return refused("invalid_answer");
    if (typeof args.path !== "string" || !samePage(args.path, pageRef)) {
      return refused("invalid_answer");
    }
    const listed = coerceLooseJsonValue(args.edits ?? args.replacements);
    const entries = Array.isArray(listed) ? listed : [args];
    for (const entry of entries) {
      rows.push(isRecord(entry) ? { old: entry.old_string, new: entry.new_string } : null);
    }
  }
  // A write that carries no replacement (a whole new file) states no edit of the selection.
  return rows.length === 0 ? refused("invalid_answer") : readEdits(rows);
}

const TAG_RE = /<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>/g;

/** Opening minus closing tags per tag name: an edit that keeps it keeps the tree's shape. */
function tagBalance(text: string): Map<string, number> {
  const balance = new Map<string, number>();
  for (const [, closing, tag, selfClosing] of text.matchAll(TAG_RE)) {
    const name = tag!.toLowerCase();
    if (selfClosing || VOID_TAGS.has(name)) continue;
    balance.set(name, (balance.get(name) ?? 0) + (closing ? -1 : 1));
  }
  return balance;
}

function sameBalance(a: string, b: string): boolean {
  const left = tagBalance(a);
  const right = tagBalance(b);
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    if ((left.get(name) ?? 0) !== (right.get(name) ?? 0)) return false;
  }
  return true;
}

const scriptCount = (text: string): number => (text.match(/<script\b/gi) ?? []).length;

/**
 * The page with the replacements applied, on evidence only: each `old` occurs
 * exactly once in the page file and inside the selection, replacements do not
 * overlap, they add no more than the budget, keep every tag balanced and add
 * no script. Everything outside the selection stays byte-identical.
 */
export function applyQuickEdits(
  pageHtml: string,
  selection: QuickEditSelection,
  edits: readonly QuickEdit[]
): QuickEditResult<string> {
  const located: Array<{ start: number; end: number; next: string }> = [];
  for (const edit of edits) {
    const start = pageHtml.indexOf(edit.old);
    if (start < 0) return refused("not_found");
    if (pageHtml.indexOf(edit.old, start + 1) >= 0) return refused("ambiguous");
    const end = start + edit.old.length;
    if (!selection.ranges.some((range) => start >= range.start && end <= range.end)) {
      return refused("outside_selection");
    }
    if (scriptCount(edit.new) > scriptCount(edit.old)) return refused("script");
    if (!sameBalance(edit.old, edit.new)) return refused("unbalanced");
    located.push({ start, end, next: edit.new });
  }
  located.sort((a, b) => a.start - b.start);
  for (let index = 1; index < located.length; index += 1) {
    if (located[index]!.start < located[index - 1]!.end) return refused("overlapping");
  }
  if (located.reduce((sum, edit) => sum + edit.next.length, 0) > selection.maxNewChars) {
    return refused("oversized");
  }
  let html = pageHtml;
  for (const edit of [...located].reverse()) {
    html = html.slice(0, edit.start) + edit.next + html.slice(edit.end);
  }
  return { ok: true, value: html };
}

function flat(value: string, max: number): string {
  const text = neutralizeControlMarkers(value.replace(/[\s`]+/g, " ").trim());
  if (latinEquivalentLength(text) <= max) return text;
  return `${text.slice(0, latinEquivalentCutIndex(text, max)).trimEnd()}…`;
}

/** The run label the page's history shows: the user's sentence. */
export function quickEditLabel(sentence: string): string {
  return flat(sentence, SENTENCE_CHARS);
}

/**
 * The one history entry that tells the conversation a quick edit happened, so
 * a later turn does not undo it unknowingly. A derived-context notice
 * (`[DESIGN QUICK EDIT]`, rendered as wrapped context wherever it sits), not
 * steering: it states what is in the page file now.
 */
export function quickEditNotice(input: {
  pageRef: string;
  view: DesignViewState | null;
  sentence: string;
  selectors: readonly string[];
  edits: readonly QuickEdit[];
}): string {
  const view = formatDesignViewState(input.view);
  const listed = input.edits.slice(0, NOTICE_MAX_EDITS);
  const more = input.edits.length - listed.length;
  const targets = input.selectors
    .map((selector) => `\`${flat(selector, NOTICE_SNIPPET_CHARS)}\``)
    .join(", ");
  const count = `${input.edits.length} exact replacement${input.edits.length === 1 ? "" : "s"}`;
  return [
    `[DESIGN QUICK EDIT] \`${input.pageRef}\`${view ? ` — ${view}` : ""}`,
    `The user asked for “${flat(input.sentence, SENTENCE_CHARS)}” on ${targets}. ` +
      `It is saved in the page file as ${count}; the user can undo it from the page's history:`,
    ...listed.map(
      (edit) =>
        `- \`${flat(edit.old, NOTICE_SNIPPET_CHARS)}\` → \`${flat(edit.new, NOTICE_SNIPPET_CHARS)}\``
    ),
    ...(more > 0 ? [`- … and ${more} more`] : []),
    "Read the page file around these elements before changing them again."
  ].join("\n");
}
