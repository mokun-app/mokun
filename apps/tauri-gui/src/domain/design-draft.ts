/**
 * The page Mokun is writing right now. A streaming file-write step carries
 * `designDraft { ref, revision, startedAt, visible, chars }` (runtime
 * `agent/design-page-draft.ts`, live-only); the design view serves that state
 * at `?view=design&draft=1`, and the preview frame loads it again whenever
 * `revision` moves — at most every {@link DESIGN_DRAFT_MIN_INTERVAL_MS}, since
 * each load repairs and renders a whole page. A draft that renders nothing yet
 * (`visible` false: a head, an unfinished script) is not read, so the frame
 * never loads a blank page for it.
 *
 * A sub-agent writes pages too (directions run as parallel sub-agents): its
 * run record (`subAgentRun`, on the run's start notice) carries the same
 * `designDraft` on the steps that stream a write. Several drafts can run at
 * once; the viewer shows the one that is the page on screen, else the first.
 */

import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "@mokun/runtime/design-preview-agent";

import { isRecord } from "./is-record.js";

export interface DesignDraftView {
  /** The chat file being written, relative to its chat folder. */
  ref: string;
  /** Changes whenever the served draft changes. */
  revision: number;
  startedAt: number;
  /** The served draft renders something; a runtime without the field only publishes visible drafts. */
  visible: boolean;
  /** Characters of source streamed so far; 0 when the runtime does not say. */
  chars: number;
}

/** The one hidden subtree a code session's design pages live in (the runtime's `PREVIEWABLE_HIDDEN_SUBTREES`). */
const MOCKUPS_PREFIX = ".mokun/mockups/";

const isPageRef = (ref: string): boolean => {
  if (!/\.html?$/i.test(ref)) return false;
  const visible = ref.startsWith(MOCKUPS_PREFIX) ? ref.slice(MOCKUPS_PREFIX.length) : ref;
  return !visible.split("/").some((part) => part === "" || part.startsWith("."));
};

/**
 * Whether a workspace-relative path is a page of the code surface's mockups
 * (`.mokun/mockups/<name>/<page>.html`, no dot segment of its own): the one
 * hidden subtree the preview shows, and the only place a code session drafts.
 */
export function isCodeMockupPage(relativePath: string): boolean {
  return relativePath.startsWith(MOCKUPS_PREFIX) && isPageRef(relativePath);
}

function readDraft(value: unknown): DesignDraftView | null {
  if (!isRecord(value)) return null;
  const { ref, revision, startedAt, visible, chars } = value;
  if (typeof ref !== "string" || !isPageRef(ref)) return null;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) return null;
  return {
    ref,
    revision,
    startedAt: typeof startedAt === "number" ? startedAt : 0,
    visible: visible !== false,
    chars: typeof chars === "number" && Number.isFinite(chars) && chars > 0 ? chars : 0
  };
}

/** The visible drafts of the running steps, newest step first. */
function runningDrafts(steps: ReadonlyArray<unknown>): DesignDraftView[] {
  const drafts: DesignDraftView[] = [];
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index];
    if (!isRecord(step) || step.phase !== "running") continue;
    const draft = readDraft(step.designDraft);
    if (draft?.visible) drafts.push(draft);
  }
  return drafts;
}

/**
 * The visible draft of the newest running step that carries one; null when no
 * write is streaming a page that renders yet (the step settled, or the turn ended).
 */
export function readDesignDraft(
  liveTurn: { steps: ReadonlyArray<unknown> } | null | undefined
): DesignDraftView | null {
  return runningDrafts(liveTurn?.steps ?? [])[0] ?? null;
}

/**
 * The visible drafts of the sub-agents' running writes in this turn: the run
 * records after the last user message, newest run first. A run that settled
 * has no draft any more (the runtime drops the step with the call).
 */
export function readSubAgentDrafts(messages: ReadonlyArray<unknown>): DesignDraftView[] {
  const drafts: DesignDraftView[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isRecord(message)) continue;
    if (message.role === "user") break;
    const run = message.subAgentRun;
    if (isRecord(run) && run.status === "running" && Array.isArray(run.steps)) {
      drafts.push(...runningDrafts(run.steps));
    }
  }
  return drafts;
}

/**
 * Every page being written now: the parent's newest write first, then the
 * sub-agents' — one entry per page, the first to report it.
 */
export function readDesignDrafts(
  liveTurn: { steps: ReadonlyArray<unknown> } | null | undefined,
  messages: ReadonlyArray<unknown> = []
): DesignDraftView[] {
  const byRef = new Map<string, DesignDraftView>();
  for (const draft of [...runningDrafts(liveTurn?.steps ?? []), ...readSubAgentDrafts(messages)]) {
    if (!byRef.has(draft.ref)) byRef.set(draft.ref, draft);
  }
  return [...byRef.values()];
}

/**
 * The draft a viewer follows: the one that is the page on screen (`shownRef`), else the first. Several
 * pages can be written at once, and the viewer never jumps between them while the shown one is among them.
 * `held`: the shown page stays, so no other page's draft takes its place.
 */
export function chooseDraft<T extends { ref: string }>(
  drafts: readonly T[],
  shownRef: string | null,
  held = false
): T | null {
  return (
    (shownRef !== null ? drafts.find((draft) => draftIsPage(draft.ref, shownRef)) : undefined) ??
    (held ? null : (drafts[0] ?? null))
  );
}

/**
 * Whether the draft is the page the host shows. A chat page is named the same
 * way by both (`artifacts/…`). A code session names its draft by the path
 * inside the tool workspace (`.mokun/mockups/…`) while the shown page is
 * `@fs/<absolute path>`; the client does not know a bound worktree's root, so
 * the draft belongs to the page when the absolute path ends with it.
 */
export function draftIsPage(draftRef: string, pageRef: string): boolean {
  if (draftRef === pageRef) return true;
  if (!pageRef.startsWith("@fs/") || !draftRef.startsWith(MOCKUPS_PREFIX)) return false;
  return pageRef.endsWith(`/${draftRef}`);
}

/** Milliseconds to wait before the next draft load; 0: load now. */
export function draftReloadDelay(lastLoadAt: number | null, now: number): number {
  return lastLoadAt === null ? 0 : Math.max(0, lastLoadAt + DESIGN_DRAFT_MIN_INTERVAL_MS - now);
}
