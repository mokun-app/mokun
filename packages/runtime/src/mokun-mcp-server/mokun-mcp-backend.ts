/**
 * What the `mokun mcp` tools do. Chats are addressed by id: a send goes to
 * the running app over its IPC with the envelope `sessionId` (a chat that is
 * not live is opened in the background — the window does not move unless
 * `reveal`). Listing and reading also work without the app, from the session
 * store. Host specifics (lease discovery, the headless run, the memory
 * database) are injected by the CLI.
 */
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

import type { SessionData, SessionMeta } from "../sessions/session-store.js";
import { listSessions, readSession } from "../sessions/session-store.js";
import type { SessionExportMessage } from "../sessions/session-export.js";
import { waitForTurn, type SubmitMark, type TurnVerdict } from "./chat-settle.js";
import { renderTranscriptText } from "../sessions/session-transcript-text.js";
import type { MokunMemoryHit } from "./mokun-mcp-memory.js";
import { chatStatus, type ChatStatus } from "../agent/session/session-activity.js";
import {
  chatRuntime,
  findLiveChat,
  loadLiveRuntimes,
  runtimeForChat,
  runtimeForWorkspace,
  type LiveRuntimeView
} from "./mokun-mcp-runtimes.js";
import type { MokunMcpPermissionMode } from "./mokun-mcp-tools.js";
import type { FetchLike, LiveRuntimeEndpoint } from "./live-runtime-client.js";

export interface MokunRunTaskInput {
  prompt: string;
  workspace: string;
  permissionMode: MokunMcpPermissionMode;
  timeoutMs: number;
  /** Aborted when the calling agent cancels the request or goes away. */
  signal?: AbortSignal;
}

export interface MokunRunTaskResult {
  outcome: string;
  exitCode: number | null;
  sessionId?: string;
  result: string;
  timedOut: boolean;
  permissionDenials?: string[];
}

export interface MokunMcpBackendDeps {
  /** Live runtimes from their leases (no companion runtimes). */
  discoverRuntimes(): Promise<LiveRuntimeEndpoint[]>;
  /** The lease key of a workspace folder (`hashWorkspace` of the CLI). */
  hashWorkspace(workspaceRoot: string): string;
  /** Friendly project name for a chat's workspace (chat projects have ids as folder names). */
  describeProject?(workspaceRoot: string | undefined): string | undefined;
  runTask(input: MokunRunTaskInput): Promise<MokunRunTaskResult>;
  searchMemory(input: {
    query: string;
    workspace?: string;
    maxResults: number;
  }): Promise<MokunMemoryHit[]>;
  /** Test seam — production uses `listSessions`. */
  listStoredSessions?: () => SessionMeta[];
  /** Test seam — production uses `readSession`. */
  readStoredSession?: (id: string) => SessionData | null;
  fetchImpl?: FetchLike;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Test seam — production uses the poller's default interval. */
  pollIntervalMs?: number;
}

export interface MokunChatSummary {
  id: string;
  title: string;
  updatedAt: string;
  status: ChatStatus;
  project?: string;
  workspace?: string;
  messageCount?: number;
}

export const APP_NOT_RUNNING =
  "The Mokun app is not running, so nothing can be sent to its chats. Open Mokun, or use " +
  "mokun_run_task for a headless run.";

export class MokunMcpBackend {
  private readonly listStored: () => SessionMeta[];
  private readonly readStored: (id: string) => SessionData | null;

  constructor(private readonly deps: MokunMcpBackendDeps) {
    this.listStored = deps.listStoredSessions ?? (() => listSessions());
    this.readStored = deps.readStoredSession ?? readSession;
  }

  private async live(): Promise<LiveRuntimeView[]> {
    return loadLiveRuntimes(await this.deps.discoverRuntimes(), this.deps.fetchImpl);
  }

  async listChats(input: { limit: number; query?: string }) {
    const views = await this.live();
    const stored = this.listStored().filter((meta) => meta.messageCount > 0);
    const storedIds = new Set(stored.map((meta) => meta.id));
    const chats: MokunChatSummary[] = stored.map((meta) => {
      const project = this.deps.describeProject?.(meta.workspaceRoot) ?? meta.projectName;
      return {
        id: meta.id,
        title: meta.title ?? "(untitled)",
        updatedAt: new Date(meta.updatedAt).toISOString(),
        status: chatStatus(findLiveChat(views, meta.id)?.activity),
        ...(project ? { project } : {}),
        ...(meta.workspaceRoot ? { workspace: meta.workspaceRoot } : {}),
        messageCount: meta.messageCount
      };
    });
    // A chat running for the first time may not be saved yet.
    for (const view of views) {
      for (const [id, activity] of Object.entries(view.state.sessionActivity)) {
        if (storedIds.has(id) || !activity.generating) continue;
        chats.unshift({
          id,
          title: "(new chat)",
          updatedAt: new Date(this.now()).toISOString(),
          status: chatStatus(activity)
        });
      }
    }
    const needle = input.query?.toLowerCase();
    const matching = needle
      ? chats.filter((chat) => `${chat.title} ${chat.project ?? ""}`.toLowerCase().includes(needle))
      : chats;
    return { appRunning: views.length > 0, chats: matching.slice(0, input.limit) };
  }

