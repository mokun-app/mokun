/**
 * The runtime request behind Edit and Fine-tune (`use-design-edit.ts`), and
 * the pure parts of a flush: which writes the unflushed drafts amount to, and what the
 * editor shows once some of them are written. Pure of React state.
 */

import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import type { ChatStore } from "../application/chat-store.js";
import {
  readDesignTokens,
  type DesignEditTargetView,
  type DesignTokenView
} from "../domain/design-edit.js";
import { isRecord } from "../domain/is-record.js";
import { textRunEdits, type TextRunEdit } from "../domain/design-text-runs.js";
import {
  readDesignTweaks,
  readPreviewAttributes,
  tweakedVariables,
  type DesignTweakValue,
  type DesignTweakView
} from "../domain/design-tweaks.js";
import { uiText } from "../i18n/ui-text.js";
import type { ImageWrite } from "./design-image-edit.js";
import type { DesignMomentClock, DesignMomentTicket } from "./design-moment-clock.js";

export type DesignEditRequest =
  | {
      kind: "style";
      selector: string;
      props: Record<string, string>;
      /** Every element of the picked one's kind (`design-edit-alike.ts`). */
      alike?: true;
      previous?: Record<string, string>;
    }
  | { kind: "text"; from: string; to: string; selector?: string }
  | { kind: "text"; selector: string; runs: TextRunEdit[] }
  | { kind: "tokens"; vars: Record<string, string> }
  | { kind: "tweak"; id: string; value: DesignTweakValue };

/** What `editDesignPage` takes: Edit and Tweaks' requests, the page agent's gestures as they are, and an image's own writes. */
export type DesignWrite = DesignEditRequest | DirectEdit | SlideEdit | ImageWrite;

/**
 * The runtime's answer to one edit: a failure, or (a preview) the stylesheet
 * to show and the `<html>` attributes a tweak sets (name → value, null removes).
 */
export type DesignEditAnswer =
  | {
      error: string;
      /** The runtime refused it (the same change would be refused again). */
      refused?: boolean;
      /** A `stale` refusal: the page's write time now. */
      staleAt?: number;
    }
  | {
      css: string | null;
      attributes?: Record<string, string | null>;
      modifiedAtMs?: number;
    };

/**
 * One `editDesignPage` request. A write names the page state it is made
 * against (`expected`, the page's `modifiedAt` as last seen); a page that
 * changed meanwhile comes back `stale` and nothing is written.
 */
export async function requestDesignEdit(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string },
  change: DesignWrite,
  preview: boolean,
  expected: number | undefined
): Promise<DesignEditAnswer> {
  const outcome = await chatStore.executeRaw(
    "editDesignPage",
    {
      ref: page.ref,
      edit: change,
      preview,
      ...(!preview && expected !== undefined ? { expectedModifiedAtMs: expected } : {})
    },
    { sessionId: page.sessionId }
  );
  if (outcome.kind !== "ok") return { error: outcome.message };
  const result = outcome.result;
  if (isRecord(result) && result.success === false) {
    if (result.code === "stale") {
      return {
        error: uiText("design.edit.stale"),
        refused: true,
        ...(typeof result.modifiedAtMs === "number" ? { staleAt: result.modifiedAtMs } : {})
      };
    }
    return {
      refused: true,
      error:
        typeof result.error === "string" && result.error
          ? result.error
          : uiText("app.design.changeNotSaved")
    };
  }
  const modifiedAtMs =
    isRecord(result) && typeof result.modifiedAtMs === "number" ? result.modifiedAtMs : undefined;
  const attributes = isRecord(result) ? readPreviewAttributes(result.attributes) : undefined;
  return {
    css: isRecord(result) && typeof result.css === "string" ? result.css : null,
    ...(attributes ? { attributes } : {}),
    ...(modifiedAtMs !== undefined ? { modifiedAtMs } : {})
  };
}

/**
 * The change finds its target on a page that changed meanwhile: text names what it replaces, tokens and
 * controls go by name, a style by an id (a positional selector may now name another element).
 */
