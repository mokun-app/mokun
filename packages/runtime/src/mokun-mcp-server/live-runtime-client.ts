/**
 * Client of a RUNNING Mokun runtime's IPC (`ipc/ipc-server.ts`): the same
 * authenticated HTTP API the Mac, Companion and Tauri clients use. Found
 * through the runtime's lease (`packages/runtime/src/platform/lockfile.ts`, 0600 file
 * with port + token); the token stays inside this client — it is sent as the
 * `X-Mokun-Token` header and never appears in a result or an error message.
 */
import { randomUUID } from "node:crypto";

import type { SessionActivity } from "../agent/session/session-activity.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** One live runtime as its lease describes it. */
export interface LiveRuntimeEndpoint {
  port: number;
  /** IPC shared secret — header only, never echoed. */
  token: string;
  /** Lease mode: `chat` / `code` (companion leases are not offered). */
  mode?: string;
  /** Hash of the runtime's workspace (lease key). */
  workspaceHash?: string;
}

/** What one `GET /api/state` says about the runtime's conversations. */
export interface LiveRuntimeStateView {
  focusedSessionId: string | null;
  workspaceRoot: string | null;
  sessionActivity: Record<string, SessionActivity>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_TIMEOUT_MS = 10_000;

export class LiveRuntimeClient {
  readonly mode: string | undefined;
  readonly workspaceHash: string | undefined;
  private readonly baseUrl: string;

  constructor(
    private readonly endpoint: LiveRuntimeEndpoint,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS
  ) {
    this.baseUrl = `http://127.0.0.1:${endpoint.port}`;
    this.mode = endpoint.mode;
    this.workspaceHash = endpoint.workspaceHash;
  }

  /** `POST /api/action` — `sessionId` is the envelope conversation (session-scoped methods). */
  async action<T = unknown>(method: string, params?: unknown, sessionId?: string): Promise<T> {
    const response = await this.request("/api/action", {
      method: "POST",
      body: JSON.stringify({
        id: randomUUID(),
        method,
        ...(params !== undefined ? { params } : {}),
        ...(sessionId ? { sessionId } : {})
      })
    });
    const body: unknown = await response.json().catch((error: unknown) => {
      noteSuppressedError("live-runtime-client.action", error, "probe");
      return null;
    });
    if (isRecord(body) && isRecord(body.error)) {
      const message = typeof body.error.message === "string" ? body.error.message : "IPC error";
      throw new Error(`Mokun ${method}: ${message.replace(/^Error: /, "")}`);
    }
    if (!response.ok || !isRecord(body)) {
      throw new Error(`Mokun ${method}: HTTP ${response.status}`);
    }
    return body.result as T;
  }

  /**
   * The runtime's focused chat, workspace and every live chat's status. An
   * incognito chat is left out: nothing of it goes to another program.
   */
  async state(): Promise<LiveRuntimeStateView> {
    const response = await this.request("/api/state", { method: "GET" });
    if (!response.ok) throw new Error(`Mokun state: HTTP ${response.status}`);
    const body: unknown = await response.json();
    const state = isRecord(body) ? body : {};
    const activity = isRecord(state.sessionActivity) ? { ...state.sessionActivity } : {};
    const focused = typeof state.sessionId === "string" ? state.sessionId : null;
    const incognito = state.incognito === true;
    if (incognito && focused) delete activity[focused];
    return {
      focusedSessionId: incognito ? null : focused,
      workspaceRoot: typeof state.workspaceRoot === "string" ? state.workspaceRoot : null,
      sessionActivity: activity as Record<string, SessionActivity>
    };
  }

  private async request(pathname: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(`${this.baseUrl}${pathname}`, {
        ...init,
        headers: { "Content-Type": "application/json", "X-Mokun-Token": this.endpoint.token },
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (error) {
      // Undici errors can carry the request; keep only the kind of failure.
      const reason = error instanceof Error && error.name ? error.name : "network error";
      throw new Error(`Mokun runtime on port ${this.endpoint.port} did not answer (${reason})`);
    }
  }
}
