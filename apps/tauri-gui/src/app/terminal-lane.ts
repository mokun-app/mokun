/**
 * One terminal tab's lane to the runtime of its project. In the app the native
 * shell addresses that runtime (also while another project is in front) and
 * answers its handle; the lane then holds to it. A browser preview has one
 * runtime, reached over the chat store.
 */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import type { TerminalLane, TerminalTaskApi } from "../features/inspector/terminal-shell.js";
import { TerminalTabStore } from "../features/inspector/terminal-store.js";
import { uiText } from "../i18n/ui-text.js";
import { desktopBridgeAvailable } from "../infrastructure/tauri/desktop-bridge.js";
import {
  invokeTerminalAction,
  type TerminalTarget
} from "../infrastructure/tauri/terminal-bridge.js";

/** Sends one shell-task method to the targeted runtime and answers its handle and result. */
export type TerminalCall = (
  target: TerminalTarget,
  method: string,
  params: object,
  /** The user has typed into the shell this write is for. */
  typed?: boolean
) => Promise<{ runtime: string; result: unknown }>;

function failure(result: unknown, fallback: string): Error {
  return new Error(
    (isRecord(result) && typeof result.error === "string" && result.error) || fallback
  );
}

export function terminalLane(call: TerminalCall, root: string): TerminalLane {
  let runtime: string | null = null;
  const send = async (method: string, params: object, typed?: boolean): Promise<unknown> => {
    const target = runtime === null ? { workspace: root } : { runtime };
    const reply = await call(target, method, params, typed);
    return reply.result;
  };
  const api: TerminalTaskApi = {
    start: async (size) => {
      const reply = await call(
        runtime === null ? { workspace: root } : { runtime },
        "startInspectorShellTask",
        size
      );
      const { result } = reply;
      if (!isRecord(result) || result.success !== true || typeof result.taskId !== "string") {
        throw failure(result, uiText("app.errors.taskStart"));
      }
      runtime = reply.runtime;
      return { taskId: result.taskId };
    },
    read: async (taskId, offset, waitMs) => {
      const result = await send("readInspectorShellTask", { taskId, offset, waitMs });
      if (!isRecord(result) || result.success !== true) {
        throw failure(result, uiText("app.errors.taskRead"));
      }
      return {
        status: typeof result.status === "string" ? result.status : "error",
        output: typeof result.output === "string" ? result.output : "",
        exitCode: typeof result.exitCode === "number" ? result.exitCode : null,
        ...(typeof result.nextOffset === "number" ? { nextOffset: result.nextOffset } : {})
      };
    },
    // Raw key input: the runtime adds no newline.
    write: async (taskId, input, typed) => {
      const result = await send("writeInspectorShellTask", { taskId, input }, typed);
      return isRecord(result) && result.success === true;
    },
    kill: async (taskId) => {
      const result = await send("killInspectorShellTask", { taskId });
      if (!isRecord(result) || result.success !== true) {
        throw failure(result, uiText("app.errors.kill"));
      }
    },
    // The shell may have exited meanwhile; the terminal does not care.
    resize: async (taskId, cols, rows) => {
      await send("resizeInspectorShellTask", { taskId, cols, rows });
    }
  };
  return { ...api, pinned: () => runtime !== null };
}

function chatStoreCall(chatStore: ChatStore): TerminalCall {
  return async (_target, method, params) => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    return { runtime: "window", result: outcome.result };
  };
}

const stores = new WeakMap<ChatStore, TerminalTabStore>();

/** The app's one terminal tab store: it outlives every view that draws it. */
export function terminalTabsFor(chatStore: ChatStore): TerminalTabStore {
  let store = stores.get(chatStore);
  if (!store) {
    const call = desktopBridgeAvailable() ? invokeTerminalAction : chatStoreCall(chatStore);
    store = new TerminalTabStore((root) => terminalLane(call, root));
    stores.set(chatStore, store);
  }
  return store;
}