export function holdsOnAnotherPage(change: DesignWrite): boolean {
  if (change.kind === "text" || change.kind === "tokens" || change.kind === "tweak") return true;
  if (change.kind !== "style") return false;
  return change.selector.startsWith("#") && !change.selector.includes(":nth");
}

/**
 * The loaded page shows this write by itself once saved: typed text is in its document, rules are in
 * the sheet the answer carries. `seen`: the page made the gesture (a reorder from elsewhere is not in it).
 */
export function drawnByPage(change: DesignWrite, css: string | null, seen: boolean): boolean {
  switch (change.kind) {
    case "text":
      return true;
    case "style":
    case "tokens":
    case "spacing":
    case "resize":
    case "align":
      return css !== null;
    case "reorder":
      return seen;
    default:
      return false;
  }
}

/**
 * The page state a write is made against. An editing session keeps its own
 * (moved only by its answers, so a run that rewrites the page meanwhile is
 * refused as stale); without one, the newest state this client knows of.
 */
export function writeBaseline(
  inSession: boolean,
  known: number | undefined,
  listed: number | undefined
): number | undefined {
  if (inSession) return known;
  const newest = Math.max(known ?? 0, listed ?? 0);
  return newest > 0 ? newest : undefined;
}

/** What is already in the page of the drafts: a draft equal to it is not written again. */
export interface WrittenDrafts {
  style: Readonly<Record<string, string>>;
  tokens: Readonly<Record<string, string>>;
  tweaks: Readonly<Record<string, DesignTweakValue>>;
  /** The element's text / runs as the last write left them; null: not written. */
  text: string | null;
  runs: readonly string[] | null;
}

export const NOTHING_WRITTEN: WrittenDrafts = {
  style: {},
  tokens: {},
  tweaks: {},
  text: null,
  runs: null
};

function differing<T>(
  draft: Readonly<Record<string, T>>,
  written: Readonly<Record<string, T>>
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(draft).filter(([name, value]) => written[name] !== value)
  );
}

/** The text write of an element: its runs, or its one string, against what the page shows now. */
function textChange(
  target: DesignEditTargetView,
  drafts: { text: string; runs: readonly string[] | null },
  written: WrittenDrafts
): DesignEditRequest[] {
  const selector = target.anchor.selector;
  if (target.runs !== undefined) {
    const runs = textRunEdits(written.runs ?? target.runs, drafts.runs ?? target.runs);
    return runs ? [{ kind: "text", selector, runs }] : [];
  }
  const from = written.text ?? target.text;
  return from !== undefined && drafts.text !== from
    ? [{ kind: "text", from, to: drafts.text, selector }]
    : [];
}

/**
 * The writes the unflushed drafts amount to (a draft equal to what a flush already wrote is no change):
 * an element's style, its text, then the token values it changed; or Fine-tune's token values, then the tweaks.
 */
export function pendingChanges(drafts: {
  editing: DesignEditTargetView | null;
  tweaking: boolean;
  style: Record<string, string>;
  text: string;
  runs: readonly string[] | null;
  tokens: Record<string, string>;
  /** The tweak values that differ from the page's own (`tweakChanges`). */
  tweaks: ReadonlyArray<{ id: string; value: DesignTweakValue }>;
  written: WrittenDrafts;
}): DesignEditRequest[] {
  const { editing: target, written } = drafts;
  const tokens = differing(drafts.tokens, written.tokens);
  const tokenWrite =
    Object.keys(tokens).length > 0 ? [{ kind: "tokens" as const, vars: tokens }] : [];
  if (target) {
    const style = differing(drafts.style, written.style);
    return [
      ...(Object.keys(style).length > 0
        ? [{ kind: "style" as const, selector: target.anchor.selector, props: style }]
        : []),
      ...textChange(target, drafts, written),
      ...tokenWrite
    ];
  }
  if (!drafts.tweaking) return [];
  return [
    ...tokenWrite,
    ...drafts.tweaks
      .filter((change) => written.tweaks[change.id] !== change.value)
      .map((change) => ({ kind: "tweak" as const, ...change }))
  ];
}

