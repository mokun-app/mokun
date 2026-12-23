/**
 * Transport-independent client facade (CONTRACTS.md).
 *
 * This is the single renderer-side connection owner. Native transports keep
 * connection identity and delivery indices; this class only buffers the
 * connect race, enforces the snapshot barrier, and owns bounded reconnect.
 */

import {
  classifyExecuteResult,
  decodeIpcResponse,
  type MokunSurfaceMode,
  type ExecuteOutcome,
  type IpcRequest,
  type IpcResponse,
  type RuntimeConnectionInfo,
  type RuntimeStreamEvent,
  type RuntimeTransportLoss
} from "@mokun/runtime/ipc/browser";
import {
  connectionTransition,
  INITIAL_CONNECTION_STORE,
  type ConnectionLifecycleState,
  type ConnectionStoreEvent,
  type ConnectionStoreSnapshot
} from "./runtime-connection-store.js";
import { buildIpcActionRequest } from "./ipc-action-request.js";
import { timeSession, timeSessionAsync } from "./session-timing.js";
import { unknownErrorMessage, toError } from "../../domain/unknown-error.js";

const SNAPSHOT_TIMEOUT_MS = 10_000;
const RECONNECT_BASE_DELAY_MS = 250;
const RECONNECT_MAX_DELAY_MS = 5_000;
const MAX_RECONNECT_ATTEMPTS = 6;
const MAX_BUFFERED_EVENTS = 1_024;

/**
 * The native transport's own bound on one action request
 * (`runtime_connection.rs` POST `/api/action`); past it the outcome of a send
 * that errored is settled one way or the other.
 * @provenance external
 */
export const ACTION_REQUEST_TIMEOUT_MS = 120_000;

/**
 * How long a pending (re)connect still counts as a normal start before the
 * chat says it is taking long (`application/derived/connection-notice.ts`).
 * It is the client's own bound for a runtime that answered but stays silent:
 * a connect still pending past it is no longer a hiccup. Failures do not wait
 * for it — they show at once.
 */
export const CONNECT_GRACE_MS = SNAPSHOT_TIMEOUT_MS;

export interface TransportAdapter {
  /** Native/ordered adapters must set this so connect waits for state. */
  readonly initialSnapshotBarrier?: boolean;
  connect(
    workspaceRoot: string,
    surfaceMode: MokunSurfaceMode,
    onEvent: (event: RuntimeStreamEvent) => void,
    onLoss?: (loss: RuntimeTransportLoss) => void,
    options?: { workspaceGrantId?: string; workspaceLeaseId?: string }
  ): Promise<RuntimeConnectionInfo>;
  /**
   * `options.projectId` names the chat project the call is about; the native side resolves it to the
   * project's root (never a path from here). Forwards the built envelope verbatim (absent fields are omitted, not `undefined`). An abort of
   * `options.signal` ends the request in flight: the runtime sees its caller give up and starts nothing new.
   */
  execute(
    connectionId: string,
    request: IpcRequest,
    options?: { signal?: AbortSignal; projectId?: string }
  ): Promise<{
    ok: boolean;
    body: unknown;
    transportError?: string;
  }>;
  disconnect(connectionId: string): Promise<void>;
}

export type ConnectionStatus =
  | { state: "idle" }
  | { state: "connecting" }
  | { state: "ready"; info: RuntimeConnectionInfo }
  | { state: "reconnecting"; previousConnectionId: string | null }
  | { state: "failed"; message: string }
  | { state: "incompatible"; message: string }
  | { state: "stopped" };

interface ConnectionAttempt {
  epoch: number;
  connectionId: string | null;
  info: RuntimeConnectionInfo | null;
  buffered: RuntimeStreamEvent[];
  snapshotSeen: boolean;
  failed: boolean;
  resolveSnapshot: () => void;
  rejectSnapshot: (error: Error) => void;
  snapshot: Promise<void>;
  rejectFailure: (error: Error) => void;
  failure: Promise<never>;
}

