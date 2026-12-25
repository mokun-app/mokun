/**
 * Workbench actions beside the chat: git strip buttons, side-task chips,
 * e-mail draft cards, place-card lookups and the browser pane (incl. its element picker). Every method is session-scoped (envelope `sessionId`):
 * the deps are the displayed conversation's.
 */

import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import path from "node:path";
import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import {
  buildEmailDraftPresentation,
  normalizeEmailDraftFields
} from "../../agent/presentation/email-draft.js";
import { resolvePlaceCoordinates } from "../../agent/presentation/place-geocoder.js";
import type { MessagePresentation } from "../../contracts/presentation-types.js";
import { AttachmentAdmissionError } from "../../attachments/attachment-limits.js";
import {
  formatPickedElementReference,
  type BrowserPaneHost,
  type BrowserPaneUserInput
} from "../../tools/browser-pane/browser-pane-host.js";
import { handleBrowserPaneTool } from "../../tools/definitions/handlers/browser-pane-tool-handlers.js";
import { summarizeBrowserCookieSource } from "../../tools/browser-pane/cookie-import/browser-cookie-sources.js";
import { BrowserCookieImportError } from "../../tools/browser-pane/cookie-import/browser-cookie-types.js";
import { mokunConfigDir } from "../../utils/config-dir.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { gitStripActionRequest, parseGitStripAction } from "../git-strip-actions.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import {
  IPC_WORKBENCH_METHODS,
  type IpcActionResult,
  type IpcMethod,
  type IpcMethodMap
} from "../protocol.js";
import { attachmentWireResult } from "./attachment-processor.js";
import {
  userDrive,
  userFindInPage,
  userPickArea,
  userStop,
  userSuggest,
  userZoom
} from "./browser-pane-user-ipc.js";
import { compareBeforeWithNow } from "./browser-pane-compare-before.js";
import { pickedLogRow, userDevtools } from "./browser-pane-devtools-ipc.js";
import {
  userDevOrigins,
  userLaunchpad,
  userRecentPages,
  userRestartTask,
  userStartScript
} from "./browser-pane-launchpad-ipc.js";
import { userSaveWorkflow } from "./browser-pane-workflow-save.js";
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

