/**
 * Chat transcript store: React subscription boundary over the ordered stream
 * reducer, plus connection/session-scoped detail hydration and pagination.
 *
 * Authority: CONTRACTS.md (one immutable chat snapshot plus selectors;
 * catalog/form/layout stores must not hold additional mutable copies of the
 * same AgentState) and the external-store rules (subscription with pure
 * reducers/selectors; cache read-only data by connection/session/revision;
 * never duplicate live transcript state in a query cache). Swift reference:
 * `MokunAPIService+Sessions.swift` (per-session/turn detail caches,
 * `fetchOlderMessages` windowing, cache eviction on delete).
 *
 * Rules:
 * - The reducer state is the single canonical transcript. Views subscribe via
 *   `useChatStoreView`; the store notifies only when the view reference
 *   changes (ignored frames produce no notification).
 * - Turn/message detail (`fetchTurnDetails`/`fetchMessageDetails`) is cached by
 *   connection + session + id. Light snapshot bodies never replace full
 *   detail — they live in disjoint maps. Rewind/edit/regenerate/clear/fork/
 *   switch, session change, and connection change invalidate the affected
 *   session's detail. Concurrent fetches for one key share a single promise;
 *   failures and aborted waits cache nothing and never auto-retry.
 * - Older-window pagination (`fetchOlderMessages`) fills a separate archived
 *   buffer the view renders above the live window. It never enters the
 *   reducer's ordering base. Scroll-anchor bookkeeping stays with the view.
 * - The client displays the runtime's focused chat. Every action carries it as
 *   the displayed chat (`focusedSessionId`); the envelope builder stamps it on
 *   session-scoped methods only, so a focus race cannot misroute a send.
 * - Features call `store.execute`, never the transport directly. The
 *   production `DetailFetcher` adapts `RuntimeClient.execute` (Phase B
 *   wiring); tests inject fakes.
 */

import { useSyncExternalStore } from "react";
import type { MokunSurfaceMode, RuntimeStreamEvent } from "@mokun/runtime/ipc/browser";
import {
  RuntimeClient,
  defaultRequestId,
  type TransportAdapter
} from "../infrastructure/runtime/runtime-client.js";
import { envelopeSessionId } from "../infrastructure/runtime/ipc-action-request.js";
import { applyStreamEvent, type WireMessage } from "./chat-stream-reducer.js";
import { readOlderPage } from "./older-page.js";
import { DetailCache } from "./chat-detail-cache.js";
import {
  INITIAL_CHAT_STORE_VIEW,
  projectStreamEvent,
  type ChatStoreView,
  type StoreConnectionStatus
} from "./chat-store-view.js";
import { readProviderRemedy, type ProviderRemedy } from "../domain/failure-notice.js";
import { isRecord } from "../domain/is-record.js";
import { nestedSettingsParams } from "../domain/provider-settings-wire.js";
import type { ComposerQueueActions } from "./composer-queue.js";
import type { SessionPinsPatch } from "../domain/composer-tool-surface.js";
import type { ApprovalMode, ApprovalModeResult } from "../domain/approval-mode.js";
import { uiText } from "../i18n/ui-text.js";
import { UnknownSends } from "./unknown-sends.js";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { commandOutcomeOf, type CommandOutcome } from "./command-outcome.js";
import { projectConnection, withoutFolder } from "./connection-projection.js";

export type {
  ArchivedWindow,
  ChatStoreView,
  SessionActivityMap,
  SessionActivityView,
  ShellChatView,
  SnapshotModels,
  StoreConnectionStatus
} from "./chat-store-view.js";

/** Bounded caches — mirrors the Swift session/turn cache caps. */
export const MAX_DETAIL_ENTRIES = 100;
export const MAX_ARCHIVED_MESSAGES = 500;

export type DetailFetchResult = { ok: true; result: unknown } | { ok: false; error: string };

export type DetailFetcher = (
  method: string,
  params: Record<string, unknown>,
  options?: { signal?: AbortSignal }
) => Promise<DetailFetchResult>;