/** What a flush has written once `changes` landed on top of `written`. */
export function writtenAfter(
  written: WrittenDrafts,
  changes: readonly DesignEditRequest[]
): WrittenDrafts {
  let next = written;
  for (const change of changes) {
    if (change.kind === "style") next = { ...next, style: { ...next.style, ...change.props } };
    else if (change.kind === "tokens")
      next = { ...next, tokens: { ...next.tokens, ...change.vars } };
    else if (change.kind === "tweak") {
      next = { ...next, tweaks: { ...next.tweaks, [change.id]: change.value } };
    } else if ("runs" in change) next = { ...next, runs: change.runs.map((run) => run.to) };
    else next = { ...next, text: change.to };
  }
  return next;
}

/** The element as the editor shows it once `written` is in the page. */
export function targetAfterWrites(
  target: DesignEditTargetView,
  written: WrittenDrafts
): DesignEditTargetView {
  return {
    ...target,
    style: { ...target.style, ...written.style },
    ...(written.text !== null ? { text: written.text } : {}),
    ...(written.runs !== null ? { runs: [...written.runs] } : {})
  };
}

/** The tweaks written, as `tweaksAfterWrites` takes them. */
export function writtenTweaks(
  written: WrittenDrafts
): Array<{ id: string; value: DesignTweakValue }> {
  return Object.entries(written.tweaks).map(([id, value]) => ({ id, value }));
}

/** What Fine-tune shows of a page: its declared tweaks, then the raw tokens no tweak drives. */
export function pageControlsOf(result: unknown): {
  tweaks: DesignTweakView[];
  tokens: DesignTokenView[];
} {
  const tweaks = readDesignTweaks(result);
  const driven = tweakedVariables(tweaks);
  return { tweaks, tokens: readDesignTokens(result).filter((token) => !driven.has(token.name)) };
}

/** Starts the `edit_painted` moment of a save (named by the kinds it writes); undefined: nothing is written or timed. */
export function beginSavePaint(
  moments: DesignMomentClock | undefined,
  page: { sessionId: string; ref: string } | null,
  changes: readonly DesignEditRequest[]
): DesignMomentTicket | undefined {
  if (!page || changes.length === 0) return undefined;
  const kinds = [...new Set(changes.map((change) => change.kind))].join("_");
  return (
    moments?.begin("edit_painted", {
      sessionId: page.sessionId,
      scope: `${page.sessionId}/${page.ref}`,
      variant: kinds
    }) ?? undefined
  );
}

/**
 * Write the drafts one after the other. The first refusal stops it: `written`
 * is what already landed (it leaves the draft), `error` the refusal; null when
 * the editor was closed or the page left meanwhile and nothing applies any more.
 * `timing` ends as failed on a refusal and is dropped when nothing applies.
 */
export async function writeDraftChanges(
  write: (change: DesignEditRequest) => Promise<DesignEditAnswer>,
  changes: readonly DesignEditRequest[],
  stillCurrent: () => boolean,
  timing?: DesignMomentTicket
): Promise<{ written: DesignEditRequest[]; error: string | null; refused?: boolean } | null> {
  const written: DesignEditRequest[] = [];
  for (const change of changes) {
    const answer = await write(change);
    if (!stillCurrent()) {
      timing?.drop();
      return null;
    }
    if ("error" in answer) {
      timing?.failed();
      return { written, error: answer.error, ...(answer.refused ? { refused: true } : {}) };
    }
    written.push(change);
  }
  return { written, error: null };
}

/** The tokens as the page has them once the drafted values are written. */
export function tokensAfterWrite(
  tokens: readonly DesignTokenView[],
  drafts: Readonly<Record<string, string>>
): DesignTokenView[] {
  return tokens.map((token) => ({ ...token, value: drafts[token.name] ?? token.value }));
}
