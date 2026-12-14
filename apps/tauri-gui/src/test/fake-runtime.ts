/**
 * Deterministic fake runtime for browser-mode development and tests.
 *
 * Implements `TransportAdapter` with a programmable action responder table and
 * a scriptable event emitter. It is intentionally dumb: no agent decisions,
 * no auto-sequencing — tests script exact snapshot/patch series (G2 replay
 * evidence) and assert what the client derived. Production traffic flows
 * through the Rust native bridge, never this file (test-only module).
 */

import type {
  IpcRequest,
  RuntimeConnectionInfo,
  RuntimeStreamEvent,
  RuntimeStreamEventKind,
  RuntimeTransportLoss
} from "@mokun/runtime/ipc/browser";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";

export interface RecordedAction {
  connectionId: string;
  id: string;
  method: string;
  params: unknown;
  /** Envelope `sessionId` (session-scoped methods only). */
  sessionId?: string;
}

type Responder = (params: unknown) => { ok: boolean; body: unknown };

export class FakeTransport implements TransportAdapter {
  readonly actions: RecordedAction[] = [];
  private readonly responders = new Map<string, Responder>();
  readonly initialSnapshotBarrier = false;
  private emitter: ((event: RuntimeStreamEvent) => void) | null = null;
  private lossEmitter: ((loss: RuntimeTransportLoss) => void) | null = null;
  private readonly connectionId: string;
  private deliveryIndex = 0;

  get connected(): boolean {
    return this.emitter !== null;
  }

  constructor(connectionId = "fake-conn-1") {
    this.connectionId = connectionId;
    this.respondOk("sendMessage", () => ({ success: true }));
    this.respondOk("cancel", () => ({ success: true }));
    this.respondOk("clearComposerQueue", () => ({ success: true }));
    this.respondOk("updateComposerQueue", () => ({ success: true }));
    this.respondOk("steerComposerQueue", () => ({ success: true }));
    this.respondOk("setApprovalMode", () => ({ success: true }));
    this.respondOk("resolvePlanApproval", () => ({ success: true, queued: false }));
  }

  /** Program the `result` for an action method (replaces any prior responder). */
  respondOk(method: string, result: (params: unknown) => unknown): void {
    this.responders.set(method, (params) => ({
      ok: true,
      body: { id: "pending", result: result(params) }
    }));
  }

  /** Program a transport-level failure for a method. */
  respondTransportError(method: string, message: string): void {
    this.responders.set(method, () => ({ ok: false, body: { transportError: message } }));
  }

  async connect(
    _workspaceRoot: string,
    _surfaceMode: "code" | "chat",
    onEvent: (event: RuntimeStreamEvent) => void,
    onLoss?: (loss: RuntimeTransportLoss) => void
  ): Promise<RuntimeConnectionInfo> {
    this.emitter = onEvent;
    this.lossEmitter = onLoss ?? null;
    this.deliveryIndex = 0;
    return {
      connectionId: this.connectionId,
      runtimeInstanceId: "rt-fake",
      buildHash: "fake-build",
      protocolVersion: 1,
      ownership: "owned"
    };
  }

  async execute(
    connectionId: string,
    request: IpcRequest
  ): Promise<{ ok: boolean; body: unknown; transportError?: string }> {
    this.actions.push({
      connectionId,
      id: request.id,
      method: request.method,
      params: request.params,
      ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId })
    });
    const responder = this.responders.get(request.method);
    if (!responder) {
      return {
        ok: true,
        body: { id: request.id, result: { success: false, reason: "unscripted" } }
      };
    }
    const outcome = responder(request.params);
    if (!outcome.ok) {
      const body = outcome.body as { transportError?: string };
      return { ok: false, body: null, transportError: body.transportError ?? "scripted failure" };
    }
    // A responder may answer later (a capture fixture reading a file): the result is awaited.
    const body = outcome.body as { id: string; result: unknown };
    return { ok: true, body: { ...body, id: request.id, result: await body.result } };
  }

  async disconnect(_connectionId: string): Promise<void> {
    this.emitter = null;
    this.lossEmitter = null;
  }

  /** Emit a bridge event with the same immutable stamp as the native bridge. */
  emit(kind: RuntimeStreamEventKind, data: unknown): void {
    if (!this.emitter) throw new Error("fake transport is not connected");
    this.emitter({
      connectionId: this.connectionId,
      deliveryIndex: this.deliveryIndex++,
      kind,
      data
    });
  }

  emitEvent(event: RuntimeStreamEvent): void {
    if (!this.emitter) throw new Error("fake transport is not connected");
    this.emitter(event);
  }

  emitLoss(loss: RuntimeTransportLoss): void {
    if (!this.lossEmitter) throw new Error("fake transport is not connected");
    this.lossEmitter(loss);
  }

  methodsCalled(method: string): RecordedAction[] {
    return this.actions.filter((action) => action.method === method);
  }
}
