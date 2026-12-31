/**
 * Workbench actions beside the chat: git strip buttons, side-task chips,
 * e-mail draft cards, place-card lookups and the browser pane (`browser-pane-ipc.ts`). Every method is session-scoped (envelope `sessionId`):
 * the deps are the displayed conversation's.
 */

import { randomUUID } from "node:crypto";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  buildEmailDraftPresentation,
  normalizeEmailDraftFields
} from "../../agent/presentation/email-draft.js";
import { resolvePlaceCoordinates } from "../../agent/presentation/place-geocoder.js";
import type { MessagePresentation } from "../../contracts/presentation-types.js";
import { mokunConfigDir } from "../../utils/config-dir.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { parseCareOptions } from "../../agent/pull-request-care/pull-request-care.js";
import { gitStripActionRequest, parseGitStripAction } from "../git-strip-actions.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import {
  IPC_WORKBENCH_METHODS,
  type IpcActionResult,
  type IpcMethod,
  type IpcMethodMap
} from "../protocol.js";
import { handleBrowserPane } from "./browser-pane-ipc.js";
import { admitSendOnce } from "./generation-send.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";

export interface WorkbenchProcessorContext {
  deps: IpcServerDeps;
  broadcastState(): void;
  signal?: AbortSignal;
  /** The caller is a paired phone: its address bar is not this Mac's user's. */
  remote?: boolean;
}

function messageIdParam(params: unknown): string {
  const id = asRecordOrEmpty(params).messageId;
  return typeof id === "string" ? id : "";
}

/** Presentation cards the user acts on after the turn; their state is presentation only. */
type CardField = "sideTask" | "emailDraft";

function findCardMessage(
  deps: Pick<IpcServerDeps, "store">,
  messageId: string,
  field: CardField
): StoreMessage | undefined {
  return deps.store
    .getState()
    .messages.find((message) => message.id === messageId && message.presentation?.[field]);
}

function updateCard<F extends CardField>(
  deps: Pick<IpcServerDeps, "store">,
  messageId: string,
  field: F,
  next: (current: NonNullable<MessagePresentation[F]>) => NonNullable<MessagePresentation[F]>
): void {
  deps.store.setState((prev) => ({
    ...prev,
    messages: prev.messages.map((message) => {
      const current = message.presentation?.[field];
      if (message.id !== messageId || !current || !message.presentation) return message;
      return { ...message, presentation: { ...message.presentation, [field]: next(current) } };
    })
  }));
}

function updateSideTask(
  deps: Pick<IpcServerDeps, "store">,
  messageId: string,
  patch: { status: "started" | "dismissed"; sessionId?: string }
): void {
  updateCard(deps, messageId, "sideTask", (sideTask) => ({ ...sideTask, ...patch }));
}

/** The user's edit of an e-mail card; the new `mailtoUrl` comes from the one encoder. */
function applyEmailDraftEdit(
  deps: Pick<IpcServerDeps, "store">,
  messageId: string,
  draft: unknown
): IpcMethodMap["updateEmailDraft"]["result"] {
  if (!findCardMessage(deps, messageId, "emailDraft"))
    return { success: false, reason: "no such email draft" };
  const next = buildEmailDraftPresentation(
    normalizeEmailDraftFields(asRecordOrEmpty(draft)),
    Date.now()
  );
  updateCard(deps, messageId, "emailDraft", () => next);
  return { success: true, mailtoUrl: next.mailtoUrl };
}

/**
 * Coordinates for a place card. Reads the card, never writes it: the lookup
 * result is not part of the message.
 */
async function resolvePlacesForMessage(
  deps: Pick<IpcServerDeps, "configDir" | "getSettings" | "store">,
  messageId: string,
  signal: AbortSignal | undefined
): Promise<IpcMethodMap["resolvePlaces"]["result"]> {
  const places = deps.store.getState().messages.find((message) => message.id === messageId)
    ?.presentation?.places;
  if (!places) return { success: false, reason: "no such places card" };
  return resolvePlaceCoordinates({
    enabled: deps.getSettings?.().mapLookupOnline !== false,
    incognito: deps.store.getState().incognito === true,
    configDir: deps.configDir ?? mokunConfigDir(),
    places,
    ...(signal ? { signal } : {})
  });
}

async function runGitStripAction(
  { deps, signal }: WorkbenchProcessorContext,
  params: unknown
): Promise<IpcMethodMap["runGitStripAction"]["result"]> {
  const action = parseGitStripAction(asRecordOrEmpty(params).action);
  if (!action) return { success: false, reason: "unknown action" };
  const request = gitStripActionRequest(action, deps.getGitStrip?.() ?? null);
  if ("reason" in request) return { success: false, reason: request.reason };
  const sent = await admitSendOnce(
    deps,
    { text: request.text, clientMessageId: randomUUID() },
    signal
  );
  deps.refreshGitStripPullRequest?.();
  return sent.success
    ? { success: true }
    : { success: false, reason: sent.reason ?? "send failed" };
}

async function setPullRequestCare(
  deps: Pick<IpcServerDeps, "store" | "setPullRequestCare">,
  params: unknown
): Promise<IpcMethodMap["setPullRequestCare"]["result"]> {
  const { options } = asRecordOrEmpty(params);
  const parsed = options == null ? null : parseCareOptions(options);
  const { sessionId } = deps.store.getState();
  if (parsed === undefined || !sessionId || !deps.setPullRequestCare)
    return { success: false, reason: "not available here" };
  return deps.setPullRequestCare(sessionId, parsed);
}

export async function handleWorkbenchAction(
  context: WorkbenchProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_WORKBENCH_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  try {
    switch (method) {
      case "runGitStripAction":
        return { handled: true, result: await runGitStripAction(context, params) };
      case "setPullRequestCare":
        return { handled: true, result: await setPullRequestCare(deps, params) };
      case "startSideTask": {
        const messageId = messageIdParam(params);
        const sideTask = findCardMessage(deps, messageId, "sideTask")?.presentation?.sideTask;
        if (!sideTask)
          return { handled: true, result: { success: false, reason: "no such side task" } };
        if (sideTask.status === "started" && sideTask.sessionId) {
          return { handled: true, result: { success: true, sessionId: sideTask.sessionId } };
        }
        if (!deps.startSideTask)
          return {
            handled: true,
            result: { success: false, reason: "side tasks are not available here" }
          };
        const fromSessionId = deps.store.getState().sessionId ?? "";
        const { sessionId } = await deps.startSideTask({ prompt: sideTask.prompt, fromSessionId });
        updateSideTask(deps, messageId, { status: "started", sessionId });
        context.broadcastState();
        return { handled: true, result: { success: true, sessionId } };
      }
      case "dismissSideTask": {
        const messageId = messageIdParam(params);
        if (!findCardMessage(deps, messageId, "sideTask"))
          return { handled: true, result: { success: false, reason: "no such side task" } };
        updateSideTask(deps, messageId, { status: "dismissed" });
        context.broadcastState();
        return { handled: true, result: { success: true } };
      }
      case "updateEmailDraft": {
        const result = applyEmailDraftEdit(
          deps,
          messageIdParam(params),
          asRecordOrEmpty(params).draft
        );
        if (result.success) context.broadcastState();
        return { handled: true, result };
      }
      case "resolvePlaces":
        return {
          handled: true,
          result: await resolvePlacesForMessage(deps, messageIdParam(params), context.signal)
        };
      default:
        return {
          handled: true,
          result: await handleBrowserPane(deps, method, params, context.remote === true)
        };
    }
  } catch (error) {
    return { handled: true, result: { success: false, error: unknownErrorMessage(error) } };
  }
}
