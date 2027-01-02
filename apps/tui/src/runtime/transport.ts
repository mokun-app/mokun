/** The runtime's public wire from Node: actions over HTTP, state over a WebSocket, header auth. */

import { decodeStreamEvent } from "@mokun/runtime/ipc/browser";
import { WebSocket } from "undici";

import type { TransportAdapter } from "../../../tauri-gui/src/infrastructure/runtime/runtime-client.js";

import { readRunning } from "./health.js";

export interface RuntimeEndpoint {
  port: number;
  token: string;
}

function headersOf(endpoint: RuntimeEndpoint, locale: string, view: string | null) {
  return {
    "x-mokun-token": endpoint.token,
    "x-mokun-ui-locale": locale,
    ...(view ? { "x-mokun-view": view } : {})
  };
}

/** The `/health` answer, or why there is none. */
async function healthOf(
  endpoint: RuntimeEndpoint,
  headers: Record<string, string>
): Promise<Record<string, unknown>> {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}/health`, { headers });
  if (!response.ok) throw new Error(`runtime health check failed (HTTP ${response.status})`);
  return (await response.json()) as Record<string, unknown>;
}

/**
 * The runtime in use. `reach` asks it for its health and, when it is gone or ending, looks a
 * runtime up again (`rediscover`, which runs `runtime ensure`).
 */
function runtimeLink(
  first: RuntimeEndpoint,
  locale: string,
  view: string | null,
  rediscover: (() => Promise<RuntimeEndpoint>) | undefined
) {
  const at = (endpoint: RuntimeEndpoint) => ({
    endpoint,
    base: `127.0.0.1:${endpoint.port}`,
    headers: headersOf(endpoint, locale, view)
  });
  let current = at(first);
  return {
    current: () => current,
    async reach(): Promise<Record<string, unknown>> {
      try {
        return await healthOf(current.endpoint, current.headers);
      } catch (error) {
        if (!rediscover) throw error;
        current = at(await rediscover());
        return healthOf(current.endpoint, current.headers);
      }
    }
  };
}

export interface NodeTransport extends TransportAdapter {
  /** What runs in the runtime in use; asking starts none. */
  running(): Promise<string[]>;
}

/** `view` is this process's own id; null for a runtime without per-view focus. */
export function createNodeTransport(
  first: RuntimeEndpoint,
  locale: string,
  view: string | null = null,
  rediscover?: () => Promise<RuntimeEndpoint>
): NodeTransport {
  const link = runtimeLink(first, locale, view, rediscover);
  const sockets = new Map<string, WebSocket>();
  let next = 1;

  return {
    initialSnapshotBarrier: true,
    running: async () => {
      const { endpoint, headers } = link.current();
      return readRunning(await healthOf(endpoint, headers));
    },
    async connect(_workspaceRoot, _surfaceMode, onEvent, onLoss) {
      const health = await link.reach();
      const { endpoint, base, headers } = link.current();
      const connectionId = `tui-${next++}`;
      const socket = new WebSocket(`ws://${base}/`, { headers });
      sockets.set(connectionId, socket);
      let delivery = 0;
      socket.addEventListener("message", (message) => {
        const frame = JSON.parse(String(message.data)) as { type?: string; data?: unknown };
        if (frame.type === "pong") return;
        const event = decodeStreamEvent(connectionId, delivery, frame);
        if (!event) {
          if (frame.type === "state" || frame.type === "statePatch") {
            onLoss?.({ connectionId, reason: "decode-error", detail: "invalid stream frame" });
          }
          return;
        }
        delivery += 1;
        onEvent(event);
      });
      socket.addEventListener("close", () => {
        if (sockets.delete(connectionId)) onLoss?.({ connectionId, reason: "socket-closed" });
      });
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", () => reject(new Error("websocket failed")), {
          once: true
        });
      });
      return {
        connectionId,
        runtimeInstanceId: `rt-${endpoint.port}`,
        buildHash: typeof health.buildHash === "string" ? health.buildHash : "dev",
        protocolVersion: 1,
        ownership: "owned"
      };
    },

    async execute(_connectionId, request, call) {
      const { base, headers } = link.current();
      try {
        const response = await fetch(`http://${base}/api/action`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(request),
          ...(call?.signal ? { signal: call.signal } : {})
        });
        const body = (await response.json()) as unknown;
        return { ok: true as const, body };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { ok: false as const, body: null, transportError: reason };
      }
    },

    async disconnect(connectionId) {
      const socket = sockets.get(connectionId);
      sockets.delete(connectionId);
      socket?.close();
    }
  };
}