/**
 * Transcript-mutating actions. On success they invalidate the session's detail
 * cache and drop the archived older-window (history was rewritten).
 */
const TRANSCRIPT_MUTATING_METHODS: ReadonlySet<string> = new Set([
  "rewindTo",
  "editUserMessage",
  "regenerateResponse",
  "clearMessages",
  "forkSession",
  "switchSession",
  "loadSession"
]);

export interface SendMessageResult {
  ok: boolean;
  queued: boolean;
  reason?: string;
  /** Runtime refusal code (e.g. `attachment_missing`, `attachment_message_limit`). */
  code?: string;
  /** Attachment ids the runtime no longer knows (`attachment_missing`). */
  missing?: string[];
  /** Where the refusal is fixed (`provider_unselected`: Providers). */
  remedy?: ProviderRemedy;
  /** No answer came (timeout, dropped connection): the runtime may hold the message. */
  unknown?: true;
}

export class ChatStore {
  private readonly client: RuntimeClient;
  private readonly listeners = new Set<() => void>();
  private view: ChatStoreView = INITIAL_CHAT_STORE_VIEW;
  private readonly details = new DetailCache(MAX_DETAIL_ENTRIES);
  private olderInFlight: Promise<boolean> | null = null;
  /** The folder the transcript on screen was read from. */
  private shownFolder: string | null = null;

