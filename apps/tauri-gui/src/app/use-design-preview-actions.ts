/**
 * The Design preview bar's actions —
 * improve / blend request, export, a design system into the library —
 * with the one error / notice line and the export-in-progress state the bar
 * shows (Swift `DesignTabStore.previewError` / `previewNotice` /
 * `exportingFormat`). A failure is shown, never swallowed, and belongs to the
 * project, page and version it happened on: it shows nowhere else
 * (`design-action-target.ts`). A request carries one `clientMessageId` per
 * user action, reused when the same action is retried after a failure, so the
 * runtime sends it once.
 */

import { useCallback, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignPageDrift } from "../domain/design-drift.js";
import { isRecord } from "../domain/is-record.js";
import { localeParam } from "../domain/ui-locale.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type {
  DesignExportArtifact,
  DesignExportFormat,
  DesignExportRun
} from "../domain/design-export.js";
import type { DesignDevice } from "../domain/design-zoom.js";
import { uiText } from "../i18n/ui-text.js";
import { designTargetKey, useActionLines, type ActionLines } from "./design-action-target.js";
import { useDesignExport, type DesignExportTarget } from "./use-design-export.js";
import type { DesignViewReader } from "./use-design-view.js";

export interface DesignPreviewActionsInput {
  chatStore: ChatStore;
  /** Open design project; a change clears the error line. */
  projectId: string | null;
  connectionId: string | null;
  /** Shows the chat that owns a page before a request goes to it. */
  focusChat: (sessionId: string) => Promise<void>;
  /** Native export; resolves to where the file was saved, null when cancelled. */
  exportArtifact: DesignExportArtifact;
  /** The shown page (`<chat>/<ref>`): messages belong to it. */
  pageKey?: string | null;
  /** The earlier version on screen, if any: messages belong to it too. */
  version?: string | null;
  /** The preview's device view: a recording is filmed in it. */
  device?: DesignDevice;
  /** The design-system library changed (a system was added): reload the pack. */
  onLibraryChanged?: () => Promise<void>;
  /** What the viewer shows; sent with every request. */
  readView?: DesignViewReader | undefined;
}

/** A previewed page and the chat whose folder holds it. */
export type DesignPageTarget = DesignExportTarget;

export interface DesignPreviewActions {
  error: string | null;
  dismissError: () => void;
  /** A short confirmation (an export saved, a system added to the library). */
  notice: string | null;
  dismissNotice: () => void;
  /** The export on its way (a recording shows its progress line from it). */
  exporting: DesignExportRun | null;
  /**
   * A design action the runtime words and sends into the page's chat
   * (`requestDesignAction`): improve, a blend with `other`, a restyle of the
   * page and its design's other pages against `extra.changed`, or a second
   * version that differs in `extra.differ`.
   */
  request: (
    kind: DesignActionKind,
    page: DesignPageTarget,
    other?: DesignPageTarget,
    extra?: DesignRequestExtra
  ) => void;
  /** `duration` (s) only for a recording; absent lets the runtime pick the page's length. */
  exportPage: (page: DesignPageTarget, format: DesignExportFormat, duration?: number) => void;
  /** Stop the export in flight (a recording can take minutes). */
  cancelExport: () => void;
  /** A design-system project's page folder into the library (`addDesignSystemToLibrary`). */
  addToLibrary: (page: DesignPageTarget) => void;
  /** The page is on its way into the library: asking again waits. */
  addingToLibrary: boolean;
}

/** A preview request the runtime words and sends (`requestDesignAction`). */
export type DesignActionKind = "improve" | "blend" | "restyle" | "variant";

/** What a second version differs in. */
export type DesignVariantAxis = "layout" | "colors" | "type" | "free";

/** What a request carries beyond its pages: a `restyle` names what changed in the design system, a `variant` what differs. */
export interface DesignRequestExtra {
  changed?: DesignPageDrift;
  differ?: DesignVariantAxis;
  /** The person's own words. */
  message?: string;
}

/** The reason an IPC answer failed: transport/envelope message or `{ success: false, error }`. */
export function ipcFailure(
  outcome: { kind: "ok"; result: unknown } | { kind: string; message: string }
): string | null {
  if (outcome.kind !== "ok")
    return "message" in outcome ? outcome.message : uiText("app.errors.requestFailed");
  const result = "result" in outcome ? outcome.result : null;
  if (isRecord(result) && result.success === false) {
    return typeof result.error === "string" && result.error
      ? result.error
      : uiText("app.errors.requestFailed");
  }
  return null;
}

/**
 * A design action the runtime words and sends into the page's chat
 * (`requestDesignAction`), with the one id per user action that makes a retry
 * of a failed one send once. Its failure shows on `lines.error` of the page
 * it was started on; the Design preview bar and the chat Canvas share it.
 */