function errorMessage(error: unknown): string {
  return unknownErrorMessage(error);
}

function asError(error: unknown): Error {
  return toError(error);
}

function isSnapshotShape(event: RuntimeStreamEvent): boolean {
  if (event.kind !== "state" || typeof event.data !== "object" || event.data === null) {
    return false;
  }
  const runtimeInstanceId = (event.data as Record<string, unknown>).runtimeInstanceId;
  return typeof runtimeInstanceId === "string" && runtimeInstanceId.length > 0;
}

function isIncompatible(message: string): boolean {
  return message.toLowerCase().includes("protocol mismatch") || message.includes("build mismatch");
}

export class RuntimeClient {
  private status: ConnectionStatus = { state: "idle" };
  private lifecycle: ConnectionStoreSnapshot = INITIAL_CONNECTION_STORE;
  private activeConnectionId: string | null = null;
  private desired: {
    workspaceRoot: string;
    surfaceMode: MokunSurfaceMode;
    workspaceGrantId?: string;
    /** Durable native workspace lease — replayable on reconnect. */
    workspaceLeaseId?: string;
    onEvent: (event: RuntimeStreamEvent) => void;
  } | null = null;
  private epoch = 0;
  private attempt: ConnectionAttempt | null = null;
  private activeAttempt: ConnectionAttempt | null = null;
  private reconnectTask: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ends the pending backoff wait, so a cancelled reconnect settles and frees `reconnectTask`. */
  private endBackoff: (() => void) | null = null;
  private explicitStop = false;
  private readonly listeners = new Set<(status: ConnectionStatus) => void>();

  constructor(private readonly transport: TransportAdapter) {}

  connectionStatus(): ConnectionStatus {
    return this.status;
  }