  async readChat(input: { sessionId: string; lastTurns: number; maxChars: number }) {
    const views = await this.live();
    const live = findLiveChat(views, input.sessionId);
    const record = this.readStored(input.sessionId);
    let messages: readonly SessionExportMessage[];
    if (live) {
      messages = await peekMessages(live.view, input.sessionId);
    } else if (record) {
      messages = record.messages;
    } else {
      throw new Error(`No Mokun chat with id ${input.sessionId}.`);
    }
    const transcript = renderTranscriptText(messages, input);
    return {
      sessionId: input.sessionId,
      title: record?.title ?? "(untitled)",
      status: chatStatus(live?.activity),
      ...(record?.workspaceRoot ? { workspace: record.workspaceRoot } : {}),
      shownTurns: transcript.shownTurns,
      omittedTurns: transcript.omittedTurns,
      transcript: transcript.text
    };
  }

  async sendMessage(input: {
    text: string;
    sessionId?: string;
    workspace?: string;
    clientMessageId?: string;
    reveal: boolean;
    wait: boolean;
    timeoutMs: number;
  }) {
    const views = await this.live();
    if (views.length === 0) throw new Error(APP_NOT_RUNNING);
    const { view, sessionId, created } = await this.resolveTarget(views, input);
    const mark: SubmitMark = { text: input.text, submittedAt: this.now() };
    // Idempotent on retries of this send (runtimes before the ledger ignore the id).
    const sent = await view.client.action<{
      success?: boolean;
      queued?: boolean;
      duplicate?: boolean;
      reason?: string;
    }>(
      "sendMessage",
      { text: input.text, clientMessageId: input.clientMessageId ?? randomUUID() },
      sessionId
    );
    if (!sent?.success) {
      throw new Error(`Mokun did not accept the message: ${sent?.reason ?? "unknown reason"}.`);
    }
    if (input.reveal && !created) await view.client.action("switchSession", { id: sessionId });
    const base = {
      sessionId,
      newChat: created,
      queued: sent.queued === true,
      ...(sent.duplicate ? { duplicate: true } : {})
    };
    if (base.queued) mark.queued = true;
    if (!input.wait) {
      return { ...base, status: "running", hint: POLL_HINT };
    }
    const waited = await waitForTurn(
      async () => ({
        activity: (await view.client.state()).sessionActivity[sessionId],
        messages: await peekMessages(view, sessionId)
      }),
      mark,
      {
        timeoutMs: input.timeoutMs,
        ...(this.deps.pollIntervalMs !== undefined ? { intervalMs: this.deps.pollIntervalMs } : {}),
        now: () => this.now(),
        ...(this.deps.sleep ? { sleep: this.deps.sleep } : {})
      }
    );
    return {
      ...base,
      ...describeVerdict(waited.verdict),
      waitedSeconds: Math.round(waited.waitedMs / 1000)
    };
  }

  async runTask(input: MokunRunTaskInput): Promise<MokunRunTaskResult> {
    if (!path.isAbsolute(input.workspace)) throw new Error("workspace must be an absolute path.");
    if (!existsSync(input.workspace) || !statSync(input.workspace).isDirectory()) {
      throw new Error(`workspace ${input.workspace} is not a folder.`);
    }
    return this.deps.runTask(input);
  }

  async searchMemory(input: { query: string; workspace?: string; maxResults: number }) {
    return { memories: await this.deps.searchMemory(input) };
  }

  /** Where a send goes: an existing chat's runtime, or a new chat (in the background unless revealed). */
  private async resolveTarget(
    views: LiveRuntimeView[],
    input: { sessionId?: string; workspace?: string; reveal: boolean }
  ): Promise<{ view: LiveRuntimeView; sessionId: string; created: boolean }> {
    if (input.sessionId) {
      const record = this.readStored(input.sessionId);
      if (!record && !findLiveChat(views, input.sessionId)) {
        throw new Error(`No Mokun chat with id ${input.sessionId}.`);
      }
      const view = runtimeForChat(
        views,
        { sessionId: input.sessionId, workspaceRoot: record?.workspaceRoot },
        (root) => this.deps.hashWorkspace(root)
      );
      if (!view) throw new Error(APP_NOT_RUNNING);
      return { view, sessionId: input.sessionId, created: false };
    }
    const projectView = input.workspace
      ? runtimeForWorkspace(views, input.workspace, (root) => this.deps.hashWorkspace(root))
      : undefined;
    if (input.workspace && !projectView) {
      throw new Error(
        `No open Mokun window for ${input.workspace}. Omit workspace for a chat in Mokun's chat space, ` +
          "or use mokun_run_task to run in that folder headlessly."
      );
    }
    const view = projectView ?? chatRuntime(views)!;
    const created = await view.client.action<{ sessionId?: string }>("createSession", {
      ...(projectView && input.workspace ? { workspaceRoot: input.workspace } : {}),
      ...(input.reveal ? {} : { background: true })
    });
    if (!created?.sessionId) throw new Error("Mokun did not create a chat.");
    return { view, sessionId: created.sessionId, created: true };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

const POLL_HINT =
  "Mokun is working on it in the app. Read the reply later with mokun_read_chat (status idle = done).";

async function peekMessages(
  view: LiveRuntimeView,
  sessionId: string
): Promise<SessionExportMessage[]> {
  // A model reads these: answers as authored, not with the citation links the app shows.
  const peek = await view.client.action<{ messages?: unknown }>("peekSession", {
    id: sessionId,
    authored: true
  });
  return Array.isArray(peek?.messages) ? (peek.messages as SessionExportMessage[]) : [];
}

function describeVerdict(verdict: TurnVerdict): Record<string, unknown> {
  switch (verdict.kind) {
    case "settled":
      return { status: "done", reply: verdict.reply };
    case "failed":
      return { status: "failed", error: verdict.error };
    case "waiting_for_user":
      return {
        status: "waiting_for_user",
        hint: `Mokun is waiting for the user to answer a ${verdict.on} in the app. ${POLL_HINT}`
      };
    default:
      return { status: "still_running", hint: POLL_HINT };
  }
}
