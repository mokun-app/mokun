/**
 * Keeps a runtime alive for the recent code projects that have scheduled or
 * folder-triggered agents, so those agents fire while Mokun sits in the tray.
 * The GUI server says which workspaces have such agents
 * (`listScheduledWorkspaces`); the Rust shell owns the processes and their
 * limit (`keep_alive.rs`). Windows and Linux only — macOS has its own host.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAgentsApi, type AgentsApi } from "../application/agents-api.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { idsOfPlan, type KeepAliveOutcome } from "../domain/agent-keep-alive.js";
import { EMPTY_AGENT_TRAY, type AgentTrayView } from "../domain/agent-tray.js";
import { isSamePath } from "../domain/workspace-path.js";
import { readAgentsStatus, type AgentRunEndView } from "../domain/agents.js";
import {
  backgroundChatStatus,
  desktopBridgeAvailable,
  listRecentWorkspaces,
  onKeepAliveResync,
  setKeepAliveWorkspaces,
  type RecentWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";

export interface CodeKeepAliveState {
  /** At least one code project is kept running in the background. */
  active: boolean;
  /** Projects with scheduled agents the shell did not keep running (over its limit). */
  skipped: number;
  /** Projects whose background runtime kept crashing: the shell gave up on them. */
  failed: number;
  /** The chat space's agents are served by a background runtime (a code project is in front). */
  chatRunning: boolean;
}

export const NO_KEEP_ALIVE: CodeKeepAliveState = {
  active: false,
  skipped: 0,
  failed: 0,
  chatRunning: false
};

/** The shell's key for the background chat-space runtime in `KeepAliveOutcome.running`. */
const CHAT_SPACE_KEY = "chat-space";
const CHAT_WANTS_STORAGE_KEY = "mokun.chatKeepAlive";

/**
 * Background runtimes the shell may run besides the foreground one.
 * @provenance design Each is a full sidecar (memory, a port): a few recent projects are kept.
 */
export const KEEP_ALIVE_SLOTS = 2;

export interface KeepAlivePorts {
  scheduled: AgentsApi["scheduledWorkspaces"];
  recents: () => Promise<RecentWorkspace[]>;
  keep: (recentIds: readonly string[], chat: boolean) => Promise<KeepAliveOutcome>;
  /** The workspace being served: the foreground runtime covers it, so it takes no slot. */
  foreground: string;
  /** The chat space has agents that need a runtime while a code project is in front. */
  chat: boolean;
}

/**
 * One pass: ask the runtime which recent projects to keep a runtime for, hand exactly those to the
 * shell, report what it did. A recents list or lookup that cannot be had leaves the shell as it is:
 * `keep([])` stops every runtime.
 */
export async function syncKeepAlive(ports: KeepAlivePorts): Promise<CodeKeepAliveState | null> {
  const recents = await ports.recents();
  const paths = recents
    .map((recent) => recent.displayPath)
    .filter((path) => !isSamePath(path, ports.foreground));
  const scheduled = await ports.scheduled(paths, KEEP_ALIVE_SLOTS);
  if (!scheduled.ok) return null;
  const outcome = await ports.keep(idsOfPlan(scheduled.value, recents), ports.chat);
  return {
    active: outcome.running.length > 0,
    skipped: scheduled.value.dropped.length,
    failed: outcome.failed.length,
    chatRunning: outcome.running.includes(CHAT_SPACE_KEY)
  };
}

/**
 * Wait after the last trigger before a pass starts.
 * @provenance design The runtime's status scalar moves on every run event; one pass per burst is enough.
 */
export const KEEP_ALIVE_DEBOUNCE_MS = 500;

/**
 * Runs `task` one at a time: requests during a pass collapse into one more
 * pass after it (latest wins), and a burst of requests waits `debounceMs`
 * from the last one. The task reads its inputs when it starts, so the pass
 * that follows always sees the newest.
 */
export function createSerialRunner(
  task: () => Promise<void>,
  debounceMs: number
): { request: () => void; dispose: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let again = false;
  let disposed = false;
  const start = (): void => {
    timer = null;
    if (disposed) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    void task()
      .catch((error: unknown) => console.warn("[keep-alive] sync failed", error))
      .finally(() => {
        running = false;
        if (again && !disposed) {
          again = false;
          start();
        }
      });
  };
  return {
    request: () => {
      if (disposed) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(start, debounceMs);
    },
    dispose: () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
    }
  };
}

/**
 * What the stored flag says about the chat space: true or false as last seen, null when never
 * seen. A launch that starts in a code project does not know yet, so it asks once (the pass
 * starts the background chat runtime, whose status settles the flag).
 */
export function chatWantsFromStored(raw: string | null | undefined): boolean | null {
  if (raw === "1") return true;
  if (raw === "0") return false;
  return null;
}

function storedChatWants(): boolean | null {
  try {
    return chatWantsFromStored(globalThis.localStorage?.getItem(CHAT_WANTS_STORAGE_KEY));
  } catch {
    return null;
  }
}

function rememberChatWants(wants: boolean): void {
  try {
    globalThis.localStorage?.setItem(CHAT_WANTS_STORAGE_KEY, wants ? "1" : "0");
  } catch {
    // Not remembered: the next visit to the chat space says it again.
  }
}

