/**
 * Native transport adapter: the production `TransportAdapter` for the Tauri
 * shell. It calls only the narrow commands registered in
 * `src-tauri/src/lib.rs`; the token and port never reach the webview.
 *
 * The Rust side owns authenticated HTTP + WebSocket and forwards ordered
 * events over a Tauri channel. Correlation IDs, response-ID matching, and
 * stale-callback rejection remain in `RuntimeClient`.
 */

import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  MokunSurfaceMode,
  IpcRequest,
  RuntimeConnectionInfo,
  RuntimeStreamEvent,
  RuntimeTransportLoss
} from "@mokun/runtime/ipc/browser";
import type { TransportAdapter } from "../runtime/runtime-client.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { activeUiLocale } from "../../i18n/ui-text.js";
import { readHostTimeZone } from "./host-time-zone.js";

/** Rust sends immutable event identity and loss notifications unchanged. */
type NativeStreamFrame =
  | ({ type: "event" } & RuntimeStreamEvent)
  | ({ type: "loss" } & RuntimeTransportLoss);

interface NativeExecuteResult {
  id?: string;
  result?: unknown;
  error?: { code: number; message: string };
}

/** True when the SPA is running inside the Tauri webview. */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function createTauriTransport(): TransportAdapter {
  let lastWorkspaceGrantId: string | undefined;
  return {
    initialSnapshotBarrier: true,
    async connect(
      workspaceRoot: string,
      surfaceMode: MokunSurfaceMode,
      onEvent: (event: RuntimeStreamEvent) => void,
      onLoss?: (loss: RuntimeTransportLoss) => void,
      options?: { workspaceGrantId?: string; workspaceLeaseId?: string }
    ): Promise<RuntimeConnectionInfo> {
      const channel = new Channel<NativeStreamFrame>();
      channel.onmessage = (frame) => {
        if (frame.type === "event") {
          const { type, ...event } = frame;
          void type;
          onEvent(event as RuntimeStreamEvent);
        } else {
          const { type, ...loss } = frame;
          void type;
          onLoss?.(loss as RuntimeTransportLoss);
        }
      };
      const workspaceGrantId =
        options?.workspaceGrantId && options.workspaceGrantId !== lastWorkspaceGrantId
          ? options.workspaceGrantId
          : undefined;
      const info = await invoke<RuntimeConnectionInfo>("connect_runtime", {
        workspaceRoot,
        surfaceMode,
        // The language this app draws its chrome in: the runtime resolves its
        // display text for it (contracts/ui-locale.json).
        uiLocale: activeUiLocale,
        // The zone schedules run in: known to the shell before the socket opens.
        timeZone: readHostTimeZone(),
        channel,
        ...(workspaceGrantId ? { workspaceGrantId } : {}),
        ...(options?.workspaceLeaseId ? { workspaceLeaseId: options.workspaceLeaseId } : {})
      });
      if (workspaceGrantId) lastWorkspaceGrantId = workspaceGrantId;
      return info;
    },

    async execute(
      connectionId: string,
      request: IpcRequest,
      options?: { signal?: AbortSignal; projectId?: string }
    ) {
      // Rust drops the HTTP request under this id; the pending call below then answers with a cancelled error.
      const cancel = (): void =>
        void invoke("cancel_runtime_action", { requestId: request.id }).catch(() => false);
      options?.signal?.addEventListener("abort", cancel, { once: true });
      try {
        const body = await invoke<NativeExecuteResult>("execute_runtime_action", {
          connectionId,
          request,
          // Rust resolves the id to the project's root; the renderer never names a path.
          ...(options?.projectId ? { projectId: options.projectId } : {})
        });
        return { ok: true as const, body };
      } catch (error) {
        return {
          ok: false as const,
          body: null,
          transportError: unknownErrorMessage(error)
        };
      } finally {
        options?.signal?.removeEventListener("abort", cancel);
      }
    },

    async disconnect(connectionId: string): Promise<void> {
      await invoke("disconnect_runtime", { connectionId });
    }
  };
}