  constructor(transport: TransportAdapter) {
    this.client = new RuntimeClient(transport);
    this.client.subscribe((status) => {
      const next = projectConnection(status);
      if (next.connection !== this.view.connection) this.setView({ ...this.view, ...next });
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ChatStoreView {
    return this.view;
  }

  /**
   * Envelope `sessionId` for `method` — the displayed (focused) chat when the
   * method is session-scoped. Native grant commands that build the envelope
   * in Rust pass this through; everything else goes via `executeRaw`.
   */
  sessionScopeFor(method: string): string | undefined {
    return envelopeSessionId(method, this.view.focusedSessionId);
  }

  /** Projected transport status for composer/top-bar gating. */
  connectionStatus(): StoreConnectionStatus {
    return this.view.connection;
  }

  private setView(next: ChatStoreView): void {
    if (next === this.view) return;
    this.view = next;
    this.listeners.forEach((listener) => listener());
  }

  /** Detail-cache size for tests/diagnostics. */
  detailCacheSize(): number {
    return this.details.size();
  }

  async connect(
    workspaceRoot: string,
    surfaceMode: MokunSurfaceMode,
    workspaceGrantId?: string,
    workspaceLeaseId?: string
  ): Promise<void> {
    const folder = `${surfaceMode}\n${workspaceLeaseId ?? workspaceRoot}`;
    this.setView({ ...this.view, connection: "connecting", asleep: false });
    try {
      await this.client.connect(
        workspaceRoot,
        surfaceMode,
        (event) => this.onStreamEvent(event),
        workspaceGrantId,
        workspaceLeaseId
      );
    } catch (error) {
      // Never another folder's chat beside this one's error.
      if ((this.shownFolder ?? folder) !== folder) this.setView(withoutFolder(this.view));
      throw error;
    }
    this.shownFolder = folder;
  }

  /** The person put the runtime to sleep: the transcript stays, the state says asleep. */
  async sleep(): Promise<void> {
    await this.disconnect();
    this.setView({ ...this.view, asleep: true });
  }

  async disconnect(): Promise<void> {
    await this.client.disconnect();
    // Connection-scoped caches die with the connection; the last transcript
    // stays visible (same rule as the companion's socket teardown).
    this.details.clear();
    // The client's status, not a literal "stopped": a reconnect started while
    // this teardown awaited the transport (an effect re-run, Retry) is already
    // `connecting`, and the chat must not report a stopped runtime meanwhile.
    this.setView({
      ...this.view,
      ...projectConnection(this.client.connectionStatus()),
      lastRuntimeError: null
    });
  }

  /**
   * Application-command facade with rich outcomes (catalog refresh reads
   * payloads; `execute` is the boolean convenience). Transcript-mutating
   * success invalidates detail + archive; timed-out mutations never replay.
   */
  async executeRaw(
    method: string,
    params?: unknown,
    options?: {
      signal?: AbortSignal;
      requestId?: string;
      /** Address another chat than the displayed one (session-scoped methods). */
      sessionId?: string;
      /** Name a chat project (settings, skills, MCP, memory, knowledge calls). */
      projectId?: string;
    }
  ): Promise<ExecuteOutcome> {
    const outcome = await this.client.execute(method, nestedSettingsParams(method, params), {
      ...options,
      sessionId: options?.sessionId ?? this.view.focusedSessionId
    });
    if (outcome.kind !== "ok") return outcome;
    if (TRANSCRIPT_MUTATING_METHODS.has(method)) {
      this.invalidateSessionDetails();
      this.setView({ ...this.view, archived: null, detailsVersion: this.view.detailsVersion + 1 });
    }
    return outcome;
  }

  async execute(
    method: string,
    params?: unknown,
    options?: { signal?: AbortSignal; requestId?: string; projectId?: string }
  ): Promise<boolean> {
    return (await this.executeRaw(method, params, options)).kind === "ok";
  }

  /** A user action's command: a `{ success: false }` result is a refusal too (`command-outcome.ts`). */
  async command(
    method: string,
    params?: unknown,
    options?: { signal?: AbortSignal; requestId?: string; sessionId?: string; projectId?: string }
  ): Promise<CommandOutcome> {
    return commandOutcomeOf(await this.executeRaw(method, params, options));
  }

  private onStreamEvent(event: RuntimeStreamEvent): void {
    const nextStream = applyStreamEvent(this.view.stream, event);
    if (nextStream.needsFreshSnapshot && !this.view.stream.needsFreshSnapshot) {
      this.client.reportStreamInvalidation(
        event.connectionId,
        nextStream.invalidatedReason ?? "stream-invalidated"
      );
    }
    const projected = projectStreamEvent(this.view, event, nextStream);
    if (projected.focusedSessionChanged && projected.view.focusedSessionId) {
      this.invalidateSessionDetails(projected.view.focusedSessionId);
    }
    // A snapshot adopted from a new connection retires the old connection's
    // detail entries (connection-scoped).
    if (projected.connectionChanged) this.details.clear();
    if (projected.view !== this.view) this.setView(projected.view);
  }

  /**
   * A chat this client just created is the displayed one before the runtime's
   * state frame says so, so a send right after creating addresses it and not
   * the previous chat. The frame confirms or corrects it.
   */
  adoptCreatedSession(sessionId: string): void {
    if (this.view.focusedSessionId === sessionId) return;
    this.invalidateSessionDetails(sessionId);
    this.setView({
      ...this.view,
      focusedSessionId: sessionId,
      archived: null,
      detailsVersion: this.view.detailsVersion + 1
    });
  }

  /** Dismiss the runtime error banner. Connection changes also clear it. */
  dismissRuntimeError(): void {
    if (this.view.lastRuntimeError === null) return;
    this.setView({ ...this.view, lastRuntimeError: null });
  }

  private readonly unknownSends = new UnknownSends();

  /**
   * Send a chat message. Blank text without attachments is refused locally
   * (no transport call); an attachment-only send is valid. Exactly the
   * caller's admitted ids ride along as the kind-agnostic `attachments`
   * list. Transport, envelope, and action-level failures report a reason
   * (plus the runtime `code` / `missing` ids) and never retry — ambiguity
   * reconciles via the next snapshot. Each send carries a `clientMessageId`;
   * a caller retrying the same send passes it again (the runtime admits once),
   * and an identical resend after a transport error reuses the id itself.
   */
  async sendMessage(
    text: string,
    options?: {
      signal?: AbortSignal;
      requestId?: string;
      attachments?: string[];
      commandHint?: unknown;
      chatMcpServers?: string[];
      clientMessageId?: string;
      /** Address another chat than the displayed one (envelope `sessionId`). */
      sessionId?: string;
    }
  ): Promise<SendMessageResult> {
    const attachments = options?.attachments ?? [];
    if (text.trim().length === 0 && attachments.length === 0) {
      return { ok: false, queued: false, reason: "empty" };
    }
    const params: Record<string, unknown> = { text };
    const sendSession = options?.sessionId ?? this.view.focusedSessionId ?? "";
    const pendingSend = this.unknownSends.pending(sendSession, text, {
      focusedSessionId: this.view.focusedSessionId,
      messages: this.view.stream.messages
    });
    // An identical resend of a send whose outcome is unknown repeats its id, so the runtime admits it once.
    const clientMessageId =
      options?.clientMessageId ?? (pendingSend ? pendingSend.id : defaultRequestId());
    params.clientMessageId = clientMessageId;
    if (attachments.length > 0) params.attachments = attachments;
    if (options?.commandHint !== undefined) {
      params.commandHint = options.commandHint;
    }
    if (options?.chatMcpServers && options.chatMcpServers.length > 0) {
      params.chatMcpServers = options.chatMcpServers;
    }
    const outcome = await this.client.execute("sendMessage", params, {
      ...options,
      sessionId: options?.sessionId ?? this.view.focusedSessionId
    });
    if (outcome.kind === "transportError") {
      this.unknownSends.record(sendSession, clientMessageId, text, this.view.stream.messages);
      return { ok: false, queued: false, reason: outcome.message, unknown: true };
    }
    this.unknownSends.clear(sendSession);
    if (outcome.kind === "envelopeError") {
      return { ok: false, queued: false, reason: outcome.message };
    }
    const result = outcome.result;
    if (!isRecord(result) || result.success !== true) {
      const reason =
        isRecord(result) && typeof result.reason === "string"
          ? result.reason
          : uiText("app.domain.chat.sendRejected");
      const rejected: SendMessageResult = { ok: false, queued: false, reason };
      if (isRecord(result) && typeof result.code === "string") rejected.code = result.code;
      const remedy = isRecord(result) ? readProviderRemedy(result.remedy) : null;
      if (remedy) rejected.remedy = remedy;
      if (isRecord(result) && Array.isArray(result.missing)) {
        rejected.missing = result.missing.filter((id): id is string => typeof id === "string");
      }
      return rejected;
    }
    return {
      ok: true,
      queued: result.queued === true,
      ...(typeof result.reason === "string" ? { reason: result.reason } : {})
    };
  }

  async cancelGeneration(): Promise<boolean> {
    return this.execute("cancel");
  }

  /** Remove one queued follow-up, or all of them when `id` is null/omitted. */
  async clearQueue(id?: string | null): Promise<boolean> {
    return this.execute("clearComposerQueue", id ? { id } : undefined);
  }

  /** Edit one queued follow-up in place (no id = the first; legacy single slot). */
  async updateQueuedMessage(id: string | null, text: string): Promise<boolean> {
    const outcome = await this.executeRaw("updateComposerQueue", id ? { text, id } : { text });
    return outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false);
  }

  /**
   * Steer one queued follow-up into the running agent at its next turn
   * boundary. Text-only: the runtime refuses items with attachments
   * (`attachments_after_run`). The queue itself reconciles via the snapshot.
   */
  async steerQueuedMessage(id: string): Promise<{ success: boolean; reason?: string }> {
    return this.executeVerdict("steerComposerQueue", { id });
  }

  /**
   * Switch the displayed chat's approval mode (session-scoped). The view
   * reconciles from the runtime's next snapshot — no optimistic copy.
   */
  async setApprovalMode(mode: ApprovalMode): Promise<ApprovalModeResult> {
    return this.executeVerdict("setApprovalMode", { mode });
  }

  /**
   * Answer the plan-approval card (session-scoped). The runtime owns the
   * decision: approve leaves plan mode and admits the proceed turn;
   * request_changes stays in plan mode and sends the feedback.
   */
  async resolvePlanApproval(params: {
    messageId?: string;
    decision: "approve" | "request_changes";
    feedback?: string;
  }): Promise<{ success: boolean; reason?: string; queued?: boolean }> {
    const outcome = await this.executeRaw("resolvePlanApproval", params);
    if (outcome.kind !== "ok") return { success: false, reason: outcome.message };
    const result = isRecord(outcome.result) ? outcome.result : {};
    return {
      success: result.success === true,
      ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
      ...(result.queued === true ? { queued: true } : {})
    };
  }

  /** `{ success, reason? }` action result; transport failures report their message. */
  private async executeVerdict(
    method: string,
    params: Record<string, unknown>
  ): Promise<{ success: boolean; reason?: string }> {
    const outcome = await this.executeRaw(method, params);
    if (outcome.kind !== "ok") return { success: false, reason: outcome.message };
    const result = isRecord(outcome.result) ? outcome.result : {};
    return {
      success: result.success === true,
      ...(typeof result.reason === "string" ? { reason: result.reason } : {})
    };
  }

  /** Persist the chat's skill / MCP pins (chat tools are always offered, never pinned). */
  async patchSessionPins(patch: SessionPinsPatch): Promise<boolean> {
    return this.execute("patchSessionPins", patch);
  }

  /** Resume a suspended/failed generation (runtime `resume` policy decides). */
  async resumeGeneration(): Promise<{ success: boolean; reason?: string }> {
    const outcome = await this.executeRaw("resume", undefined);
    if (outcome.kind !== "ok") return { success: false, reason: outcome.message };
    const result = isRecord(outcome.result) ? outcome.result : {};
    return {
      success: result.success !== false,
      ...(typeof result.reason === "string" ? { reason: result.reason } : {})
    };
  }

  /**
   * Load one older-transcript page into the archived buffer. The cursor is the
   * oldest known order; the page's `olderAvailable` becomes the stream flag, and
   * an empty (or all-known) page clears it so the control retires. Callers while
   * a page is in flight share it, so one cursor is never requested twice.
   */
  loadOlderMessages(): Promise<boolean> {
    this.olderInFlight ??= this.pageOlder().finally(() => {
      this.olderInFlight = null;
    });
    return this.olderInFlight;
  }

  private async pageOlder(): Promise<boolean> {
    const sessionId = this.view.focusedSessionId;
    if (sessionId === null) return false;
    const beforeOrder = this.view.stream.messages[0]?.order;
    if (typeof beforeOrder !== "number" || !Number.isFinite(beforeOrder)) return false;
    const outcome = await this.executeRaw("fetchOlderMessages", {
      id: sessionId,
      beforeOrder,
      limit: 80
    });
    if (outcome.kind !== "ok" || this.view.focusedSessionId !== sessionId) return false;
    const page = readOlderPage(outcome.result);
    if (!page) return false;
    const known = new Set(this.view.stream.messages.map((m) => m.id));
    const fresh = page.messages.filter((m) => !known.has(m.id));
    this.setView({
      ...this.view,
      stream: {
        ...this.view.stream,
        transcriptOlderAvailable: fresh.length > 0 && page.olderAvailable,
        messages:
          fresh.length > 0 ? [...fresh, ...this.view.stream.messages] : this.view.stream.messages
      }
    });
    return true;
  }

  private invalidateSessionDetails(sessionId?: string): void {
    this.details.invalidateSession(sessionId ?? this.view.focusedSessionId);
  }

  private fetchDetail(
    kind: "turn" | "message",
    method: string,
    params: Record<string, unknown>,
    id: string,
    validate: (result: unknown) => boolean,
    fetch: DetailFetcher,
    options?: { signal?: AbortSignal }
  ): Promise<unknown | null> {
    const connectionId = this.view.stream.connectionId;
    const sessionId = this.view.focusedSessionId;
    // No live stream yet — nothing scopes the entry, so do not cache.
    if (connectionId === null || sessionId === null) {
      return fetch(method, params, options).then((res) =>
        res.ok && validate(res.result) ? res.result : null
      );
    }
    const key = DetailCache.key(connectionId, kind, sessionId, id);
    const cached = this.details.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const pending = this.details.pendingFor(key);
    if (pending) return pending;
    const task = fetch(method, params, options).then((res) => {
      this.details.untrack(key);
      if (!res.ok || !validate(res.result)) return null;
      this.details.store(key, res.result);
      return res.result;
    });
    this.details.track(key, task);
    return task;
  }

  /** Heavy turn body for expand; connection- and session-scoped. */
  fetchTurnDetails(
    sessionId: string,
    turnId: string,
    fetch: DetailFetcher,
    options?: { signal?: AbortSignal }
  ): Promise<unknown | null> {
    return this.fetchDetail(
      "turn",
      "fetchTurnDetails",
      { id: sessionId, turnId },
      turnId,
      (result) =>
        isRecord(result) &&
        isRecord(result.turn) &&
        (result.turn as { turnId?: unknown }).turnId === turnId,
      fetch,
      options
    );
  }

  /** Full message body for deferred reasoning/text; connection- and session-scoped. */
  fetchMessageDetails(
    sessionId: string,
    messageId: string,
    fetch: DetailFetcher,
    options?: { signal?: AbortSignal }
  ): Promise<unknown | null> {
    return this.fetchDetail(
      "message",
      "fetchMessageDetails",
      { id: sessionId, messageId },
      messageId,
      (result) =>
        isRecord(result) &&
        isRecord(result.message) &&
        (result.message as { messageId?: unknown }).messageId === messageId,
      fetch,
      options
    );
  }

  /**
   * Older-window page for the live transcript. Prepends into the archived
   * buffer (dedupe by id, capped); pages for a chat that is no longer the
   * focused one are ignored as stale. Never touches the reducer's ordering base.
   */
  async fetchOlderPage(
    sessionId: string,
    beforeOrder: number,
    fetch: DetailFetcher,
    limit = 80
  ): Promise<boolean> {
    if (this.view.focusedSessionId === null || sessionId !== this.view.focusedSessionId)
      return false;
    const res = await fetch("fetchOlderMessages", { id: sessionId, beforeOrder, limit });
    if (!res.ok || !isRecord(res.result)) return false;
    const raw = res.result.messages;
    if (!Array.isArray(raw)) return false;
    const page: WireMessage[] = [];
    for (const item of raw) {
      if (!isRecord(item) || typeof item.id !== "string" || item.id.length === 0) return false;
      const order = (item as { order?: unknown }).order;
      page.push({
        ...item,
        id: item.id,
        order: typeof order === "number" ? order : Number.POSITIVE_INFINITY
      } as WireMessage);
    }
    const olderAvailable =
      typeof res.result.olderAvailable === "boolean" ? res.result.olderAvailable : false;
    const current = this.view.archived;
    const base = current && current.sessionId === sessionId ? current.messages : [];
    const known = new Set(base.map((m) => m.id));
    const fresh = page.filter((m) => !known.has(m.id));
    const merged = [...fresh, ...base].slice(-MAX_ARCHIVED_MESSAGES);
    this.setView({
      ...this.view,
      archived: { sessionId, messages: merged, olderAvailable }
    });
    return true;
  }
}

/** Composer queue commands bound to `store` (Steer / edit / remove). */
export function composerQueueActionsFor(store: ChatStore): ComposerQueueActions {
  return {
    remove: (id) => store.clearQueue(id).then(() => {}),
    edit: (id, text) => store.updateQueuedMessage(id, text),
    steer: (id) => store.steerQueuedMessage(id)
  };
}

export function useChatStoreView(store: ChatStore): ChatStoreView {
  return useSyncExternalStore(
    (onChange) => store.subscribe(onChange),
    () => store.getSnapshot()
  );
}

export function selectMessages(view: ChatStoreView): WireMessage[] {
  return view.stream.messages;
}

export function selectGenerating(view: { stream: { scalars: { generating?: unknown } } }): boolean {
  return view.stream.scalars.generating === true;
}