/**
 * How often the tray reads the background chat runtime's status.
 * @provenance design A waiting run should reach the menu within seconds; one local HTTP call.
 */
export const CHAT_TRAY_POLL_MS = 10_000;

/** What the background chat runtime's status gives the window. */
interface BackgroundChatStatus {
  tray: AgentTrayView;
  /** Its settled unattended runs; null until it has answered. */
  recentEnds: readonly AgentRunEndView[] | null;
}

const NO_BACKGROUND_STATUS: BackgroundChatStatus = { tray: EMPTY_AGENT_TRAY, recentEnds: null };

/**
 * The tray part and the settled runs of the background chat runtime's status while that runtime
 * runs; empty otherwise. `onKeepAlive` hears whether the chat space still has unattended agents
 * (the runtime knows, the foreground may be a code project).
 */
function useBackgroundChatStatus(
  running: boolean,
  onKeepAlive: (keepAlive: boolean) => void
): BackgroundChatStatus {
  const [state, setState] = useState<BackgroundChatStatus>(NO_BACKGROUND_STATUS);
  const hear = useRef(onKeepAlive);
  hear.current = onKeepAlive;
  useEffect(() => {
    if (!running) {
      setState(NO_BACKGROUND_STATUS);
      return;
    }
    let current = true;
    const read = (): void => {
      void backgroundChatStatus().then(
        (status) => {
          if (!current) return;
          if (status === null) {
            setState(NO_BACKGROUND_STATUS);
            return;
          }
          const view = readAgentsStatus(status);
          setState((previous) => ({
            tray: view.tray,
            // The same runs again keep the same list, so the window is not woken for nothing.
            recentEnds: sameEnds(previous.recentEnds, view.recentEnds)
              ? previous.recentEnds
              : view.recentEnds
          }));
          hear.current(view.keepAlive);
        },
        () => undefined
      );
    };
    read();
    const timer = setInterval(read, CHAT_TRAY_POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [running]);
  return state;
}

function sameEnds(
  a: readonly AgentRunEndView[] | null,
  b: readonly AgentRunEndView[]
): a is readonly AgentRunEndView[] {
  return (
    a !== null &&
    a.length === b.length &&
    a.every(
      (end, index) => end.sessionId === b[index]?.sessionId && end.endedAt === b[index]?.endedAt
    )
  );
}

export function useCodeKeepAlive(input: {
  /** False off the Windows / Linux shell. */
  enabled: boolean;
  chatStore: ChatStore;
  view: ShellChatView;
  /** The workspace being served: a switch re-runs the pass (the one left may now need a background runtime). */
  workspaceRoot: string;
}): CodeKeepAliveState & {
  chatTray: AgentTrayView;
  /** Settled unattended runs of the background chat runtime; null until it answered. */
  chatRunEnds: readonly AgentRunEndView[] | null;
} {
  const { enabled, chatStore, view, workspaceRoot } = input;
  const [state, setState] = useState<CodeKeepAliveState>(NO_KEEP_ALIVE);
  const api = useMemo(
    () =>
      createAgentsApi((method, params, options) => chatStore.executeRaw(method, params, options)),
    [chatStore]
  );
  const ready = view.connection === "ready";
  const statusValue = view.stream.scalars.agentsStatus;
  const live = enabled && ready && desktopBridgeAvailable();
  const chatWants = useRef<boolean | null | undefined>(undefined);
  if (chatWants.current === undefined) chatWants.current = storedChatWants();
  const foreground = useRef(workspaceRoot);
  foreground.current = workspaceRoot;
  const runner = useMemo(
    () =>
      live
        ? createSerialRunner(async () => {
            const next = await syncKeepAlive({
              scheduled: api.scheduledWorkspaces,
              recents: listRecentWorkspaces,
              keep: setKeepAliveWorkspaces,
              foreground: foreground.current,
              chat: chatWants.current !== false
            });
            if (next) setState(next);
          }, KEEP_ALIVE_DEBOUNCE_MS)
        : null,
    [live, api]
  );

  const noteChatWants = useCallback(
    (wants: boolean): void => {
      if (chatWants.current === wants) return;
      chatWants.current = wants;
      rememberChatWants(wants);
      runner?.request();
    },
    [runner]
  );
  useEffect(() => {
    // The foreground chat runtime speaks for the chat space (a code runtime names its workspace).
    if (!ready) return;
    const status = readAgentsStatus(statusValue);
    if (status.workspace === undefined) noteChatWants(status.keepAlive);
  }, [ready, statusValue, noteChatWants]);
  useEffect(() => {
    runner?.request();
  }, [runner, workspaceRoot, statusValue]);
  useEffect(() => {
    if (!live) return;
    let current = true;
    let stop: (() => void) | null = null;
    void onKeepAliveResync(() => runner?.request()).then(
      (unlisten) => {
        if (current) stop = unlisten;
        else unlisten();
      },
      () => undefined
    );
    return () => {
      current = false;
      stop?.();
    };
  }, [live, runner]);
  useEffect(() => () => runner?.dispose(), [runner]);

  const background = useBackgroundChatStatus(state.chatRunning, noteChatWants);
  return { ...state, chatTray: background.tray, chatRunEnds: background.recentEnds };
}