export function useDesignPageRequest(input: {
  chatStore: ChatStore;
  /** Shows the chat that owns a page before a request goes to it. */
  focusChat: (sessionId: string) => Promise<void>;
  lines: ActionLines;
  /** What the viewer shows, sent with the request. */
  readView?: DesignViewReader | undefined;
}): { request: DesignPreviewActions["request"] } {
  const { chatStore, focusChat, lines, readView } = input;
  const beginAction = lines.begin;
  const setError = lines.error.set;
  const setNotice = lines.notice.set;
  // One id per user action: a repeat of a failed action names the same request.
  const requestIds = useRef(new Map<string, string>());

  const send = useCallback(
    (
      kind: DesignActionKind,
      page: DesignPageTarget,
      other?: DesignPageTarget,
      extra?: DesignRequestExtra
    ): void => {
      const guard = beginAction();
      setError(null, guard);
      setNotice(null, guard);
      const signature = JSON.stringify([kind, page, other ?? null, extra ?? null]);
      const clientMessageId = requestIds.current.get(signature) ?? crypto.randomUUID();
      requestIds.current.set(signature, clientMessageId);
      void (async () => {
        await focusChat(page.sessionId);
        // The user moved on while the chat was brought forward: nothing is sent for a page not shown.
        if (!guard.current()) return;
        const view = readView?.();
        const outcome = await chatStore.executeRaw(
          "requestDesignAction",
          {
            kind,
            ref: page.ref,
            ...(view ? { view } : {}),
            ...extra,
            ...(other ? { otherRef: other.ref } : {}),
            // The chat that wrote the other page, when it is not this one.
            ...(other && other.sessionId !== page.sessionId
              ? { otherSessionId: other.sessionId }
              : {}),
            clientMessageId,
            // The runtime words the visible request in the user's language.
            ...localeParam()
          },
          { sessionId: page.sessionId }
        );
        const failure = ipcFailure(outcome);
        // A duplicate answer means the first send landed: the action is done either way.
        if (!failure) requestIds.current.delete(signature);
        setError(failure, guard);
      })().catch((cause: unknown) => setError(unknownErrorMessage(cause), guard));
    },
    [chatStore, focusChat, readView, beginAction, setError, setNotice]
  );
  const request = useCallback<DesignPreviewActions["request"]>(
    (kind, page, other, extra) => send(kind, page, other, extra),
    [send]
  );

  return { request };
}

export function useDesignPreviewActions(input: DesignPreviewActionsInput): DesignPreviewActions {
  const { chatStore, projectId, connectionId, focusChat, exportArtifact, onLibraryChanged } = input;
  const key = designTargetKey({
    projectId,
    ref: input.pageKey ?? null,
    version: input.version ?? null
  });
  const lines = useActionLines(key);
  const beginAction = lines.begin;
  const setError = lines.error.set;
  const setNotice = lines.notice.set;
  const { exporting, exportPage, cancelExport } = useDesignExport({
    connectionId,
    exportArtifact,
    device: input.device,
    lines
  });
  const [addingToLibrary, setAddingToLibrary] = useState(false);
  const addingRef = useRef(false);
  const { request } = useDesignPageRequest({
    chatStore,
    focusChat,
    lines,
    readView: input.readView
  });

  const addToLibrary = useCallback(
    (page: DesignPageTarget): void => {
      if (addingRef.current) return;
      addingRef.current = true;
      setAddingToLibrary(true);
      const guard = beginAction();
      setError(null, guard);
      setNotice(null, guard);
      void (async () => {
        const outcome = await chatStore.executeRaw(
          "addDesignSystemToLibrary",
          { ref: page.ref },
          { sessionId: page.sessionId }
        );
        const failure = ipcFailure(outcome);
        if (failure) {
          setError(failure, guard);
          return;
        }
        await onLibraryChanged?.();
        const result = outcome.kind === "ok" ? outcome.result : null;
        const title = isRecord(result) && typeof result.title === "string" ? result.title : "";
        setNotice(uiText("app.design.addedToSystems", { title }), guard);
      })()
        .catch((cause: unknown) => setError(unknownErrorMessage(cause), guard))
        .finally(() => {
          addingRef.current = false;
          setAddingToLibrary(false);
        });
    },
    [chatStore, onLibraryChanged, beginAction, setError, setNotice]
  );

  return {
    error: lines.error.text,
    dismissError: () => setError(null),
    notice: lines.notice.text,
    dismissNotice: () => setNotice(null),
    exporting,
    request,
    exportPage,
    cancelExport,
    addToLibrary,
    addingToLibrary
  };
}
