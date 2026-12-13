/**
 * HTTP+WS transport — speaks the runtime's public wire directly from a
 * browser context: actions via `POST /api/action` (x-mokun-token auth),
 * stream events via the WebSocket (`/ws`, header-token auth). This is the
 * same wire the Rust bridge mirrors inside the Tauri shell; it exists so the
 * SPA can run against a real `mokun gui run` backend in a plain browser for
 * development and E2E parity passes. It is NOT used inside the Tauri shell —
 * there the native transport owns the connection and the token never reaches
 * the webview.
 */

import { decodeStreamEvent } from "@mokun/runtime/ipc/browser";
import type { IpcRequest } from "@mokun/runtime/ipc/browser";
import type { TransportAdapter } from "../runtime/runtime-client.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export interface HttpWsTransportOptions {
  port: number;
  token: string;
  host?: string;
}

interface NativeExecuteResult {
  id?: string;
  result?: unknown;
  error?: { code: number; message: string };
}

export function createHttpWsTransport(options: HttpWsTransportOptions): TransportAdapter {
  const host = options.host ?? "127.0.0.1";
  const base = `http://${host}:${options.port}`;

  const connections = new Map<
    string,
    {
      ws: WebSocket;
      deliveryIndex: number;
    }
  >();
  let nextConnectionId = 1;

  // This transport has no native shell to do it: the browser harness reads the project's root
  // from the runtime's own listing, as Rust does inside the app (`project_addressing.rs`).
  async function addressProject(request: IpcRequest, projectId: string): Promise<IpcRequest> {
    const res = await fetch(`${base}/api/action`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mokun-token": options.token },
      body: JSON.stringify({ id: `${request.id}-project`, method: "listProjects" })
    });
    const body = (await res.json()) as { result?: { projects?: unknown } };
    const projects = Array.isArray(body.result?.projects) ? body.result.projects : [];
    const root = projects.find(
      (project): project is { id: string; workspaceRoot: string } =>
        typeof project === "object" &&
        project !== null &&
        (project as { id?: unknown }).id === projectId &&
        typeof (project as { workspaceRoot?: unknown }).workspaceRoot === "string"
    )?.workspaceRoot;
    if (!root) throw new Error(`project ${projectId} is not available`);
    return {
      ...request,
      params: {
        ...((request.params as Record<string, unknown> | undefined) ?? {}),
        workspaceRoot: root
      }
    };
  }

  return {
    initialSnapshotBarrier: true,
    async connect(workspaceRoot, surfaceMode, onEvent, onLoss) {
      // The wire's connect is informational for the real backend (the server
      // reads the workspace from its launch args); the SPA expects a stable
      // connection id plus instance identity for its readers.
      const infoRes = await fetch(`${base}/health`, {
        headers: { "x-mokun-token": options.token }
      });
      if (!infoRes.ok) throw new Error(`backend health failed (HTTP ${infoRes.status})`);
      const health = (await infoRes.json()) as Record<string, unknown>;
      const buildHash = typeof health.buildHash === "string" ? health.buildHash : "dev";

      const connectionId = `http-conn-${nextConnectionId++}`;
      // Browser WebSockets cannot set headers; the wire accepts the query
      // form when the server opts in (MOKUN_WS_QUERY_TOKEN=1, E2E runs).
      const ws = new WebSocket(
        `ws://${host}:${options.port}/?token=${encodeURIComponent(options.token)}`
      );
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("ws connect failed"));
        setTimeout(() => reject(new Error("ws connect timed out")), 5000);
      });
      connections.set(connectionId, {
        ws,
        deliveryIndex: 0
      });
      ws.onmessage = (message) => {
        const connection = connections.get(connectionId);
        if (!connection) return;
        try {
          const frame = JSON.parse(String(message.data)) as { type?: unknown; data?: unknown };
          if (frame.type === "pong") return;
          const event = decodeStreamEvent(connectionId, connection.deliveryIndex, frame);
          if (!event) {
            if (frame.type === "state" || frame.type === "statePatch") {
              onLoss?.({ connectionId, reason: "decode-error", detail: "invalid stream frame" });
            }
            return;
          }
          connection.deliveryIndex += 1;
          onEvent(event);
        } catch (error) {
          onLoss?.({
            connectionId,
            reason: "decode-error",
            detail: unknownErrorMessage(error)
          });
        }
      };
      ws.onclose = () => {
        if (connections.delete(connectionId)) {
          onLoss?.({ connectionId, reason: "socket-closed" });
        }
      };
      void workspaceRoot;
      void surfaceMode;
      return {
        connectionId,
        runtimeInstanceId: `rt-http-${options.port}`,
        buildHash,
        protocolVersion: 1,
        ownership: "owned"
      };
    },

    async execute(connectionId, request, call) {
      const connection = connections.get(connectionId);
      if (!connection) {
        return { ok: false as const, body: null, transportError: "connection closed" };
      }
      try {
        const sent = call?.projectId ? await addressProject(request, call.projectId) : request;
        const res = await fetch(`${base}/api/action`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-mokun-token": options.token },
          body: JSON.stringify(sent),
          ...(call?.signal ? { signal: call.signal } : {})
        });
        if (!res.ok) {
          return {
            ok: false as const,
            body: null,
            transportError: `HTTP ${res.status}`
          };
        }
        const body = (await res.json()) as NativeExecuteResult;
        return { ok: true as const, body };
      } catch (error) {
        return {
          ok: false as const,
          body: null,
          transportError: unknownErrorMessage(error)
        };
      }
    },

    async disconnect(connectionId) {
      const connection = connections.get(connectionId);
      if (connection) {
        connections.delete(connectionId);
        connection.ws.close();
      }
    }
  };
}
