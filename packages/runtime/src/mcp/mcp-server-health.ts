/**
 * Per-MCP-server circuit breaker. One dead Workflow/Jira server must not
 * thrash the agent for an hour — after a short failure window we open the
 * circuit, strip that server's tools, and tell the model to stop calling it.
 */

import { signInReasonOf } from "./mcp-tool-bridge-helpers.js";
import type { McpSignInReason } from "../provider/oauth/oauth-provider.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type McpServerHealthState = "healthy" | "degraded" | "open";

export interface McpServerHealthSnapshot {
  serverId: string;
  state: McpServerHealthState;
  consecutiveFailures: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  lastError: string | null;
  openedAt: number | null;
}

export interface McpServerHealthOptions {
  /** Failures in a row before the circuit opens. */
  openAfterFailures?: number;
  /** How long an open circuit stays closed to new calls (ms). */
  cooldownMs?: number;
}

const DEFAULT_OPEN_AFTER = 3; // @provenance design circuit-breaker default: failures in a row before it opens
const DEFAULT_COOLDOWN_MS = 60_000; // @provenance design circuit-breaker default: how long an open circuit refuses calls

export class McpServerHealth {
  private readonly openAfterFailures: number;
  private readonly cooldownMs: number;
  private readonly servers = new Map<string, McpServerHealthSnapshot>();
  private readonly awaitingAuthorization = new Map<string, McpSignInReason | undefined>();
  private readonly awaitingTrust = new Set<string>();

  constructor(options: McpServerHealthOptions = {}) {
    this.openAfterFailures = options.openAfterFailures ?? DEFAULT_OPEN_AFTER;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  }

  getSnapshot(serverId: string): McpServerHealthSnapshot {
    return this.ensure(serverId);
  }

  listUnavailable(): string[] {
    return [...this.servers.keys()].filter((id) => !this.isAvailable(id)).sort();
  }

  listOpen(): string[] {
    return [...this.servers.keys()].filter((id) => this.resolveState(id) === "open").sort();
  }

  isAvailable(serverId: string): boolean {
    return this.resolveState(serverId) !== "open";
  }

  /**
   * Record a successful call/list. Closes an open circuit immediately so a
   * recovered server becomes usable without waiting out the full cooldown.
   */
  recordSuccess(serverId: string): void {
    const snap = this.ensure(serverId);
    snap.state = "healthy";
    snap.consecutiveFailures = 0;
    snap.lastSuccessAt = Date.now();
    snap.lastError = null;
    snap.openedAt = null;
    this.awaitingAuthorization.delete(serverId);
    this.awaitingTrust.delete(serverId);
  }

  /**
   * Record a failed connect/list/call. Returns whether this failure opened
   * (or re-opened) the circuit so callers can strip tools / notify the model.
   */
  recordFailure(serverId: string, error: string): { opened: boolean } {
    const snap = this.ensure(serverId);
    snap.consecutiveFailures += 1;
    snap.lastFailureAt = Date.now();
    snap.lastError = error.slice(0, 400);
    const wasOpen = snap.state === "open";
    if (snap.consecutiveFailures >= this.openAfterFailures) {
      snap.state = "open";
      if (!wasOpen) snap.openedAt = Date.now();
      return { opened: !wasOpen };
    }
    snap.state = "degraded";
    return { opened: false };
  }

  /** Mark a server that never connected as open (one-shot, no failure streak). */
  markUnreachable(serverId: string, error: string): void {
    const snap = this.ensure(serverId);
    snap.state = "open";
    snap.consecutiveFailures = Math.max(snap.consecutiveFailures, this.openAfterFailures);
    snap.lastFailureAt = Date.now();
    snap.lastError = error.slice(0, 400);
    snap.openedAt = snap.openedAt ?? Date.now();
  }

  /**
   * A repo server the user has not approved yet: unavailable like an open
   * circuit, but with no cooldown — it only leaves this state when a reload
   * finds it trusted or blocked (every reload resets the tracker).
   */
  markAwaitingTrust(serverId: string): void {
    const snap = this.ensure(serverId);
    snap.state = "open";
    snap.openedAt = null;
    snap.lastError = "waiting for the user to approve this project server (Connectors page)";
    this.awaitingTrust.add(serverId);
  }