function finiteNumber(value: unknown): number | undefined {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** The user's navigation bar and tab strip (`browserPaneNavigate`). */
async function userNavigation(
  host: BrowserPaneHost,
  input: Record<string, unknown>,
  remote: boolean
): Promise<{ ok: boolean; error?: string }> {
  const url = typeof input.url === "string" && input.url.trim() ? input.url : undefined;
  const tabId = typeof input.tabId === "string" ? input.tabId : "";
  const options = remote ? { remote } : {};
  switch (input.action) {
    case "back":
      return host.back("user");
    case "forward":
      return host.forward("user");
    case "reload":
      return host.reload("user");
    case "close":
      await host.close();
      return { ok: true };
    case "newTab":
      return host.newTab(url, "user", options);
    case "selectTab":
      return host.selectTab(tabId, "user");
    case "closeTab":
      return host.closeTab(tabId, "user");
    case "proceedUnsafe":
      return host.proceedCertificate();
    case "dismissWarning":
      host.dismissCertificate();
      return { ok: true };
    case "resetEmulation":
      return host.interactions.reset();
    default:
      return url
        ? host.navigate(url, "user", options)
        : { ok: false, error: "url or action is required" };
  }
}

/**
 * The element picker (`browserPanePick`). A pick becomes a picked reference
 * in the one attachment registry (`admitReference`): every client shows it as
 * a reference chip, the model reads its Markdown as an attached document, and
 * it never appears among the chat's files.
 */
async function userPick(
  deps: Pick<IpcServerDeps, "attachments" | "store">,
  host: BrowserPaneHost,
  input: Record<string, unknown>
): Promise<unknown> {
  if (input.action === "start" || input.action === "cancel") {
    const result = await host.setPicking(input.action === "start");
    return result.ok ? { success: true } : { success: false, error: result.error };
  }
  if (input.action === "region") return userPickArea(deps, host, input);
  if (input.action === "row") {
    const row = pickedLogRow(host, input);
    return row.ok
      ? admitPickedReference(deps, row.reference)
      : { success: false, error: row.error };
  }
  if (input.action !== "select") return { success: false, error: "unknown pick action" };
  const x = finiteNumber(input.x);
  const y = finiteNumber(input.y);
  if (x === undefined || y === undefined) return { success: false, error: "x and y are required" };
  if (!deps.attachments) {
    await host.setPicking(false);
    return { success: false, error: "Attachments are not available in this runtime." };
  }
  const picked = await host.pickElementAt(x, y);
  if (!picked.ok) return { success: false, error: picked.error };
  const reference = formatPickedElementReference(picked.element, picked);
  return admitPickedReference(deps, reference);
}

/** A picked element as a composer reference chip (`admitReference`), the result `attach` gives. */
export async function admitPickedReference(
  deps: Pick<IpcServerDeps, "attachments" | "store">,
  reference: Pick<
    ReturnType<typeof formatPickedElementReference>,
    "label" | "markdown" | "reference"
  >
): Promise<unknown> {
  if (!deps.attachments)
    return { success: false, error: "Attachments are not available in this runtime." };
  try {
    const summary = await deps.attachments.admitReference({
      sessionId: deps.store.getState().sessionId,
      label: reference.label,
      markdown: reference.markdown,
      reference: reference.reference
    });
    return attachmentWireResult(summary);
  } catch (error) {
    if (!(error instanceof AttachmentAdmissionError)) throw error;
    return { success: false, code: error.code, reason: error.message, error: error.message };
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * Sign-ins from the user's own browsers (`browserPaneCookies`). Answers carry
 * browser / profile names, sites and counts — never a cookie value.
 */
async function userCookies(
  host: BrowserPaneHost,
  input: Record<string, unknown>
): Promise<unknown> {
  const jar = host.cookies;
  if (!jar) return { success: false, error: "This chat's browser keeps no sign-ins." };
  try {
    switch (input.action) {
      case "sources":
        await jar.whenReady();
        return {
          success: true,
          sources: jar.importer.sources().map(summarizeBrowserCookieSource),
          status: jar.status()
        };
      case "scan": {
        const sourceId = typeof input.sourceId === "string" ? input.sourceId : "";
        const scan = await jar.importer.scan(sourceId);
        return { success: true, ...scan };
      }
      case "import": {
        const token = typeof input.token === "string" ? input.token : "";
        const imported = await jar.importCookies(
          token,
          stringList(input.sites),
          input.persist === true
        );
        return { success: true, imported, status: jar.status() };
      }
      case "dismiss":
        await jar.dismissOffer();
        return { success: true };
      case "clear":
        await jar.clear();
        return { success: true, status: jar.status() };
      default:
        return { success: false, error: "unknown cookie action" };
    }
  } catch (error) {
    if (!(error instanceof BrowserCookieImportError)) throw error;
    return { success: false, code: error.code, error: error.message };
  }
}

/** Files for a file chooser: absolute paths of existing regular files, else null. */
function chosenFiles(value: unknown): string[] | null {
  const files = stringList(value);
  if (files.length !== (Array.isArray(value) ? value.length : 0)) return null;
  for (const file of files) {
    if (!path.isAbsolute(file)) return null;
    try {
      if (!statSync(file).isFile()) return null;
    } catch (error) {
      noteSuppressedError("workbench.browser-prompt-file", error, "probe");
      return null;
    }
  }
  return files;
}

/**
 * A workflow operation from the pane's menu, run through the same `browser`
 * tool handler the agent uses (one owner for record / replay / listing), so
 * the client sees identical behavior.
 */
async function browserWorkflowCall(
  deps: Pick<IpcServerDeps, "workspaceRoot">,
  host: BrowserPaneHost,
  args: Record<string, unknown>
): Promise<unknown> {
  const raw = await handleBrowserPaneTool("browser", args, host, {
    workspaceRoot: deps.workspaceRoot
  });
  try {
    return raw ? JSON.parse(raw) : { success: false, error: "no result" };
  } catch (error) {
    noteSuppressedError("browser-pane-workflows.ipc", error, "probe");
    return { success: false, error: "unexpected result" };
  }
}

/** The user's answer to the page prompt the pane shows (`browserPanePrompt`). */
async function userPromptAnswer(
  host: BrowserPaneHost,
  input: Record<string, unknown>
): Promise<unknown> {
  const id = typeof input.id === "string" ? input.id : "";
  if (!id) return { success: false, error: "id is required" };
  const accept = input.accept === true;
  const files = input.files === undefined ? [] : chosenFiles(input.files);
  if (files === null) return { success: false, error: "Only existing files can be uploaded." };
  const index = finiteNumber(input.index);
  const result = await host.answerPrompt(id, {
    accept,
    ...(typeof input.value === "string" ? { value: input.value } : {}),
    ...(index !== undefined ? { index: Math.trunc(index) } : {}),
    ...(files.length > 0 ? { files } : {}),
    ...(typeof input.username === "string" ? { username: input.username } : {}),
    ...(typeof input.password === "string" ? { password: input.password } : {})
  });
  return result.ok ? { success: true } : { success: false, error: result.error };
}

async function handleBrowserPane(
  deps: Pick<
    IpcServerDeps,
    "agentController" | "attachments" | "getBrowserPane" | "store" | "workspaceRoot"
  >,
  method: string,
  params: unknown,
  remote: boolean
): Promise<unknown> {
  const host = deps.getBrowserPane?.();
  if (!host) return { success: false, error: "The browser is not available in this session." };
  const input = asRecordOrEmpty(params);
  switch (method) {
    case "browserPaneWorkflows":
      return browserWorkflowCall(deps, host, { action: "list_workflows" });
    case "browserPaneRunWorkflow": {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name) return { success: false, error: "name is required" };
      // A workflow replays pages a cloned repository may have written; only the machine's own user picks one.
      if (remote) return { success: false, error: "Saved flows run from this computer only." };
      return browserWorkflowCall(deps, host, { action: "run_workflow", workflow: name });
    }
    case "browserPaneSaveWorkflow":
      if (remote) return { success: false, error: "Flows are saved from this computer only." };
      return userSaveWorkflow(deps, input);
    case "browserPaneRecord": {
      const action =
        input.action === "stop" ? "record_stop" : input.action === "start" ? "record_start" : "";
      if (!action) return { success: false, error: "action must be start or stop" };
      const name = typeof input.name === "string" ? input.name : undefined;
      return browserWorkflowCall(deps, host, { action, ...(name ? { workflow: name } : {}) });
    }
    case "browserPaneNavigate": {
      const result = await userNavigation(host, input, remote);
      return result.ok
        ? { success: true }
        : { success: false, error: "error" in result ? result.error : undefined };
    }
    case "browserPaneInput": {
      const event =
        typeof input.event === "string" ? (JSON.parse(input.event) as unknown) : input.event;
      if (!event || typeof event !== "object")
        return { success: false, error: "event is required" };
      const { text, editable } = await host.userInput(event as BrowserPaneUserInput);
      return {
        success: true,
        ...(text === undefined ? {} : { text }),
        ...(editable === undefined ? {} : { editable })
      };
    }
    case "browserPaneResize": {
      const width = finiteNumber(input.width);
      const height = finiteNumber(input.height);
      if (!width || !height) return { success: false };
      const deviceScaleFactor = finiteNumber(input.deviceScaleFactor);
      await host.resize({ width, height, ...(deviceScaleFactor ? { deviceScaleFactor } : {}) });
      return { success: true };
    }
    case "browserPanePick":
      return userPick(deps, host, input);
    case "browserPaneCookies":
      return userCookies(host, input);
    case "browserPanePrompt":
      return userPromptAnswer(host, input);
    case "browserPaneStop":
      return userStop(host);
    case "browserPaneFindInPage":
      return userFindInPage(host, input);
    case "browserPaneZoom":
      return userZoom(host, input);
    case "browserPaneSuggest":
      return userSuggest(host, input);
    case "browserPaneDevtools":
      return userDevtools(host, input);
    case "browserPaneDrive":
      return userDrive(host, input);
    case "browserPaneLaunchpad":
      return userLaunchpad(deps, host);
    case "browserPaneStartScript":
      return userStartScript(deps, input, remote);
    case "browserPaneRecentPages":
      return userRecentPages(host, input, remote);
    case "browserPaneDevOrigins":
      return userDevOrigins(deps, input);
    case "browserPaneRestartTask":
      return userRestartTask(deps, input, remote);
    case "browserPaneCompareBefore":
      return compareBeforeWithNow(deps, host, remote);
    default:
      return { success: false, error: `Unknown browser pane method ${method}` };
  }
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
      case "runGitStripAction": {
        const action = parseGitStripAction(asRecordOrEmpty(params).action);
        if (!action) return { handled: true, result: { success: false, reason: "unknown action" } };
        const request = gitStripActionRequest(action, deps.getGitStrip?.() ?? null);
        if ("reason" in request)
          return { handled: true, result: { success: false, reason: request.reason } };
        const sent = await admitSendOnce(
          deps,
          { text: request.text, clientMessageId: randomUUID() },
          context.signal
        );
        deps.refreshGitStripPullRequest?.();
        return {
          handled: true,
          result: sent.success
            ? { success: true }
            : { success: false, reason: sent.reason ?? "send failed" }
        };
      }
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
