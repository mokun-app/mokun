/**
 * What the Chats tab's overview column says about a project, from facts the client already holds
 * (Swift `ProjectHomeGlance`): the instructions as edited, the context the project holds (only what
 * is set), and its latest files.
 */

import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import {
  knowledgeCountsText,
  type KnowledgeIndexStatus
} from "../../domain/knowledge-index-presentation.js";
import { workspacePathKey } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { isInContextEntry, libraryOriginOf, type LibraryEntry } from "../library/library-model.js";
import { trimTrailing } from "../../domain/char-trim.js";

/** How many recent files the overview names before "All N". @provenance design (Swift `recentFilesShown`) */
export const RECENT_FILES_SHOWN = 4;

/** What the Context card has no row for yet, in the order it is worth adding. */
export type ContextGap = "workingFolder" | "readOnlyFolder" | null;

export interface ProjectGlance {
  instructionPreview: string | null;
  /** Files the project keeps In context. */
  contextFileCount: number;
  readOnlyPathCount: number;
  /** The working folder as the person knows it (home abbreviated); null when none is set. */
  workingFolderPath: string | null;
  /** Null while the runtime has not answered; zero is a fact nobody needs listed. */
  memoryCount: number | null;
  indexFileCount: number | null;
  /** The document index is switched off (a code workspace says so; a project leaves the row out). */
  indexOff?: boolean;
  /** Folders linked to the index besides the project folder itself. */
  linkedFolderCount?: number;
  /** False: the overview has no Recent files card (a code workspace's files are its Changes). */
  showsRecentFiles?: boolean;
  /** The one thing worth adding to the Context card, if any. */
  gap: ContextGap;
  /** Every file of the listing: the number the Files tab and "All N" both show. */
  fileCount: number;
  /** The latest files of the project, saved or not, in the listing's (newest first) order. */
  recentFiles: LibraryEntry[];
}

/** Whether the Context card has a row or a suggestion to show; an empty card is left out. */
export function glanceHasContext(glance: ProjectGlance): boolean {
  return (
    glance.contextFileCount > 0 ||
    glance.workingFolderPath !== null ||
    glance.readOnlyPathCount > 0 ||
    (glance.memoryCount ?? 0) > 0 ||
    glance.indexFileCount !== null ||
    glance.indexOff === true ||
    (glance.linkedFolderCount ?? 0) > 0 ||
    glance.gap !== null
  );
}

/** `path` with the home directory written as `~`, whatever its separators or (Windows) case. */
export function abbreviateHome(path: string, home: string): string {
  const base = trimTrailing(home, "\\/");
  if (!base) return path;
  const plain = path.replace(/^\\\\\?\\(?!UNC\\)/i, "");
  const rest = plain.slice(base.length);
  const inside =
    workspacePathKey(plain.slice(0, base.length)) === workspacePathKey(base) &&
    (rest === "" || /^[\\/]/.test(rest));
  return inside ? `~${rest}` : path;
}

/** How much of an instruction file the home shows. @provenance design (Swift `WorkspaceInstructionFile.previewByteLimit`) */
export const INSTRUCTION_PREVIEW_LIMIT = 16 * 1024;
/** Lines of the instruction file the overview card shows. @provenance design (Swift `ProjectHomeGlanceView` line limit) */
const GLANCE_LINES = 5;

/** The start of an instruction file's text, and whether the file goes on. */
export function instructionExcerpt(text: string): { text: string; isCut: boolean } {
  if (text.length <= INSTRUCTION_PREVIEW_LIMIT) return { text, isCut: false };
  let end = INSTRUCTION_PREVIEW_LIMIT;
  // Never end between the halves of a surrogate pair.
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { text: text.slice(0, end), isCut: true };
}

/** The first lines of an instruction file for the overview card; null for a blank file. */
export function instructionGlanceText(text: string): string | null {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length === 1 && lines[0] === "") return null;
  return lines.slice(0, GLANCE_LINES).join("\n");
}

export function projectGlance(input: {
  project: Pick<ChatProjectSummary, "readOnlyPathCount" | "workingFolder">;
  instructions: string;
  memoryCount: number | null;
  indexStatus: KnowledgeIndexStatus | null;
  libraryEntries: readonly LibraryEntry[];
  homeDir?: string;
}): ProjectGlance {
  const text = input.instructions.trim();
  const readOnlyPathCount = input.project.readOnlyPathCount ?? 0;
  const folder = input.project.workingFolder;
  return {
    instructionPreview: text.length > 0 ? text : null,
    contextFileCount: input.libraryEntries.filter(isInContextEntry).length,
    readOnlyPathCount,
    workingFolderPath: folder ? abbreviateHome(folder.path, input.homeDir ?? "") : null,
    memoryCount: input.memoryCount,
    indexFileCount:
      input.indexStatus?.enabled === true && input.indexStatus.fileCount > 0
        ? input.indexStatus.fileCount
        : null,
    gap: !folder ? "workingFolder" : readOnlyPathCount === 0 ? "readOnlyFolder" : null,
    fileCount: input.libraryEntries.length,
    recentFiles: input.libraryEntries.slice(0, RECENT_FILES_SHOWN)
  };
}

/** How many files each chat made: the ones still in it and the ones it saved to the project. */
export function chatFileCounts(entries: readonly LibraryEntry[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    // A saved file lists twice (the chat's and the project's copy): count the project's.
    if (entry.area === "session" && entry.promoted === true) continue;
    const origin = libraryOriginOf(entry);
    if (origin?.kind !== "chat") continue;
    counts.set(origin.sessionId, (counts.get(origin.sessionId) ?? 0) + 1);
  }
  return counts;
}

/** The Sources section's one read-only line about the index. */
export function indexStatusLine(status: KnowledgeIndexStatus): string {
  return status.enabled
    ? knowledgeCountsText(status.fileCount, status.chunkCount)
    : uiText("projectHome.indexOff");
}

/** The project's open chats (archived ones stay out), in the runtime's order. */
export function projectChats(
  sessions: readonly SessionSummary[],
  projectId: string
): SessionSummary[] {
  return sessions.filter(
    (session) => session.projectId === projectId && session.archivedAt === undefined
  );
}
