/**
 * `requestDesignAction` kind `quickEdit` — the fast lane of the refine loop: a
 * small change to a selection ("bolder", "more air") answered by ONE warm side
 * call on the live conversation (`agent/side-call/warm-side-call.ts`: same prefix, brief
 * last) and written through the Design tab's one user-write path, so the page's
 * undo reverts it. The conversation learns of it by one append-only history
 * notice. The lane fails open: whatever stops it — a running turn, no warm
 * prefix, an answer that does not check out against the page file, a page that
 * changed meanwhile — the caller sends the same request as an ordinary turn.
 */

import { readFile } from "node:fs/promises";

import {
  applyQuickEdits,
  buildQuickEditBrief,
  parseQuickEditReply,
  quickEditsFromToolCall,
  quickEditLabel,
  quickEditNotice,
  quickEditReplyTokens,
  resolveQuickEditSelection
} from "../../design/design-quick-edit.js";
import { momentVariant, timedDesignMoment } from "../../design/design-moments.js";
import { parseDesignViewState, type DesignViewState } from "../../design/design-view-state.js";
import type { PickedElement } from "../../tools/browser-pane/browser-pane-picked-element.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { parsePickedSelection } from "./design-element-reference.js";
import {
  designMomentSink,
  isHtmlRef,
  resolveReviewPage,
  writeDesignPage
} from "./design-page-access.js";

export const DESIGN_QUICK_EDIT_KIND = "quickEdit";

/** A quick edit request as the wire carries it, validated. */
export interface QuickEditRequest {
  ref: string;
  sentence: string;
  picked: PickedElement[];
  view: DesignViewState | null;
}

/** The request, or null when it lacks a page, a selection or a sentence. */
export function parseQuickEditRequest(args: Record<string, unknown>): QuickEditRequest | null {
  const sentence = typeof args.message === "string" ? args.message.trim() : "";
  const selection = parsePickedSelection(args);
  if (!isHtmlRef(args.ref) || !sentence || !selection) return null;
  return {
    ref: args.ref,
    sentence,
    picked: selection.picked,
    view: parseDesignViewState(args.view)
  };
}

export type QuickEditOutcome =
  | { applied: true; edits: number; modifiedAtMs?: number; runId?: string }
  | { applied: false; reason: string };

const fellBack = (reason: string): QuickEditOutcome => ({ applied: false, reason });

/**
 * Run the lane once. Never throws: an error is a reason to fall back. Timed as
 * the `quick_edit` moment: applied, or the reason it handed over to a turn.
 */
export async function tryQuickEdit(
  deps: IpcServerDeps,
  request: QuickEditRequest,
  signal: AbortSignal | undefined
): Promise<QuickEditOutcome> {
  return timedDesignMoment(
    designMomentSink(deps),
    "quick_edit",
    async () => {
      try {
        return await runQuickEdit(deps, request, signal);
      } catch (error) {
        noteSuppressedError("design-quick-edit.run", error, "best-effort");
        return fellBack("error");
      }
    },
    (lane) =>
      lane.applied
        ? { outcome: "ok" }
        : { outcome: "fallback", variant: momentVariant(lane.reason) }
  );
}

async function runQuickEdit(
  deps: IpcServerDeps,
  request: QuickEditRequest,
  signal: AbortSignal | undefined
): Promise<QuickEditOutcome> {
  // An earlier version on screen is not the page file a replacement would land in.
  if (request.view?.version) return fellBack("older_version");
  const state = deps.store.getState();
  const page = resolveReviewPageOrNull(deps, state.sessionId, request.ref);
  if (!page) return fellBack("page_not_found");
  const html = await readFile(page.abs, "utf8");
  const selection = resolveQuickEditSelection(html, request.picked, state.maxContextTokens);
  if (!selection.ok) return fellBack(selection.reason);

  const lane = deps.agentController.warmSideCallLane();
  const answer = await lane.run(
    {
      brief: buildQuickEditBrief({
        sentence: request.sentence,
        pageRef: page.ref,
        view: request.view,
        selection: selection.value
      }),
      replyTokens: quickEditReplyTokens(selection.value)
    },
    signal
  );
  if (!answer.ok && !(answer.reason === "tool_call" && answer.detail)) {
    return fellBack(answer.reason);
  }
  const edits = answer.ok
    ? parseQuickEditReply(answer.text)
    : quickEditsFromToolCall(answer.detail ?? "", page.ref);
  if (!edits.ok) return fellBack(answer.ok ? edits.reason : "tool_call");
  const edited = applyQuickEdits(html, selection.value, edits.value);
  if (!edited.ok) return fellBack(edited.reason);

  const written = await runSerialized(page.abs, async () => {
    // The user may have cancelled (the request's caller gave up), a turn may have started, or the page changed, while the side call ran.
    if (signal?.aborted) return fellBack("aborted");
    if (deps.store.getState().generating) return fellBack("turn_running");
    if ((await readFile(page.abs, "utf8")) !== html) return fellBack("stale");
    const result = await writeDesignPage(
      deps,
      state.sessionId,
      page,
      edited.value,
      { label: quickEditLabel(request.sentence), change: "quick" },
      html
    );
    if (result.conflict) return fellBack("stale");
    if (!result.success) return fellBack("save_failed");
    // The run that recorded this write is the newest version of the page (own run, nothing joins it).
    const runId = deps.checkpointManager?.fileVersions?.(page.abs)[0]?.runId;
    return {
      applied: true as const,
      edits: edits.value.length,
      ...(runId ? { runId } : {}),
      ...(result.modifiedAtMs !== undefined ? { modifiedAtMs: result.modifiedAtMs } : {})
    };
  });
  if (!written.applied) return written;
  deps.notifyWorkspaceFilesChanged?.([page.abs]);
  lane.noteHistoryFact(
    quickEditNotice({
      pageRef: page.ref,
      view: request.view,
      sentence: request.sentence,
      selectors: selection.value.elements.map((element) => element.selector),
      edits: edits.value
    })
  );
  return written;
}

function resolveReviewPageOrNull(
  deps: IpcServerDeps,
  sessionId: string,
  ref: string
): ReturnType<typeof resolveReviewPage> | null {
  try {
    return resolveReviewPage(deps, sessionId, ref);
  } catch (error) {
    noteSuppressedError("design-quick-edit.resolve-page", error, "probe");
    return null;
  }
}
