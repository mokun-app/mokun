/**
 * Read-only history plane for real chat projects.
 *
 * Chat transcripts are application-owned session records, not workspace files.
 * Keep their access behind the session store's workspace matcher so a project
 * can never read a sibling project or the shared Mokun Chat space.
 */

import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { loadSession, listSessions, type SessionData, type SessionMeta } from "./session-store.js";
import { sessionBelongsToWorkspace } from "../tools/workspace-write/session-workspace-scope.js";
import { CHAT_PROJECT_MANIFEST } from "../workspace/chat-session-layout.js";
import { foldForMatch, graphemeCutIndex } from "../utils/text-segmentation.js";
import { truncate } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const GENERAL_CHAT_PROJECT_ID = "default-chat";
const MAX_PREVIEW_CHARS = 240; // @provenance cap
const MAX_TRANSCRIPT_CHARS = 50_000; // @provenance cap

export interface ProjectChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  preview?: string;
}

export interface ProjectChatTranscript {
  id: string;
  title: string;
  updatedAt: number;
  messages: Array<{ role: "user" | "assistant"; text: string; createdAt: number }>;
  truncated: boolean;
}

function readProjectId(workspaceRoot: string): string | undefined {
  try {
    const manifestPath = path.join(workspaceRoot, CHAT_PROJECT_MANIFEST);
    if (!existsSync(manifestPath)) return undefined;
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      id?: unknown;
    };
    return typeof parsed.id === "string" ? parsed.id.trim() : undefined;
  } catch (error) {
    noteSuppressedError("project-chat-history.readProjectId", error, "probe");
    return undefined;
  }
}

/** The shared Mokun Chat space is deliberately outside this feature's scope. */
export function isProjectChatHistoryEnabled(workspaceRoot: string): boolean {
  const projectId = readProjectId(workspaceRoot);
  return Boolean(projectId && projectId !== GENERAL_CHAT_PROJECT_ID);
}

function scopedSiblingSessions(workspaceRoot: string, currentSessionId?: string): SessionMeta[] {
  return listSessions(workspaceRoot).filter(
    (session) =>
      session.id !== currentSessionId &&
      sessionBelongsToWorkspace(session.workspaceRoot, workspaceRoot)
  );
}

function sessionPreview(session: SessionData, query: string): string | undefined {
  const messages = session.messages.filter(
    (message) => (message.role === "user" || message.role === "assistant") && message.text.trim()
  );
  if (messages.length === 0) return undefined;

  const needle = foldForMatch(query.trim());
  const matched = needle
    ? messages.find((message) => foldForMatch(authoredAnswerText(message)).includes(needle))
    : undefined;
  const source = matched ?? messages[0];
  if (!source) return undefined;
  const text = authoredAnswerText(source).replace(/\s+/g, " ").trim();
  if (text.length <= MAX_PREVIEW_CHARS) return text;
  return truncate(text, MAX_PREVIEW_CHARS - 3, "...");
}

export function listProjectChats(input: {
  workspaceRoot: string;
  currentSessionId?: string;
  query?: string;
  maxResults?: number;
}): ProjectChatSummary[] {
  if (!isProjectChatHistoryEnabled(input.workspaceRoot)) return [];

  const query = input.query?.trim() ?? "";
  const needle = foldForMatch(query);
  const sessions = scopedSiblingSessions(input.workspaceRoot, input.currentSessionId);
  const summaries: ProjectChatSummary[] = [];

  for (const session of sessions) {
    const content = loadSession(session.id);
    if (!content) continue;
    const matches =
      needle.length === 0 ||
      foldForMatch(session.title ?? "").includes(needle) ||
      content.messages.some(
        (message) =>
          (message.role === "user" || message.role === "assistant") &&
          foldForMatch(authoredAnswerText(message)).includes(needle)
      );
    if (!matches) continue;

    const preview = sessionPreview(content, query);
    summaries.push({
      id: session.id,
      title: session.title ?? "Untitled chat",
      updatedAt: session.updatedAt,
      messageCount: session.messageCount,
      ...(preview ? { preview } : {})
    });
    if (summaries.length >= Math.max(1, Math.min(50, input.maxResults ?? 50))) break;
  }

  return summaries;
}

