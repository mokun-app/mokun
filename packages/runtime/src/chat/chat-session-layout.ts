/**
 * Chat session layout — the ONE owner of where a chat's files live.
 *
 * A chat session's folder `<projectRoot>/chats/<sessionId>/` IS that session's
 * workspace root. Every tool — workspace_*, artifact tools, shell, analysis,
 * browser verify — resolves against it, so the path the model writes is the
 * path on disk. There is no logical → physical path mapping (the old
 * `artifacts/` → `chats/<id>/artifacts/` virtualization leaked physical paths
 * through shell, error strings and verify reports and is gone).
 *
 *   chats/<sessionId>/artifacts/     deliverables of this chat
 *   chats/<sessionId>/skill_output/  skill-owned output (`tmp/` for scratch)
 *   chats/<sessionId>/uploads/       files the user attached in this chat
 *
 * Deleting the chat deletes the folder (`project-deletion.ts`). Artifacts the
 * user kept live in the project library `<projectRoot>/library/`, which every
 * chat of the project reaches through a `project-library` write grant; the chat
 * that kept one finds it again through `chats/<sessionId>/.mokun/kept.json`
 * (`chat-kept.ts`).
 */

import fs from "node:fs";
import path from "node:path";

import { assertValidSessionId, isValidSessionId } from "./session-id.js";

export const CHATS_DIR = "chats";
export const CHAT_LIBRARY_DIR = "library";
export const CHAT_UPLOADS_DIR = "uploads";
export const CHAT_ARTIFACTS_DIR = "artifacts";
export const CHAT_SKILL_OUTPUT_DIR = "skill_output";

/** Top-level folders of a chat session root that hold user-visible files. */
export const CHAT_SESSION_AREAS = [
  CHAT_ARTIFACTS_DIR,
  CHAT_SKILL_OUTPUT_DIR,
  CHAT_UPLOADS_DIR
] as const;

/**
 * Marks a chat session for the tool plane: chat deliverable policy applies
 * (off-scope creates land in `artifacts/`, artifact entries are named after
 * their folder). It carries no path mapping — the session root is the
 * workspace root.
 */
export interface ChatDeliverableScope {
  sessionId: string;
}

export function chatDeliverableScope(sessionId: string | undefined): ChatDeliverableScope | null {
  const id = sessionId?.trim();
  if (!id || !isValidSessionId(id)) return null;
  return { sessionId: id };
}

/** `<projectRoot>/chats/<sessionId>` — the chat session's workspace root. */
export function chatSessionRoot(projectRoot: string, sessionId: string): string {
  assertValidSessionId(sessionId);
  return path.join(path.resolve(projectRoot), CHATS_DIR, sessionId);
}

/** `<projectRoot>/library` — artifacts kept in the project. */
export function chatProjectLibraryRoot(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), CHAT_LIBRARY_DIR);
}

/** The project a chat session root (`<project>/chats/<sessionId>`) sits in; null for any other root. */
export function chatSessionProjectRoot(sessionRoot: string): string | null {
  const root = path.resolve(sessionRoot);
  const chatsDir = path.dirname(root);
  if (path.basename(chatsDir) !== CHATS_DIR || !isValidSessionId(path.basename(root))) return null;
  return path.dirname(chatsDir);
}

/** The record of what the chat kept in the project library (`chat-kept.ts` owns its content). */
export function chatKeptRecordPath(sessionRoot: string): string {
  return path.join(path.resolve(sessionRoot), ".mokun", "kept.json");
}

/** `<projectRoot>/documents` — project documents the user added to the project. */
export function chatProjectDocumentsRoot(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), "documents");
}

/**
 * Create the session root with every folder the chat summary names (deliverables, skill output, uploads). Called where a chat
 * actually starts working (tool execution, attachment admission) — never on
 * session switch/create, so chats that never get a message leave no folder.
 */
export function ensureChatSessionRoot(projectRoot: string, sessionId: string): string {
  const root = chatSessionRoot(projectRoot, sessionId);
  fs.mkdirSync(path.join(root, CHAT_ARTIFACTS_DIR), { recursive: true });
  fs.mkdirSync(path.join(root, CHAT_SKILL_OUTPUT_DIR, "tmp"), { recursive: true });
  fs.mkdirSync(path.join(root, CHAT_UPLOADS_DIR), { recursive: true });
  return root;
}

/** `artifacts/` under a workspace root (the chat session root in chat mode). */
export function artifactsRootOf(workspaceRoot: string): string {
  return path.join(workspaceRoot, CHAT_ARTIFACTS_DIR);
}

/** `skill_output/` under a workspace root (the chat session root in chat mode). */
export function skillOutputRootOf(workspaceRoot: string): string {
  return path.join(workspaceRoot, CHAT_SKILL_OUTPUT_DIR);
}

/** The file that makes a folder a chat project: the project record every runtime and client reads. */
export const CHAT_PROJECT_MANIFEST = ".mokun-chat-project.json";

/** `<configDir>/Chat Projects/` — holds the project index and the managed project folders. */
export const CHAT_PROJECTS_DIR = "Chat Projects";
/** `<configDir>/Chat Projects/Projects/` — one folder per managed chat project. */
export const CHAT_PROJECT_FOLDERS_DIR = "Projects";
export const CHAT_PROJECT_INDEX_FILE = "index.json";

/** The id of the seeded shared chat project every install carries. */
export const SHARED_CHAT_PROJECT_ID = "default-chat";
/** The summary the shared chat project is seeded with; a display shows it in the UI language while it is unedited. */
export const SHARED_CHAT_SUMMARY =
  "A general chat space for questions, files, and useful side quests.";

/** The `schemaVersion` a writer stamps on a new `index.json`. @provenance contract */
export const CHAT_PROJECT_INDEX_SCHEMA_VERSION = 4;
/** Every `schemaVersion` a reader that acts on the index (project deletion) accepts. */
export const CHAT_PROJECT_INDEX_READABLE_VERSIONS: readonly number[] = [3, 4];

/** The identity every index entry must carry before anything destructive trusts it. */
export function isChatProjectIdentity(value: unknown): value is { id: string; rootPath: string } {
  return (
    value !== null &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    "rootPath" in value &&
    typeof value.rootPath === "string" &&
    path.isAbsolute(value.rootPath)
  );
}

/**
 * The chat project a workspace root belongs to. A chat session root
 * (`<project>/chats/<sessionId>`) maps to its project; any other root is its
 * own project. Project-level files — the manifest, project instructions,
 * project documents, sibling chats — live there, never in a session folder.
 */
export function chatProjectRootOf(workspaceRoot: string): string {
  const root = path.resolve(workspaceRoot);
  const chatsDir = path.dirname(root);
  if (path.basename(chatsDir) !== CHATS_DIR || !isValidSessionId(path.basename(root))) return root;
  const project = path.dirname(chatsDir);
  return fs.existsSync(path.join(project, CHAT_PROJECT_MANIFEST)) ? project : root;
}
