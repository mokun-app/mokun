import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  CHAT_LIBRARY_DIR,
  CHAT_SESSION_AREAS,
  CHATS_DIR,
  chatProjectDocumentsRoot
} from "../workspace/chat-session-layout.js";
import { isValidSessionId } from "../workspace/session-id.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "../design/design-pack.js";

import { getChatProject, uniqueProjectId } from "./chat-project-admin.js";
import { findChatProject, saveChatProject } from "../chat/chat-project-index.js";
import { projectsRoot } from "../chat/chat-project-manifest.js";
import type { ProjectRecord } from "../chat/chat-project-types.js";
import { copyProjectTree, prefixRemap, type PathRemap } from "../chat/project-tree-copy.js";

/**
 * Duplicate a chat project as "Save as": a new project with the same design
 * fact, instructions, `DESIGN.md` + `design-system/`, library, project
 * documents and every chat's files (artifacts with their comment pins,
 * uploads, skill output). Conversations stay with the original — their
 * transcripts name the original's files, so the copy would read and edit the
 * wrong project. Each source chat's files land in a fresh chat folder;
 * opening one starts an empty chat there.
 *
 * The copy is built in a staging folder and renamed into place, so a copy
 * that fails half way (full disk, unreadable file) leaves no project behind.
 * Read-only context paths and memory links point outside the project and are
 * carried over as they are; the pending brief and view stamp belong to the
 * original and are not.
 */

const PROJECT_DESIGN_FILE = "DESIGN.md";

/** "<name> copy", then "<name> copy 2", … — unique among the existing names. */
function copyName(name: string, taken: ReadonlySet<string>): string {
  const base = `${name} copy`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function listChats(sourceRoot: string): string[] {
  try {
    return fs.readdirSync(path.join(sourceRoot, CHATS_DIR)).filter(isValidSessionId);
  } catch (error) {
    // A project without chats has nothing more to copy.
    noteSuppressedError("chat-project-duplicate.list-chats", error, "probe");
    return [];
  }
}

/** Fill `stagingRoot` with the project's own files; every chat gets a fresh folder id. */
function copyProjectFiles(sourceRoot: string, stagingRoot: string, targetRoot: string): PathRemap {
  const chats = listChats(sourceRoot).map((chat) => [chat, randomUUID()] as const);
  const remap = prefixRemap([
    [sourceRoot, targetRoot],
    ...chats.map(
      ([from, to]) =>
        [path.join(sourceRoot, CHATS_DIR, from), path.join(targetRoot, CHATS_DIR, to)] as const
    )
  ]);
  const copy = (from: string, to: string): void => {
    if (fs.existsSync(from)) copyProjectTree(from, to, remap);
  };
  const projectEntries = [
    PROJECT_DESIGN_FILE,
    PROJECT_DESIGN_SYSTEM_DIR,
    CHAT_LIBRARY_DIR,
    path.basename(chatProjectDocumentsRoot(sourceRoot)),
    ...CHAT_SESSION_AREAS
  ];
  for (const entry of projectEntries) {
    copy(path.join(sourceRoot, entry), path.join(stagingRoot, entry));
  }
  for (const [from, to] of chats) {
    for (const area of CHAT_SESSION_AREAS) {
      copy(
        path.join(sourceRoot, CHATS_DIR, from, area),
        path.join(stagingRoot, CHATS_DIR, to, area)
      );
    }
  }
  return remap;
}

/** A stored document path that points into the original follows the copy; one that points elsewhere is dropped. */
function copiedDocuments(documents: unknown[], remap: PathRemap): unknown[] {
  return documents.flatMap((entry) => {
    const stored = (entry as { storedPath?: unknown } | null)?.storedPath;
    if (typeof stored !== "string" || !path.isAbsolute(stored)) return [entry];
    const mapped = remap(stored);
    return mapped ? [{ ...(entry as object), storedPath: mapped }] : [];
  });
}

export function duplicateChatProject(
  configDir: string,
  id: string,
  takenNames: ReadonlySet<string>
): ReturnType<typeof getChatProject> {
  const source = findChatProject(configDir, id);
  if (!source) return null;
  const newId = uniqueProjectId(configDir, source.name);
  const root = path.join(projectsRoot(configDir), newId);
  const staging = path.join(projectsRoot(configDir), `.copy-${newId}`);
  let placed = false;
  try {
    fs.mkdirSync(staging, { recursive: true });
    const remap = copyProjectFiles(path.resolve(source.rootPath), staging, root);
    fs.renameSync(staging, root);
    placed = true;
    const now = Date.now() / 1000;
    const record: ProjectRecord = {
      id: newId,
      name: copyName(source.name, takenNames),
      summary: source.summary,
      instructions: source.instructions ?? null,
      pinned: null,
      icon: source.icon ?? null,
      color: source.color ?? null,
      rootPath: root,
      createdAt: now,
      updatedAt: now,
      documents: copiedDocuments(Array.isArray(source.documents) ? source.documents : [], remap),
      readOnlyPaths: Array.isArray(source.readOnlyPaths) ? source.readOnlyPaths : [],
      ...(Array.isArray(source.memoryLinks) && source.memoryLinks.length > 0
        ? { memoryLinks: source.memoryLinks }
        : {}),
      // The fact is copied as it is: a library system was already copied as files above.
      ...(source.design ? { design: source.design } : {}),
      ...(source.designSystem ? { designSystem: source.designSystem } : {}),
      ...(source.importedDesignSystem ? { importedDesignSystem: source.importedDesignSystem } : {})
    };
    saveChatProject(configDir, record);
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    if (placed) fs.rmSync(root, { recursive: true, force: true });
    throw error;
  }
  return getChatProject(configDir, newId);
}