/**
 * Finds chats among `sessions` by wording and meaning (the palette's session
 * search), best first.
 */
export type ProjectChatSearch = (
  query: string,
  sessions: readonly SessionMeta[],
  limit: number
) => Promise<ReadonlyArray<{ sessionId: string; snippet: string }>>;

/** The project's other chats that `search` finds for `query`, in its order, each with the passage that matched. */
export async function searchProjectChats(input: {
  workspaceRoot: string;
  currentSessionId?: string;
  query: string;
  maxResults?: number;
  search: ProjectChatSearch;
}): Promise<ProjectChatSummary[]> {
  if (!isProjectChatHistoryEnabled(input.workspaceRoot)) return [];
  const sessions = scopedSiblingSessions(input.workspaceRoot, input.currentSessionId);
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const limit = Math.max(1, Math.min(50, input.maxResults ?? 50));
  const hits = await input.search(input.query, sessions, limit);
  const summaries: ProjectChatSummary[] = [];
  for (const hit of hits) {
    const session = byId.get(hit.sessionId);
    if (!session) continue;
    const preview = hit.snippet.replace(/\s+/g, " ").trim();
    summaries.push({
      id: session.id,
      title: session.title ?? "Untitled chat",
      updatedAt: session.updatedAt,
      messageCount: session.messageCount,
      ...(preview ? { preview: truncate(preview, MAX_PREVIEW_CHARS - 3, "...") } : {})
    });
  }
  return summaries;
}

export function readProjectChat(input: {
  workspaceRoot: string;
  currentSessionId?: string;
  sessionId: string;
  maxChars?: number;
}): ProjectChatTranscript | null {
  if (!isProjectChatHistoryEnabled(input.workspaceRoot)) return null;
  if (
    !scopedSiblingSessions(input.workspaceRoot, input.currentSessionId).some(
      (s) => s.id === input.sessionId
    )
  ) {
    return null;
  }

  const session = loadSession(input.sessionId);
  if (!session) return null;

  const maxChars = Math.max(1_000, Math.min(MAX_TRANSCRIPT_CHARS, input.maxChars ?? 20_000));
  const messages: ProjectChatTranscript["messages"] = [];
  let usedChars = 0;
  let truncated = false;

  for (const message of session.messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const text = authoredAnswerText(message).trim();
    if (!text) continue;
    const remaining = maxChars - usedChars;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const clipped = text.slice(0, graphemeCutIndex(text, remaining));
    messages.push({
      role: message.role,
      text: clipped,
      createdAt: message.createdAt
    });
    usedChars += clipped.length;
    if (clipped.length < text.length) {
      truncated = true;
      break;
    }
  }

  return {
    id: session.id,
    title: session.title ?? "Untitled chat",
    updatedAt: session.updatedAt,
    messages,
    truncated
  };
}

interface ProjectChatScope {
  workspaceRoot: string;
  currentSessionId?: string;
}

/** A project's other chats as the history tools read them; the session store answers. */
export interface ProjectChatHistory {
  /** False in the general chat space, which is not a project. */
  enabled(projectRoot: string): boolean;
  /** The project's other chats, narrowed by `query` when one is given. */
  find(
    input: ProjectChatScope & { query?: string; maxResults: number }
  ): Promise<readonly object[]>;
  read(input: ProjectChatScope & { sessionId: string; maxChars: number }): object | null;
}

/**
 * The history tools' port onto the session store. A query goes through
 * `search` when the app has one; without it, or when it fails, the query
 * matches as one phrase.
 */
export function projectChatHistory(search?: ProjectChatSearch): ProjectChatHistory {
  return {
    enabled: isProjectChatHistoryEnabled,
    async find(input) {
      const { query, ...scope } = input;
      if (query && search) {
        try {
          return await searchProjectChats({ ...scope, query, search });
        } catch (error) {
          noteSuppressedError("project-chat-history.searchChats", error, "best-effort");
        }
      }
      return listProjectChats({ ...scope, ...(query ? { query } : {}) });
    },
    read: readProjectChat
  };
}
