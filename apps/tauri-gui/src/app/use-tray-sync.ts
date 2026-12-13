/**
 * Keeps the native tray (`src-tauri/src/tray`, Windows and Linux) in step with
 * the runtime's `agentsStatus`: the status becomes a localized menu payload
 * (`domain/tray-menu.ts`) whenever it changes, and a menu click comes back as
 * an action — open a waiting run's chat, or start an agent now. The runtime
 * decides keep-alive, waiting runs and next runs; this only forwards them.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { createAgentsApi } from "../application/agents-api.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { EMPTY_AGENT_TRAY, mergeAgentTrays, type AgentTrayView } from "../domain/agent-tray.js";
import { EMPTY_AGENTS_STATUS, readAgentsStatus, type AgentsStatusView } from "../domain/agents.js";
import {
  buildTrayModel,
  trayPayloadKey,
  trayRetryDelay,
  type TrayAction,
  type TrayText
} from "../domain/tray-menu.js";
import { currentUiPlatform } from "../ui/ui-platform.js";
import { uiText } from "../i18n/ui-text.js";
import {
  createTrayBridge,
  trayBridgeAvailable,
  type TrayBridge
} from "../infrastructure/tauri/tray-bridge.js";
import { backgroundChatExecute } from "../infrastructure/tauri/desktop-bridge.js";
import { chatSpaceNotice, startPorts, startRouted } from "./agent-chat-space-run.js";
import { focusChatInProject } from "./use-library-commands.js";
import { runProjectIdOf } from "./use-agents-commands.js";

export interface TraySyncInput {
  /** False off the Windows / Linux shell (macOS has its own menu bar). */
  enabled: boolean;
  chatStore: ChatStore;
  view: ShellChatView;
  projects: readonly ChatProjectSummary[];
  activeProjectId: string | null;
  /** A code project is in front: the runtime serving the window is a code runtime. */
  codeInFront: boolean;
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  /** Back from a destination page to the chat. */
  leave: () => void;
  /** A background code runtime serves scheduled agents: the app stays alive like for the chat's own. */
  extraKeepAlive?: boolean;
  /** The tray of the background chat-space runtime while a code project is in front. */
  backgroundTray?: AgentTrayView;
  /** Opens the Agents page on this agent's editor with its readiness check. */
  openAgentCheck?: (name: string) => void;
  /** Says why a menu click did nothing: the window was just focused, the person must see it. */
  notify?: (message: string) => void;
}

export const TRAY_TEXT: TrayText = {
  tooltip: () => uiText("tray.tooltip"),
  tooltipWaiting: (count) => uiText("tray.tooltipWaiting", { count }),
  open: () => uiText("tray.open"),
  quit: () => uiText(currentUiPlatform() === "windows" ? "tray.exit" : "tray.quit"),
  waitingHeader: () => uiText("tray.waitingHeader"),
  waitingItem: (title) => uiText("tray.waitingItem", { title }),
  waitingRow: (title, label) => uiText("tray.waitingRow", { title, label }),
  agentsHeader: () => uiText("tray.agentsHeader"),
  agentRow: (title, when) => uiText("tray.agentRow", { title, when }),
  runNow: () => uiText("tray.runNow"),
  pauseAll: () => uiText("tray.pauseAll"),
  resumeAll: () => uiText("tray.resumeAll"),
  agentPaused: (title) => uiText("tray.agentPaused", { title }),
  agentNeedsTrust: (title) => uiText("tray.agentNeedsTrust", { title }),
  agentPending: (title, time) => uiText("tray.agentPending", { title, time }),
  agentDidNotRun: (title, line) => uiText("tray.agentDidNotRun", { title, line }),
  agentCheck: () => uiText("tray.agentCheck"),
  backgroundReason: () => uiText("tray.backgroundReason"),
  noticeTitle: () => uiText("tray.noticeTitle"),
  noticeBody: () => uiText("tray.noticeBody")
};

async function openRunChat(
  input: TraySyncInput,
  sessionId: string,
  projectId: string | null
): Promise<void> {
  if (projectId === null) {
    input.leave();
    await input.selectSession(sessionId);
    return;
  }
  const failure = await focusChatInProject(input, sessionId, projectId);
  if (failure !== null) input.notify?.(failure);
}

/** Menu clicks with an effect on their way: a second click on the same entry waits for the first. */
const performing = new Set<string>();

async function perform(input: TraySyncInput, action: TrayAction, id: string): Promise<void> {
  if (action.kind === "openAgentCheck") {
    input.openAgentCheck?.(action.name);
    return;
  }
  if (action.kind === "openRun") {
    // The background runtime holds the parked ask; the foreground chat runtime that opening its
    // chat starts would stop it and end the run it should answer.
    if (action.background) input.notify?.(uiText("tray.waitingInBackground"));
    else await openRunChat(input, action.sessionId, action.projectId);
    return;
  }
  if (performing.has(id)) return;
  performing.add(id);
  try {
    const message = await performAgentAction(input, action);
    if (message !== null) input.notify?.(message);
  } finally {
    performing.delete(id);
  }
}

