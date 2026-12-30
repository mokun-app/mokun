/**
 * Workbench IPC for the chat pane: git strip buttons, side-task chips, email
 * draft / place cards, follow-up chips and the browser pane (runtime `ipc/processors/workbench-processor.ts`). Every
 * method is session-scoped, so `executeRaw` stamps the displayed chat as the
 * envelope `sessionId`; features receive these ports and never touch IPC.
 */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import type { GitStripAction } from "../domain/git-strip.js";
import type { BrowserPaneUserInput } from "../domain/browser-pane.js";
import { readSaveFlowAnswer, readWorkflowSummaries } from "../domain/browser-pane.js";
import { readIsDevOrigin, readRestartTaskAnswer } from "../domain/browser-dev-task.js";
import { readCompareBeforeOutcome } from "../domain/compare-app.js";
import { readBrowserDevtools } from "../domain/browser-devtools.js";
import { browserCookieFailure, readBrowserCookieAnswer } from "../domain/browser-cookie-import.js";
import { readBrowserSuggestions } from "../domain/browser-pane.js";
import {
  readBrowserLaunchpad,
  readRecentPages,
  readStartScriptAnswer,
  type RecentPagesAnswer
} from "../domain/browser-launchpad.js";
import type { BrowserPanePort } from "../features/browser/browser-pane-port.js";
import type { GitStripPort, WorkbenchReply } from "../features/chat/GitStrip.js";
import type { SideTaskActions } from "../features/chat/OutlineRows.js";
import type { EmailDraftActions } from "../features/chat/use-email-draft.js";
import type { FollowUpsActions } from "../features/chat/FollowUpChips.js";
import type { PlacesActions } from "../features/chat/PlacesCard.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import {
  answerBrowserFilePrompt,
  desktopBridgeAvailable,
  openExternalUrl,
  openManagedPath,
  readBrowserPaneFrame
} from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";
import { createGitCommitPort } from "./git-commit-port.js";

type RawExecutor = Pick<ChatStore, "executeRaw">;
type FrameSource = Pick<ChatStore, "executeRaw" | "getSnapshot" | "cancelGeneration">;

async function call(
  chatStore: RawExecutor,
  method: string,
  params: unknown,
  fallback: string,
  sessionId?: string | null
): Promise<WorkbenchReply & { result?: Record<string, unknown> }> {
  const outcome = await chatStore.executeRaw(method, params, sessionId ? { sessionId } : undefined);
  if (outcome.kind !== "ok") return { ok: false, reason: outcome.message };
  const result = isRecord(outcome.result) ? outcome.result : {};
  if (result.success === true) {
    return typeof result.sessionId === "string"
      ? { ok: true, sessionId: result.sessionId, result }
      : { ok: true, result };
  }
  const reason =
    typeof result.reason === "string" && result.reason
      ? result.reason
      : typeof result.error === "string" && result.error
        ? result.error
        : fallback;
  return { ok: false, reason };
}

/** The project's recent pages, optionally appending addresses first; null when the runtime refused. */
export async function askRecentPages(
  chatStore: RawExecutor,
  params: { limit?: number; add?: Array<{ url: string; title?: string }> } = {},
  sessionId?: string
): Promise<RecentPagesAnswer | null> {
  const outcome = await chatStore.executeRaw(
    "browserPaneRecentPages",
    params,
    sessionId ? { sessionId } : undefined
  );
  return outcome.kind === "ok" ? readRecentPages(outcome.result) : null;
}

