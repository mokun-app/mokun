/**
 * The quick edit of a selection (`requestDesignAction` kind `quickEdit`):
 * a small change answered by one warm call on the live conversation and
 * written as one undoable change of the page. The runtime decides everything;
 * when the fast lane does not apply, it has already sent the same request as
 * an ordinary turn (`fellBack`) and the client must not send it again.
 */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import type { DesignViewState } from "../domain/design-view-state.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";

export type QuickEditOutcome =
  /** Written into the page; the page loads again from the change feed. `runId` is the run that wrote it (absent from an older runtime). */
  | { kind: "applied"; edits: number; runId?: string }
  /** The runtime sent it as an ordinary turn. */
  | { kind: "sent" }
  /** The user cancelled the request; nothing was written and no turn follows. */
  | { kind: "cancelled" }
  | { kind: "failed"; reason: string };

export interface QuickEditRequest {
  page: { sessionId: string; ref: string };
  /** The picks, as `admitDesignElementReference` takes them (primary first). */
  elements: unknown[];
  /** The user's sentence. */
  message: string;
  view: DesignViewState | undefined;
  surface: "design" | "canvas";
  /** One id per user action: a retry after a lost answer is sent once. */
  clientMessageId: string;
  /** Aborts the request in flight (Cancel): the runtime stops its side call, writes nothing and sends no turn. */
  signal?: AbortSignal | undefined;
}

/** The outcome an answer amounts to. */
export function readQuickEditOutcome(
  answer: { kind: "ok"; result: unknown } | { kind: string; message?: string }
): QuickEditOutcome {
  if (answer.kind !== "ok") {
    return {
      kind: "failed",
      reason:
        "message" in answer && answer.message ? answer.message : uiText("app.errors.requestFailed")
    };
  }
  const result = "result" in answer ? answer.result : null;
  if (!isRecord(result) || result.success !== true) {
    return {
      kind: "failed",
      reason:
        isRecord(result) && typeof result.error === "string" && result.error
          ? result.error
          : uiText("app.errors.requestFailed")
    };
  }
  return result.fellBack === false
    ? {
        kind: "applied",
        edits: typeof result.edits === "number" ? result.edits : 0,
        ...(typeof result.runId === "string" && result.runId ? { runId: result.runId } : {})
      }
    : { kind: "sent" };
}

export async function requestQuickEdit(
  chatStore: ChatStore,
  request: QuickEditRequest
): Promise<QuickEditOutcome> {
  try {
    const answer = await chatStore.executeRaw(
      "requestDesignAction",
      {
        kind: "quickEdit",
        ref: request.page.ref,
        elements: request.elements,
        message: request.message,
        surface: request.surface,
        clientMessageId: request.clientMessageId,
        ...(request.view ? { view: request.view } : {})
      },
      { sessionId: request.page.sessionId, ...(request.signal ? { signal: request.signal } : {}) }
    );
    return request.signal?.aborted ? { kind: "cancelled" } : readQuickEditOutcome(answer);
  } catch (cause) {
    return request.signal?.aborted
      ? { kind: "cancelled" }
      : { kind: "failed", reason: unknownErrorMessage(cause) };
  }
}

/**
 * One id per user action: the same sentence on the same selection of the same
 * page keeps its id until it lands, so a retry after a failure names the first
 * request.
 */
export function quickEditIds(): {
  idFor: (request: Pick<QuickEditRequest, "page" | "elements" | "message">) => string;
  landed: (request: Pick<QuickEditRequest, "page" | "elements" | "message">) => void;
} {
  const ids = new Map<string, string>();
  const signature = (request: Pick<QuickEditRequest, "page" | "elements" | "message">): string =>
    JSON.stringify([request.page, request.message, request.elements]);
  return {
    idFor: (request) => {
      const key = signature(request);
      const known = ids.get(key) ?? crypto.randomUUID();
      ids.set(key, known);
      return known;
    },
    landed: (request) => void ids.delete(signature(request))
  };
}