  subscribe(listener: (status: ConnectionStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  async connect(
    workspaceRoot: string,
    surfaceMode: MokunSurfaceMode,
    onEvent: (event: RuntimeStreamEvent) => void,
    workspaceGrantId?: string,
    workspaceLeaseId?: string
  ): Promise<RuntimeConnectionInfo> {
    if (this.status.state === "connecting" || this.status.state === "reconnecting") {
      throw new Error("connect already in progress");
    }
    if (this.status.state === "ready") throw new Error("already connected");

    this.explicitStop = false;
    this.clearReconnectTimer();
    const epoch = ++this.epoch;
    this.desired = {
      workspaceRoot,
      surfaceMode,
      onEvent,
      ...(workspaceGrantId ? { workspaceGrantId } : {}),
      ...(workspaceLeaseId ? { workspaceLeaseId } : {})
    };
    this.transition({ type: "connectStarted" });
    try {
      return await this.startAttempt(epoch);
    } catch (error) {
      if (epoch !== this.epoch || this.explicitStop) throw error;
      const message = errorMessage(error);
      this.transition(
        isIncompatible(message)
          ? { type: "incompatible", message }
          : { type: "connectFailed", message }
      );
      throw error;
    }
  }

  /**
   * `options.sessionId` is the chat the caller displays; the envelope carries
   * it only for session-scoped methods (`ipc-action-request.ts`).
   */
  async execute(
    method: string,
    params?: unknown,
    options?: {
      signal?: AbortSignal;
      requestId?: string;
      sessionId?: string | null;
      /** The chat project the call names (`TransportAdapter.execute`). */
      projectId?: string;
    }
  ): Promise<ExecuteOutcome> {
    if (this.status.state !== "ready" || this.activeConnectionId === null) {
      throw new Error("not connected");
    }
    options?.signal?.throwIfAborted();
    const id = options?.requestId ?? defaultRequestId();
    const connectionId = this.activeConnectionId;
    const requestEpoch = this.epoch;
    const raw = await timeSessionAsync("rpc", () =>
      this.transport.execute(
        connectionId,
        buildIpcActionRequest(id, method, params, options?.sessionId),
        options?.signal || options?.projectId
          ? {
              ...(options.signal ? { signal: options.signal } : {}),
              ...(options.projectId ? { projectId: options.projectId } : {})
            }
          : undefined
      )
    );
    if (requestEpoch !== this.epoch || this.activeConnectionId !== connectionId) {
      return {
        kind: "transportError",
        id,
        message: "connection changed while request was pending"
      };
    }
    if (!raw.ok) {
      return { kind: "transportError", id, message: raw.transportError ?? "transport failed" };
    }
    const decoded: IpcResponse | null = decodeIpcResponse(raw.body);
    if (!decoded) {
      return { kind: "transportError", id, message: "malformed response envelope" };
    }
    if (decoded.id !== id) {
      return { kind: "transportError", id, message: "response id mismatch" };
    }
    return classifyExecuteResult(decoded);
  }

  reportStreamInvalidation(connectionId: string, reason: string): void {
    if (this.activeConnectionId !== null && this.activeConnectionId !== connectionId) return;
    const attempt = this.attempt?.connectionId === connectionId ? this.attempt : undefined;
    this.handleLoss({ connectionId, reason: "connection-error", detail: reason }, attempt);
  }

  async disconnect(): Promise<void> {
    this.explicitStop = true;
    ++this.epoch;
    this.clearReconnectTimer();
    this.attempt?.rejectFailure(new Error("connection stopped"));
    this.attempt = null;
    this.activeAttempt = null;
    const id = this.activeConnectionId;
    this.activeConnectionId = null;
    this.desired = null;
    this.transition({ type: "disconnected", connectionId: id ?? "" });
    if (id !== null) await this.transport.disconnect(id);
  }

  private async startAttempt(epoch: number): Promise<RuntimeConnectionInfo> {
    const desired = this.desired;
    if (!desired) throw new Error("connection stopped");
    const attempt = this.createAttempt(epoch);
    this.attempt = attempt;
    const connectPromise = this.transport.connect(
      desired.workspaceRoot,
      desired.surfaceMode,
      (event) => this.receiveEvent(attempt, event),
      (loss) => this.handleLoss(loss, attempt),
      // Reconnect replays the durable lease, never the one-shot grant — the
      // grant is consumed by the first native connect.
      desired.workspaceLeaseId || desired.workspaceGrantId
        ? {
            ...(desired.workspaceLeaseId ? { workspaceLeaseId: desired.workspaceLeaseId } : {}),
            ...(!desired.workspaceLeaseId && desired.workspaceGrantId
              ? { workspaceGrantId: desired.workspaceGrantId }
              : {})
          }
        : undefined
    );
    void connectPromise.then(
      (info) => {
        if (this.isCurrent(epoch) && this.attempt === attempt) return;
        void this.transport.disconnect(info.connectionId).catch(() => {});
      },
      () => {}
    );

    let info: RuntimeConnectionInfo;
    try {
      info = await Promise.race([connectPromise, attempt.failure]);
    } catch (error) {
      this.failAttempt(attempt, error);
      throw error;
    }
    if (!this.isCurrent(epoch) || this.attempt !== attempt) {
      void this.transport.disconnect(info.connectionId).catch(() => {});
      throw new Error("connection stopped");
    }
    attempt.info = info;
    if (attempt.connectionId !== null && attempt.connectionId !== info.connectionId) {
      const error = new Error("connection identity changed during connect");
      this.failAttempt(attempt, error);
      throw error;
    }

    try {
      this.drainBuffered(attempt);
      if (this.transport.initialSnapshotBarrier !== true) {
        this.adopt(attempt);
        return info;
      }
      await Promise.race([attempt.snapshot, attempt.failure, this.timeoutSnapshot(attempt)]);
    } catch (error) {
      this.failAttempt(attempt, error);
      throw error;
    }
    if (!this.isCurrent(epoch) || this.attempt !== attempt) throw new Error("connection stopped");
    this.adopt(attempt);
    return info;
  }

  private createAttempt(epoch: number): ConnectionAttempt {
    let resolveSnapshot!: () => void;
    let rejectSnapshot!: (error: Error) => void;
    let rejectFailure!: (error: Error) => void;
    const snapshot = new Promise<void>((resolve, reject) => {
      resolveSnapshot = resolve;
      rejectSnapshot = reject;
    });
    const failure = new Promise<never>((_, reject) => {
      rejectFailure = reject;
    });
    void snapshot.catch(() => {});
    void failure.catch(() => {});
    return {
      epoch,
      connectionId: null,
      info: null,
      buffered: [],
      snapshotSeen: false,
      failed: false,
      resolveSnapshot,
      rejectSnapshot,
      snapshot,
      rejectFailure,
      failure
    };
  }

  private timeoutSnapshot(attempt: ConnectionAttempt): Promise<never> {
    return new Promise((_, reject) => {
      const timer = setTimeout(() => {
        const error = new Error("initial runtime snapshot timed out");
        this.failAttempt(attempt, error);
        reject(error);
      }, SNAPSHOT_TIMEOUT_MS);
      attempt.snapshot.finally(() => clearTimeout(timer)).catch(() => {});
    });
  }

  private receiveEvent(attempt: ConnectionAttempt, event: RuntimeStreamEvent): void {
    if (
      !this.isCurrent(attempt.epoch) ||
      (this.attempt !== attempt && this.activeAttempt !== attempt)
    ) {
      return;
    }
    if (this.activeConnectionId !== null && event.connectionId !== this.activeConnectionId) return;
    if (attempt.connectionId === null) attempt.connectionId = event.connectionId;
    if (attempt.connectionId !== event.connectionId) {
      this.failAttempt(attempt, new Error("event connection identity mismatch"));
      return;
    }
    if (!attempt.snapshotSeen && event.kind !== "state") {
      this.failAttempt(attempt, new Error("initial runtime snapshot barrier was violated"));
      return;
    }
    if (attempt.info === null) {
      if (attempt.buffered.length >= MAX_BUFFERED_EVENTS) {
        this.failAttempt(attempt, new Error("runtime event queue overflow"));
        return;
      }
      attempt.buffered.push(event);
      return;
    }
    this.applyEvent(attempt, event);
  }

  private drainBuffered(attempt: ConnectionAttempt): void {
    const pending = attempt.buffered;
    attempt.buffered = [];
    for (const event of pending) {
      if (attempt.failed) return;
      this.applyEvent(attempt, event);
    }
  }

  private applyEvent(attempt: ConnectionAttempt, event: RuntimeStreamEvent): void {
    if (!attempt.snapshotSeen) {
      if (!isSnapshotShape(event)) {
        this.failAttempt(attempt, new Error("malformed initial runtime snapshot"));
        return;
      }
      attempt.snapshotSeen = true;
    }
    timeSession("state.apply", () => this.desired?.onEvent(event));
    if (event.kind === "state" && attempt.snapshotSeen) attempt.resolveSnapshot();
  }

  private handleLoss(loss: RuntimeTransportLoss, attempt?: ConnectionAttempt): void {
    if (
      attempt &&
      (!this.isCurrent(attempt.epoch) ||
        (this.attempt !== attempt && this.activeAttempt !== attempt))
    ) {
      return;
    }
    if (this.activeConnectionId !== null && loss.connectionId !== this.activeConnectionId) return;
    if (attempt && this.attempt === attempt) {
      const error = new Error(
        `runtime transport lost: ${loss.reason}${loss.detail ? ` (${loss.detail})` : ""}`
      );
      this.failAttempt(attempt, error);
      return;
    }
    this.beginReconnect(loss);
  }

  private beginReconnect(loss: RuntimeTransportLoss): void {
    if (this.explicitStop || this.reconnectTask !== null || this.desired === null) return;
    const previousConnectionId = this.activeConnectionId;
    if (previousConnectionId !== null && loss.connectionId !== previousConnectionId) return;
    if (previousConnectionId !== null) {
      void this.transport.disconnect(previousConnectionId).catch(() => {});
    }
    this.activeConnectionId = null;
    this.activeAttempt = null;
    this.transition({
      type: "transportLost",
      connectionId: previousConnectionId ?? loss.connectionId,
      reason: `${loss.reason}${loss.detail ? `: ${loss.detail}` : ""}`
    });
    this.transition({ type: "reconnectRequested" });
    const epoch = this.epoch;
    this.reconnectTask = this.runReconnect(epoch, loss).finally(() => {
      this.reconnectTask = null;
    });
  }

  /**
   * Bounded backoff. A failed attempt with attempts left stays `reconnecting`
   * — `failed` means the client gave up, so the chat can offer Retry the
   * moment it appears without flickering through the backoff.
   */
  private async runReconnect(epoch: number, loss: RuntimeTransportLoss): Promise<void> {
    let lastMessage: string | null = null;
    for (let attemptNumber = 0; attemptNumber < MAX_RECONNECT_ATTEMPTS; attemptNumber += 1) {
      const delay = Math.min(RECONNECT_MAX_DELAY_MS, RECONNECT_BASE_DELAY_MS * 2 ** attemptNumber);
      await new Promise<void>((resolve) => {
        this.endBackoff = resolve;
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          resolve();
        }, delay);
      });
      if (!this.isCurrent(epoch) || this.explicitStop) return;
      this.transition({ type: "reconnectRequested" });
      try {
        await this.startAttempt(epoch);
        return;
      } catch (error) {
        if (!this.isCurrent(epoch) || this.explicitStop) return;
        const message = errorMessage(error);
        if (isIncompatible(message)) {
          this.transition({ type: "incompatible", message });
          return;
        }
        lastMessage = message;
      }
    }
    if (this.isCurrent(epoch) && !this.explicitStop) {
      this.transition({
        type: "connectFailed",
        message: `runtime reconnect failed after ${MAX_RECONNECT_ATTEMPTS} attempts (${loss.reason})${lastMessage ? `: ${lastMessage}` : ""}`
      });
    }
  }

