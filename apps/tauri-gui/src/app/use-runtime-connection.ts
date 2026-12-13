/**
 * The app's runtime connection lifecycle: connect for the current surface /
 * workspace, load sessions and projects once ready, disconnect on change or
 * unmount. `retryConnection` re-runs the same boot — the one entry point for
 * the chat's Retry (a failed first connect, a stopped runtime, or a client
 * whose bounded reconnect gave up). Extracted from `use-app-commands.ts`.
 *
 * Chat: one chat runtime serves every chat project. It runs in the
 * shared Chat Workspace and stays connected; a different project is an
 * `openChatProject` call on the live connection, never a reconnect. Only a
 * runtime that cannot (an older build) is restarted in the project's folder.
 */

import { useCallback, useEffect, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import { isRecord } from "../domain/is-record.js";

export interface RuntimeConnectionTarget {
  surface: MokunSurfaceMode;
  workspaceRoot: string;
  /** Chat surface: the project the runtime should serve (an open design or the Chat tab's); null keeps it. */
  chatProject: { id: string; root: string } | null;
  workspaceGrantId?: string | undefined;
  workspaceLeaseId?: string | undefined;
  /** The live connection: every new one (a reconnect) is asked to serve the project again. */
  connectionId: string | null;
}

export function useRuntimeConnection(
  chatStore: ChatStore,
  target: RuntimeConnectionTarget,
  onConnected: () => Promise<void>
): { retryConnection: () => void } {
  const { surface, workspaceRoot, chatProject, workspaceGrantId, workspaceLeaseId, connectionId } =
    target;
  const [attempt, setAttempt] = useState(0);
  const retryConnection = useCallback((): void => setAttempt((value) => value + 1), []);
  // Chat: "" = the shared Chat Workspace (Rust resolves it). A project folder
  // only when the runtime could not switch by IPC (the restart fallback).
  const [chatRestartRoot, setChatRestartRoot] = useState("");
  // The code workspace never reconnects the chat runtime.
  const codeRoot = surface === "chat" ? "" : workspaceRoot;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Chat runs in the shared Chat Workspace and serves projects by IPC.
        // The durable native lease authorizes the workspace; the root string
        // is display-only and stays out of the native connect.
        await chatStore.connect(
          surface === "chat" ? chatRestartRoot : workspaceLeaseId ? "" : codeRoot,
          surface,
          surface === "chat" ? undefined : workspaceGrantId,
          surface === "chat" ? undefined : workspaceLeaseId
        );
      } catch {
        return;
      }
      if (!cancelled) await onConnected();
    })();
    return () => {
      cancelled = true;
      void chatStore.disconnect();
    };
  }, [
    chatStore,
    codeRoot,
    workspaceGrantId,
    workspaceLeaseId,
    surface,
    chatRestartRoot,
    onConnected,
    attempt
  ]);

  // Serve the chat project on the live connection (idempotent runtime-side).
  const projectId = chatProject?.id ?? null;
  const projectRoot = chatProject?.root ?? "";
  useEffect(() => {
    if (surface !== "chat" || !connectionId || !projectId) return;
    let cancelled = false;
    void chatStore.executeRaw("openChatProject", { projectId }).then(async (outcome) => {
      if (cancelled) return;
      if (outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true) {
        // Sessions and projects of the project now on screen.
        await onConnected();
        return;
      }
      // A runtime that cannot switch (an older build): restart it in the
      // project's folder.
      setChatRestartRoot(projectRoot);
    });
    return () => {
      cancelled = true;
    };
  }, [chatStore, surface, connectionId, projectId, projectRoot, onConnected]);

  return { retryConnection };
}