  /**
   * A server whose sign-in the user left unfinished in the browser:
   * unavailable without a cooldown, and never reconnected automatically —
   * only a reload the user starts (every reload resets the tracker) asks again.
   */
  markAwaitingAuthorization(serverId: string, error: string, cause?: unknown): void {
    const snap = this.ensure(serverId);
    snap.state = "open";
    snap.openedAt = null;
    snap.lastFailureAt = Date.now();
    snap.lastError = `${error.slice(0, 300)} — waiting for the user to sign in again`;
    this.awaitingAuthorization.set(serverId, signInReasonOf(cause));
  }

  /** Unavailable servers that broke on their own, with the last error — not those waiting for the user. */
  listFailures(): Array<{ serverId: string; error: string }> {
    // The failure streak, not the circuit: once the cooldown half-opens it, a server
    // that never connected is still broken until a success clears the streak.
    return [...this.servers.keys()]
      .filter((id) => this.ensure(id).consecutiveFailures > 0)
      .sort()
      .filter((id) => !this.awaitingTrust.has(id) && !this.awaitingAuthorization.has(id))
      .map((serverId) => ({ serverId, error: this.ensure(serverId).lastError ?? "" }));
  }

  /** Servers waiting for the user to finish an authorization (`markAwaitingAuthorization`). */
  listAwaitingAuthorization(): string[] {
    return [...this.awaitingAuthorization.keys()].sort();
  }

  /** Why a server waits for a sign-in; undefined when it does not (or the cause is unknown). */
  signInReason(serverId: string): McpSignInReason | undefined {
    return this.awaitingAuthorization.get(serverId);
  }

  reset(serverId?: string): void {
    if (serverId) {
      this.servers.delete(serverId);
      this.awaitingAuthorization.delete(serverId);
      this.awaitingTrust.delete(serverId);
      return;
    }
    this.servers.clear();
    this.awaitingAuthorization.clear();
    this.awaitingTrust.clear();
  }

  private resolveState(serverId: string): McpServerHealthState {
    const snap = this.ensure(serverId);
    if (snap.state !== "open" || snap.openedAt == null) return snap.state;
    if (Date.now() - snap.openedAt >= this.cooldownMs) {
      // Half-open: allow one probe. Keep consecutiveFailures so another failure
      // re-opens immediately.
      snap.state = "degraded";
      snap.openedAt = null;
      return "degraded";
    }
    return "open";
  }

  private ensure(serverId: string): McpServerHealthSnapshot {
    let snap = this.servers.get(serverId);
    if (!snap) {
      snap = {
        serverId,
        state: "healthy",
        consecutiveFailures: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        lastError: null,
        openedAt: null
      };
      this.servers.set(serverId, snap);
    }
    return snap;
  }
}

/** The `code` of the payload a call gets while its server's circuit is open (`formatMcpCircuitOpenError`). */
export const MCP_SERVER_DOWN_CODE = "mcp_server_down";

/**
 * An MCP tool call that never reached a working server: the call threw (connect,
 * transport and deadline failures all throw; a server's own `isError` answer is
 * returned) or its circuit is open. Decided from those facts, never from the
 * words of the output.
 */
export function isMcpInfrastructureError(
  result: { content: string; threw?: true },
  toolName: string
): boolean {
  if (!toolName.startsWith("mcp_")) return false;
  if (result.threw === true) return true;
  // Only a JSON object can be the circuit-open payload; ordinary text is not parsed.
  if (!result.content.trimStart().startsWith("{")) return false;
  try {
    const parsed: unknown = JSON.parse(result.content);
    return isRecord(parsed) && parsed.code === MCP_SERVER_DOWN_CODE;
  } catch (error) {
    noteSuppressedError("mcp-server-health.isInfrastructureError", error, "probe");
    return false;
  }
}