  private adopt(attempt: ConnectionAttempt): void {
    if (!attempt.info) throw new Error("missing connection info");
    this.attempt = null;
    this.activeAttempt = attempt;
    this.activeConnectionId = attempt.info.connectionId;
    this.transition({ type: "connected", info: attempt.info });
  }

  private failAttempt(attempt: ConnectionAttempt, error: unknown): void {
    if (attempt.failed) return;
    attempt.failed = true;
    const failure = asError(error);
    attempt.rejectFailure(failure);
    attempt.rejectSnapshot(failure);
  }

  private isCurrent(epoch: number): boolean {
    return epoch === this.epoch && !this.explicitStop;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.endBackoff?.();
    this.endBackoff = null;
  }

  private transition(event: ConnectionStoreEvent): void {
    this.lifecycle = connectionTransition(this.lifecycle, event);
    this.status = projectStatus(this.lifecycle.lifecycle);
    for (const listener of this.listeners) listener(this.status);
  }
}

function projectStatus(lifecycle: ConnectionLifecycleState): ConnectionStatus {
  switch (lifecycle.state) {
    case "idle":
      return { state: "idle" };
    case "connecting":
      return { state: "connecting" };
    case "ready":
      return { state: "ready", info: lifecycle.info };
    case "degraded":
      return { state: "reconnecting", previousConnectionId: lifecycle.info.connectionId };
    case "reconnecting":
      return lifecycle.previousConnectionId === null
        ? { state: "reconnecting", previousConnectionId: null }
        : { state: "reconnecting", previousConnectionId: lifecycle.previousConnectionId };
    case "failed":
      return { state: "failed", message: lifecycle.message };
    case "incompatible":
      return { state: "incompatible", message: lifecycle.message };
    case "stopped":
      return { state: "stopped" };
  }
}

let requestCounter = 0;

export function defaultRequestId(): string {
  requestCounter += 1;
  return `tauri-${Date.now().toString(36)}-${requestCounter}`;
}
