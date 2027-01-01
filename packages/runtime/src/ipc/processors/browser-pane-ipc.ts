/**
 * The browser pane's methods over IPC (`browserPane*`): navigation, input, the element picker and
 * saved flows. Each answers `{ success }` for the displayed conversation's pane.
 */

import { AttachmentAdmissionError } from "../../attachments/attachment-limits.js";
import { formatPickedElementReference } from "../../tools/browser-pane/browser-pane-pick-reference.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import type { BrowserPaneUserInput } from "../../tools/browser-pane/browser-pane-types.js";
import { handleBrowserPaneTool } from "../../tools/definitions/handlers/browser-pane-tool-handlers.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { attachmentWireResult } from "./attachment-processor.js";
import { finiteNumber, userCookies, userPromptAnswer } from "./browser-pane-answers-ipc.js";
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
    case "showPhone":
      return host.interactions.showAs("mobile");
    case "showTablet":
      return host.interactions.showAs("tablet");
    case "showDesktop":
      return host.interactions.showAs("desktop");
    case "resetEmulation":
      return host.interactions.showAs("fit");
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
    noteSuppressedError("browser-pane-ipc.ipc", error, "probe");
    return { success: false, error: "unexpected result" };
  }
}

/** The `browserPane*Workflow*` and `browserPaneRecord` methods: the saved flows of the pane's menu. */
async function userWorkflowMethod(
  deps: Pick<IpcServerDeps, "store" | "workspaceRoot">,
  host: BrowserPaneHost,
  method: string,
  input: Record<string, unknown>,
  remote: boolean
): Promise<unknown> {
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
    default: {
      const action =
        input.action === "stop" ? "record_stop" : input.action === "start" ? "record_start" : "";
      if (!action) return { success: false, error: "action must be start or stop" };
      const name = typeof input.name === "string" ? input.name : undefined;
      return browserWorkflowCall(deps, host, { action, ...(name ? { workflow: name } : {}) });
    }
  }
}

export async function handleBrowserPane(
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
    case "browserPaneRunWorkflow":
    case "browserPaneSaveWorkflow":
    case "browserPaneRecord":
      return userWorkflowMethod(deps, host, method, input, remote);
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