/** Runs a menu entry's agent action; the worded reason it failed, null when it went through. */
async function performAgentAction(
  input: TraySyncInput,
  action: TrayAction
): Promise<string | null> {
  if (action.kind === "openRun" || action.kind === "openAgentCheck") return null;
  const front = createAgentsApi((method, params, options) =>
    input.chatStore.executeRaw(method, params, options)
  );
  const back = createAgentsApi(backgroundChatExecute);
  if (action.kind === "setPaused") {
    const results = await Promise.all([
      front.setAllPaused(action.paused),
      ...(action.background ? [back.setAllPaused(action.paused)] : [])
    ]);
    const failed = results.find((result) => !result.ok);
    return failed && !failed.ok ? failed.error : null;
  }
  if (action.background) {
    // The background chat-space runtime owns the row and the run; opening its chat here would
    // hand the space to the foreground chat runtime and end the run.
    const started = await back.run({ name: action.name, projectId: action.projectId });
    return started.ok ? null : started.error;
  }
  // A row of the runtime in front starts there; a runtime that says the agent belongs to the chat
  // space (`wrong_runtime`) sends it to the background chat-space runtime instead.
  const routed = await startRouted(
    startPorts(front),
    { name: action.name, projectId: action.projectId },
    { codeInFront: input.codeInFront, chatSpaceAgent: false },
    action.name
  );
  if (routed.kind === "failed") return routed.error;
  if (routed.kind === "chatSpace") return chatSpaceNotice(routed, action.name);
  const result = { value: routed.sessionId };
  // The run lives where the runtime puts it (an app-wide agent in the shared chat space), not
  // necessarily in the project the menu entry listed it under.
  const listed = await front.list(action.projectId);
  const agent = listed.ok
    ? listed.value.agents.find((entry) => entry.name === action.name)
    : undefined;
  const target = agent
    ? runProjectIdOf(agent, listed.ok ? listed.value : null, input.projects)
    : action.projectId;
  await openRunChat(input, result.value, target);
  return null;
}

/** The question the shell put before quitting, until it is answered; null when none stands. */
export interface QuitPrompt {
  confirm: () => void;
  keepRunning: () => void;
}

/** Quit from the tray while scheduled agents would stop: the shell asks, the person answers. */
function useQuitPrompt(bridge: TrayBridge | null): QuitPrompt | null {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!bridge) return undefined;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void bridge
      .onQuitRequest(() => setAsked(true))
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge]);
  if (!bridge || !asked) return null;
  return {
    confirm: () => {
      setAsked(false);
      void bridge.quit().catch(() => undefined);
    },
    keepRunning: () => {
      setAsked(false);
      void bridge.cancelQuit().catch(() => undefined);
    }
  };
}

export function useTraySync(input: TraySyncInput): QuitPrompt | null {
  const { enabled, view } = input;
  const bridge: TrayBridge | null = useMemo(
    () => (enabled && trayBridgeAvailable() ? createTrayBridge() : null),
    [enabled]
  );
  const statusValue = view.stream.scalars.agentsStatus;
  const extraKeepAlive = input.extraKeepAlive === true;
  const ready = view.connection === "ready";
  // The first payload decides what an autostarted launch does with its window: wait for a real
  // status before the first. After that, a runtime that is gone must not leave "keep alive" behind.
  const everReady = useRef(false);
  if (ready) everReady.current = true;
  const backgroundTray = input.backgroundTray ?? EMPTY_AGENT_TRAY;
  // A connection that is away (a switch, a slow start, a dropped runtime) is no evidence that no
  // agent needs keep-alive: the last status a ready runtime reported stays until one says otherwise.
  const lastStatus = useRef<AgentsStatusView>(EMPTY_AGENTS_STATUS);
  const readStatus = useMemo(() => readAgentsStatus(statusValue), [statusValue]);
  if (ready) lastStatus.current = readStatus;
  const status = lastStatus.current;
  const model = useMemo(
    () =>
      buildTrayModel(
        {
          ...status,
          keepAlive: status.keepAlive || extraKeepAlive,
          tray: mergeAgentTrays(status.tray, backgroundTray)
        },
        TRAY_TEXT
      ),
    [status, extraKeepAlive, backgroundTray]
  );
  const latest = useRef({ input, model });
  latest.current = { input, model };
  const sent = useRef<string | null>(null);
  const failures = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!bridge || !everReady.current) return;
    const key = trayPayloadKey(model.payload);
    if (sent.current === key) return;
    sent.current = key;
    void bridge.update(model.payload).then(
      () => {
        failures.current = 0;
      },
      (error: unknown) => {
        // The shell never got this state: ask again, later, until it does.
        sent.current = null;
        failures.current += 1;
        console.warn("[tray] update failed", error);
        if (retryTimer.current !== null) clearTimeout(retryTimer.current);
        retryTimer.current = setTimeout(
          () => setAttempt((count) => count + 1),
          trayRetryDelay(failures.current)
        );
      }
    );
  }, [bridge, ready, model, attempt]);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    },
    []
  );

  useEffect(() => {
    if (!bridge) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void bridge
      .onAction((id) => {
        const action = latest.current.model.actions.get(id);
        if (action) void perform(latest.current.input, action, id);
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [bridge]);

  return useQuitPrompt(bridge);
}
