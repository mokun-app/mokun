import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  admitSendOnce,
  ATTACHMENT_LIMITS,
  noteSuppressedError,
  refuse,
  safeUploadFilename,
  unknownErrorMessage,
  type DesignDepsResult,
  type DesignErrorArgs,
  type DesignErrorCode,
  type IpcServerDeps
} from "@mokun/runtime";

import { readChatProjectIndex, saveChatProject } from "./chat-project-index.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/**
 * The first message of a new chat project (the Design tab's brief) is sent by
 * the runtime that serves the project, not held by a client: a project is
 * created in whichever runtime the client talks to, then opened in its own
 * runtime process. The brief waits on the project record (`pendingBrief`) until
 * that runtime sends it on a client connection — so a slow start, a relaunch
 * or a client that lost track of it cannot drop it.
 *
 * Idempotent: the admission id is fixed per project, and a brief whose own
 * user message is already in the chat (sent before a crash could clear it) is
 * only cleared. A chat that holds other conversation is not the brief's chat:
 * the brief keeps waiting for an empty one. System notices (a failed first
 * delivery explains itself in the chat) do not count as conversation.
 */

export type BriefDelivery =
  | { status: "none" }
  | { status: "sent" }
  | { status: "already-sent" }
  | { status: "failed"; reason: string };

const samePath = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b);

const BRIEF_FILES_DIR = path.join(".mokun", "brief");

/**
 * Pin an action's deps to one conversation: the deps getters follow focus, and
 * the delivery awaits (file admission, model preflight) while focus may move.
 * `null` when that chat is no longer live in this runtime.
 */
function pinToSession(deps: IpcServerDeps, sessionId: string): IpcServerDeps | null {
  if (!deps.sessionDeps) return deps;
  const scoped = deps.sessionDeps(sessionId);
  if (!scoped) return null;
  return Object.create(deps, Object.getOwnPropertyDescriptors(scoped)) as IpcServerDeps;
}

function clearPendingBrief(configDir: string, projectId: string): void {
  // Re-read: the record may have changed since the brief was read.
  const current = readChatProjectIndex(configDir).projects.find((p) => p.id === projectId);
  if (!current?.pendingBrief && !current?.pendingBriefFiles?.length) return;
  saveChatProject(configDir, { ...current, pendingBrief: null, pendingBriefFiles: null });
}

export type BriefFileResult =
  | { success: true }
  | { success: false; error: string; code: DesignErrorCode; args?: DesignErrorArgs };

function refusedFile(code: DesignErrorCode, args?: DesignErrorArgs): BriefFileResult {
  const { error } = refuse(code, args);
  return { success: false, error, code, ...(args ? { args } : {}) };
}

/**
 * Keep a file to send with a project's brief: copied into the project at once
 * (the source may move before the project's runtime starts), admitted through
 * the attachment registry at delivery. Size and count are the registry's own
 * limits; the registry still classifies the content.
 */
export function addPendingBriefFile(
  configDir: string,
  projectId: string,
  input: { path?: string; data?: string; filename?: string }
): BriefFileResult {
  const record = readChatProjectIndex(configDir).projects.find((p) => p.id === projectId);
  if (!record) return refusedFile("project_not_found");
  const files = record.pendingBriefFiles ?? [];
  if (files.length >= ATTACHMENT_LIMITS.maxPerMessage) {
    return refusedFile("too_many_brief_files", { count: ATTACHMENT_LIMITS.maxPerMessage });
  }
  const label = input.filename || (input.path ? path.basename(input.path) : "attachment");
  let bytes: Buffer;
  try {
    if (input.data) {
      bytes = Buffer.from(input.data, "base64");
      if (bytes.length > ATTACHMENT_LIMITS.maxInlineBytes) {
        return refusedFile("file_too_large", { file: label });
      }
    } else if (input.path) {
      const stat = fs.statSync(input.path);
      if (!stat.isFile()) return refusedFile("choose_file");
      if (stat.size > ATTACHMENT_LIMITS.maxFileBytes) {
        return refusedFile("file_too_large", { file: label });
      }
      bytes = fs.readFileSync(input.path);
    } else {
      return refusedFile("invalid_params");
    }
  } catch (error) {
    return refusedFile("attach_failed", { detail: unknownErrorMessage(error) });
  }
  const name = safeUploadFilename(
    input.filename || (input.path ? path.basename(input.path) : ""),
    "attachment"
  );
  const target = path.join(record.rootPath, BRIEF_FILES_DIR, `${randomUUID()}-${name}`);
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    saveChatProject(configDir, { ...record, pendingBriefFiles: [...files, target] });
  } catch (error) {
    return refusedFile("attach_failed", { detail: unknownErrorMessage(error) });
  }
  return { success: true };
}