/** http(s) links open in the OS browser; outside Tauri a new tab is the fallback. */
export function openWebUrl(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  void openExternalUrl(url).catch(() => {
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

export function createGitStripPort(chatStore: RawExecutor): GitStripPort {
  return {
    run: (action: GitStripAction) =>
      call(chatStore, "runGitStripAction", { action }, uiText("app.errors.actionNotStarted")),
    openUrl: openWebUrl,
    commit: createGitCommitPort(chatStore)
  };
}

export function createSideTaskActions(
  chatStore: RawExecutor,
  openSession: (sessionId: string) => void
): SideTaskActions {
  return {
    start: (messageId) =>
      call(chatStore, "startSideTask", { messageId }, uiText("app.errors.taskNotStarted")),
    dismiss: (messageId) =>
      call(
        chatStore,
        "dismissSideTask",
        { messageId },
        uiText("app.errors.suggestionNotDismissed")
      ),
    open: openSession
  };
}

/** `mailto:` goes to the OS mail client; outside the desktop shell the browser handles it. */
async function openMailtoUrl(url: string): Promise<void> {
  if (!/^mailto:/i.test(url)) throw new Error(uiText("chat.emailDraft.openFailed"));
  if (!desktopBridgeAvailable()) {
    window.location.assign(url);
    return;
  }
  await openExternalUrl(url);
}

/** `sessionId`: the chat on screen now — a card's last save may go out after the user left it. */
export function createEmailDraftActions(
  chatStore: RawExecutor,
  sessionId: string | null
): EmailDraftActions {
  return {
    sessionId,
    update: async (messageId, draft) => {
      const reply = await call(
        chatStore,
        "updateEmailDraft",
        { messageId, draft },
        uiText("chat.emailDraft.saveFailed"),
        sessionId
      );
      if (!reply.ok) return { success: false, reason: reply.reason };
      const mailtoUrl = reply.result?.mailtoUrl;
      return typeof mailtoUrl === "string" ? { success: true, mailtoUrl } : { success: true };
    },
    openMail: openMailtoUrl
  };
}

/** `resolvePlaces`: a refusal (`disabled`, `not_found`, `unavailable`) comes back as the reason. */
export function createPlacesActions(
  chatStore: RawExecutor,
  openSettings?: () => void
): PlacesActions {
  return {
    open: openWebUrl,
    resolve: async (messageId) => {
      const reply = await call(chatStore, "resolvePlaces", { messageId }, "unavailable");
      return reply.ok
        ? { success: true, coordinates: reply.result?.coordinates }
        : { success: false, reason: reply.reason };
    },
    ...(openSettings ? { openSettings } : {})
  };
}

/**
 * The ports of the cards a turn leaves in the transcript (side-task chip,
 * email draft, places, follow-up chips). `followUps` is the composer's send
 * path, passed only while the chat can take a new message.
 */
export function createChatCardActions(
  chatStore: RawExecutor,
  sessionId: string | null,
  onOpenSession: (sessionId: string) => void,
  followUps?: FollowUpsActions,
  openMapSettings?: () => void
): {
  sideTask: SideTaskActions;
  emailDraft: EmailDraftActions;
  places: PlacesActions;
  followUps?: FollowUpsActions;
} {
  return {
    sideTask: createSideTaskActions(chatStore, onOpenSession),
    emailDraft: createEmailDraftActions(chatStore, sessionId),
    places: createPlacesActions(chatStore, openMapSettings),
    ...(followUps ? { followUps } : {})
  };
}

/** The agent controls: Stop is the chat's own cancel; take / release hand the page between user and agent. */
function createAgentPort(chatStore: FrameSource): Pick<BrowserPanePort, "stopAgent" | "drive"> {
  return {
    stopAgent: async () => {
      await chatStore.cancelGeneration();
    },
    drive: async (action) => {
      const reply = await call(
        chatStore,
        "browserPaneDrive",
        { action },
        uiText("app.errors.navigation")
      );
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    }
  };
}

function createDevtoolsPort(chatStore: FrameSource): Pick<BrowserPanePort, "devtools" | "pickRow"> {
  return {
    devtools: async (params) => {
      const outcome = await chatStore.executeRaw("browserPaneDevtools", params);
      return outcome.kind === "ok"
        ? readBrowserDevtools(outcome.result, uiText("browser.devtools.failed"))
        : { kind: "failed", reason: outcome.message };
    },
    pickRow: async (params) => {
      const outcome = await chatStore.executeRaw("browserPanePick", { action: "row", ...params });
      return outcome.kind === "ok" ? outcome.result : { success: false, reason: outcome.message };
    }
  };
}

/** The chat's dev servers: restart the task behind a failed address, and ask whether a link is one of them. */
function createDevTaskPort(
  chatStore: RawExecutor
): Pick<BrowserPanePort, "restartTask" | "isDevOrigin" | "compareBefore"> {
  return {
    compareBefore: async () =>
      readCompareBeforeOutcome(await chatStore.executeRaw("browserPaneCompareBefore", {})),
    restartTask: async (taskId) => {
      const outcome = await chatStore.executeRaw("browserPaneRestartTask", { taskId });
      return outcome.kind === "ok"
        ? readRestartTaskAnswer(outcome.result, uiText("browser.error.restartFailed"))
        : { ok: false, reason: outcome.message };
    },
    isDevOrigin: async (url) => {
      const outcome = await chatStore.executeRaw("browserPaneDevOrigins", { url });
      return outcome.kind === "ok" && readIsDevOrigin(outcome.result);
    }
  };
}

/** The Abläufe of the pane: list, replay, save a step card, record. */
function createFlowPort(
  chatStore: FrameSource
): Pick<BrowserPanePort, "listWorkflows" | "runWorkflow" | "saveWorkflow" | "recordWorkflow"> {
  return {
    listWorkflows: async () => {
      const outcome = await chatStore.executeRaw("browserPaneWorkflows", {});
      return outcome.kind === "ok" ? readWorkflowSummaries(outcome.result) : [];
    },
    runWorkflow: async (name) => {
      const reply = await call(
        chatStore,
        "browserPaneRunWorkflow",
        { name },
        uiText("browser.pane.workflowFailed")
      );
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    },
    saveWorkflow: async (stepIds, name, replace) => {
      const failed = uiText("browser.stepCard.saveFailed");
      const outcome = await chatStore.executeRaw("browserPaneSaveWorkflow", {
        stepIds,
        name,
        ...(replace ? { replace } : {})
      });
      return outcome.kind === "ok"
        ? readSaveFlowAnswer(outcome.result, failed)
        : { kind: "failed", reason: outcome.message };
    },
    recordWorkflow: async (action, name) => {
      const reply = await call(
        chatStore,
        "browserPaneRecord",
        { action, ...(name ? { name } : {}) },
        uiText("browser.pane.workflowFailed")
      );
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    }
  };
}

export function createBrowserPanePort(chatStore: FrameSource): BrowserPanePort {
  return {
    navigate: (params) =>
      call(chatStore, "browserPaneNavigate", params, uiText("app.errors.navigation")),
    input: async (event: BrowserPaneUserInput) => {
      const reply = await call(chatStore, "browserPaneInput", { event }, "");
      const text = reply.ok ? reply.result?.text : undefined;
      return typeof text === "string" ? { text } : {};
    },
    resize: async (width, height, deviceScaleFactor) => {
      await call(chatStore, "browserPaneResize", { width, height, deviceScaleFactor }, "");
    },
    setPicking: async (picking) => {
      const reply = await call(
        chatStore,
        "browserPanePick",
        { action: picking ? "start" : "cancel" },
        uiText("app.errors.elementSelection")
      );
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    },
    pickElement: async (x, y) => {
      const outcome = await chatStore.executeRaw("browserPanePick", { action: "select", x, y });
      return outcome.kind === "ok" ? outcome.result : { success: false, reason: outcome.message };
    },
    answerPrompt: async (params) => {
      const reply = await call(
        chatStore,
        "browserPanePrompt",
        params,
        uiText("app.errors.pageAnswer")
      );
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    },
    stopLoading: async () => {
      const reply = await call(chatStore, "browserPaneStop", {}, uiText("app.errors.navigation"));
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason };
    },
    findInPage: async (query, direction) => {
      const reply = await call(chatStore, "browserPaneFindInPage", { query, direction }, "");
      const result = reply.ok ? reply.result : undefined;
      const count = typeof result?.count === "number" ? result.count : 0;
      const current = typeof result?.current === "number" ? result.current : 0;
      return { count, current };
    },
    setZoom: async (level) => {
      const reply = await call(
        chatStore,
        "browserPaneZoom",
        { level },
        uiText("app.errors.navigation")
      );
      const zoom = reply.ok ? reply.result?.zoom : undefined;
      return reply.ok
        ? { ok: true, zoom: typeof zoom === "number" ? zoom : level }
        : { ok: false, reason: reply.reason };
    },
    suggest: async (query) => {
      const outcome = await chatStore.executeRaw("browserPaneSuggest", { query });
      return outcome.kind === "ok" ? readBrowserSuggestions(outcome.result) : [];
    },
    pickRegion: async (area) => {
      const outcome = await chatStore.executeRaw("browserPanePick", { action: "region", ...area });
      return outcome.kind === "ok" ? outcome.result : { success: false, reason: outcome.message };
    },
    ...createDevtoolsPort(chatStore),
    ...createAgentPort(chatStore),
    openDownload: async (path, reveal) => {
      try {
        await openManagedPath(path, reveal);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: unknownErrorMessage(error) };
      }
    },
    openExternally: openWebUrl,
    chooseUploadFiles: async (promptId, multiple) => {
      const { stream, focusedSessionId } = chatStore.getSnapshot();
      if (!desktopBridgeAvailable() || !stream.connectionId || !focusedSessionId) {
        return { ok: false, reason: uiText("app.errors.uploadsNeedDesktop") };
      }
      try {
        const envelope = await answerBrowserFilePrompt(
          stream.connectionId,
          focusedSessionId,
          promptId,
          multiple
        );
        const result = isRecord(envelope) && isRecord(envelope.result) ? envelope.result : {};
        return result.success === true
          ? { ok: true }
          : {
              ok: false,
              reason: typeof result.error === "string" ? result.error : uiText("app.errors.upload")
            };
      } catch (error) {
        return { ok: false, reason: unknownErrorMessage(error) };
      }
    },
    cookies: async (params) => {
      const outcome = await chatStore.executeRaw("browserPaneCookies", params);
      return outcome.kind === "ok"
        ? readBrowserCookieAnswer(outcome.result)
        : browserCookieFailure(outcome.message);
    },
    readFrame: async (afterSeq, waitMs) => {
      const { stream, focusedSessionId } = chatStore.getSnapshot();
      if (!desktopBridgeAvailable() || !stream.connectionId || !focusedSessionId) return null;
      return readBrowserPaneFrame(stream.connectionId, focusedSessionId, afterSeq, waitMs);
    },
    launchpad: async () => {
      const outcome = await chatStore.executeRaw("browserPaneLaunchpad", {});
      return outcome.kind === "ok" ? readBrowserLaunchpad(outcome.result) : null;
    },
    startScript: async (name) => {
      const outcome = await chatStore.executeRaw("browserPaneStartScript", { name });
      return outcome.kind === "ok"
        ? readStartScriptAnswer(outcome.result, uiText("browser.launchpad.startFailed", { name }))
        : { ok: false, reason: outcome.message };
    },
    recentPages: (params) => askRecentPages(chatStore, params),
    ...createFlowPort(chatStore),
    ...createDevTaskPort(chatStore)
  };
}