/** Admit the brief's files in the session the brief goes to; unreadable ones are skipped and named. */
async function admitBriefFiles(
  deps: IpcServerDeps,
  files: readonly string[]
): Promise<{ ids: string[]; skipped: string[] }> {
  const ids: string[] = [];
  const skipped: string[] = [];
  const attachments = deps.attachments;
  for (const file of files) {
    const label = path.basename(file).replace(/^[0-9a-f-]{36}-/, "");
    if (!attachments) {
      skipped.push(label);
      continue;
    }
    try {
      const summary = await attachments.admit({
        sessionId: deps.store.getState().sessionId,
        path: file,
        filename: label,
        origin: "path"
      });
      ids.push(summary.id);
    } catch (error) {
      noteSuppressedError("design-brief-delivery.admit-file", error, "best-effort");
      skipped.push(label);
    }
  }
  return { ids, skipped };
}

export async function deliverPendingBrief(input: {
  configDir: string;
  workspaceRoot: string;
  deps: IpcServerDeps;
  /** The chat the brief goes to; default: the one on screen when the call starts. */
  sessionId?: string;
  /** The client send path (tests replace it). */
  admit?: typeof admitSendOnce;
}): Promise<BriefDelivery> {
  const { configDir, workspaceRoot, admit = admitSendOnce } = input;
  const sessionId = input.sessionId ?? input.deps.store.getState().sessionId;
  const deps = pinToSession(input.deps, sessionId);
  if (!deps) return { status: "none" };
  const record = readChatProjectIndex(configDir).projects.find((p) =>
    samePath(p.rootPath, workspaceRoot)
  );
  const brief = record?.pendingBrief?.trim();
  if (!record || !brief) return { status: "none" };
  const files = record.pendingBriefFiles ?? [];
  const conversation = deps.store.getState().messages.filter((m) => m.role !== "system");
  if (conversation.some((m) => m.role === "user" && m.text.trim() === brief)) {
    clearPendingBrief(configDir, record.id);
    return { status: "already-sent" };
  }
  if (conversation.length > 0) return { status: "none" };
  try {
    const admitted = files.length > 0 ? await admitBriefFiles(deps, files) : null;
    if (admitted && admitted.skipped.length > 0) {
      deps.store.applyNotice("start_failed", {
        source: "brief_files",
        detail: admitted.skipped.join(", ")
      });
    }
    if (!pinToSession(input.deps, sessionId)) {
      return { status: "failed", reason: "the chat is no longer open" };
    }
    const result = await admit(
      deps,
      {
        text: brief,
        clientMessageId: `project-brief:${record.id}`,
        ...(admitted && admitted.ids.length > 0 ? { attachments: admitted.ids } : {})
      },
      undefined
    );
    if (!result.success) {
      // Kept for the next connection; the reason shows where the brief should have appeared.
      const reason = result.reason ?? "the message was not admitted";
      deps.store.applyNotice("start_failed", { source: "brief", detail: reason });
      return { status: "failed", reason };
    }
    clearPendingBrief(configDir, record.id);
    return { status: "sent" };
  } catch (error) {
    return { status: "failed", reason: unknownErrorMessage(error) };
  }
}

/**
 * `openChatProject`: serve the project in this runtime (focus its chat), then
 * send its pending brief in that chat — the brief is delivered by the runtime
 * that serves the project, now the moment one of its chats opens.
 */
export function openChatProjectById(
  ctx: Pick<GuiRuntimeContext, "configDir" | "doOpenChatProject">,
  deps: IpcServerDeps,
  input: { projectId: string; sessionId?: string }
): DesignDepsResult & { sessionId?: string; projectRoot?: string } {
  const record = readChatProjectIndex(ctx.configDir).projects.find((p) => p.id === input.projectId);
  if (!record) {
    const { error, code } = refuse("project_not_found");
    return { success: false, error, code };
  }
  const opened = ctx.doOpenChatProject({
    projectRoot: record.rootPath,
    ...(input.sessionId ? { sessionId: input.sessionId } : {})
  });
  if (!opened.success) return opened;
  // Idempotent per project (fixed admission id).
  void deliverPendingBrief({
    configDir: ctx.configDir,
    workspaceRoot: record.rootPath,
    deps,
    sessionId: opened.sessionId
  });
  return {
    success: true,
    sessionId: opened.sessionId,
    projectRoot: path.resolve(record.rootPath)
  };
}
