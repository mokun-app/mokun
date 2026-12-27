/**
 * Chat files — the client-facing catalog of a chat session's files and its
 * project library. Every client (Mac, Tauri, iOS companion) reads these through
 * IPC; none walks the session folders itself. Refs: `chat-file-ref.ts`; the
 * Library page's project catalog: `project-artifacts.ts`.
 */

import fs from "node:fs";
import path from "node:path";

import {
  CHAT_LIBRARY_DIR,
  CHAT_SESSION_AREAS,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import {
  lineageWireFields,
  type DesignHandoffSource,
  type Lineage
} from "../tools/artifact/artifact-lineage.js";
import {
  readEntryLineage,
  sessionLineageReader
} from "../tools/artifact/artifact-lineage-entries.js";
import { lineageFactsReader, type LineageFacts } from "./artifact-lineage-facts.js";
import { readKeptMoves } from "../workspace/chat-kept.js";
import type { LibraryOrigin } from "./library-origin.js";
import { inContextRefs } from "./project-documents.js";
import { chatGeneratedImagesDir } from "../tools/chat-generated-images.js";
import { GENERATED_IMAGES_REF, type ChatFileArea } from "./chat-file-ref.js";
import {
  isChatWorkFile,
  isDesignSeedablePage,
  keptFlags,
  libraryOrigin,
  libraryTops,
  MAX_LISTED_FILES,
  originField,
  promotedUnits,
  promotionUnit,
  walkFiles
} from "./chat-file-walk.js";
import {
  keptFileCategory,
  sessionFileCategory,
  type ChatFileCategory
} from "./chat-file-category.js";

export type { ChatFileCategory } from "./chat-file-category.js";
export { isDesignSeedablePage, promotionUnit, walkFiles } from "./chat-file-walk.js";
export {
  listProjectArtifacts,
  type ProjectArtifactEntry,
  type ProjectArtifactsListing,
  type ProjectArtifactsSource
} from "./project-artifacts.js";
export {
  assertRealContainment,
  chatFileToolPath,
  resolveChatFileAcrossRoots,
  resolveChatFileRef,
  type ChatFileArea,
  type ChatFileRef
} from "./chat-file-ref.js";

export interface ChatFileEntry {
  path: string;
  area: ChatFileArea;
  /** The group a chat's file list shows it in (`chat-file-category.ts`). */
  category: ChatFileCategory;
  absolutePath: string;
  size: number;
  modifiedAt: number;
  /**
   * In the project: a session unit with a library copy taken from it (a copy
   * made before Keep moved files; the unit still sits in the chat), or a library
   * entry a chat kept (`lineage.kept`; "kept by this chat" is `sourceSessionId`
   * equal to the listing's chat).
   */
  promoted?: true;
  /** Kept library file of the listing's chat: the ref it had in the chat (`artifacts/…`), which older messages still name. */
  keptFrom?: string;
  /** The page can be opened in Design (copied into a new design): an HTML page or a PowerPoint file under `artifacts/` or in a kept library entry.  The previews carry the same flag (`ArtifactPreviewPage.canOpenInDesign`). */
  canOpenInDesign?: true;
  /** Library entry: where it was copied from and at which version (`lineage.json`; a copy, never a live link). */
  lineage?: Lineage;
  /** Whether the copy's source changed or vanished, or its copies changed (`chat/artifact-lineage-facts.ts`); data only. */
  lineageFacts?: LineageFacts;
  /** Library entry: the chat it was kept or copied from; the `lineage` source for clients that read this field. */
  sourceSessionId?: string;
  /** Library entry: the design it was handed off from; the `lineage` source for clients that read this field. */
  handedOffFrom?: DesignHandoffSource;
  /** Library entry: where it came from (a chat, a design, an automation or the user); absent when nothing records it (`library-origin.ts`). */
  origin?: LibraryOrigin;
  /** The project keeps the file In context (`project-documents.ts`): listed in every chat's summary, indexed for project search, read-only for the agent. */
  inContext?: true;
}

export interface ChatFilesListing {
  sessionRoot: string;
  libraryRoot: string;
  entries: ChatFileEntry[];
}

/** Every file of the chat session (artifacts, skill output, uploads) and of the project library. */
export function listChatFiles(projectRoot: string, sessionId: string): ChatFilesListing {
  const sessionRoot = chatSessionRoot(projectRoot, sessionId);
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  const tops = libraryTops(libraryRoot);
  const promoted = promotedUnits(tops, sessionId);
  const lineageOf = sessionLineageReader(sessionRoot);
  const factsOf = lineageFactsReader();
  const keptMoves = readKeptMoves(sessionRoot);
  const contextRefs = inContextRefs(projectRoot);
  const entries: ChatFileEntry[] = [];
  const push = (entry: ChatFileEntry) => {
    if (entries.length < MAX_LISTED_FILES) entries.push(entry);
  };

  for (const area of CHAT_SESSION_AREAS) {
    walkFiles(
      path.join(sessionRoot, area),
      area,
      (abs, ref, stat) => {
        const unit = promotionUnit(ref);
        push({
          path: ref,
          area: "session",
          category: sessionFileCategory(ref),
          absolutePath: abs,
          size: stat.size,
          modifiedAt: stat.mtimeMs,
          ...(unit && promoted.has(`${sessionId}/${unit}`) ? { promoted: true as const } : {}),
          ...(isDesignSeedablePage(ref, "session") ? { canOpenInDesign: true as const } : {}),
          ...lineageWireFields(lineageOf(ref)),
          ...factsOf({ projectRoot, sessionRoot, ref, unit }, lineageOf(ref))
        });
      },
      isChatWorkFile
    );
  }
  walkFiles(chatGeneratedImagesDir(sessionId), GENERATED_IMAGES_REF, (abs, ref, stat) => {
    push({
      path: ref,
      area: "session",
      category: sessionFileCategory(ref),
      absolutePath: abs,
      size: stat.size,
      modifiedAt: stat.mtimeMs
    });
  });
  for (const top of tops) {
    walkFiles(
      path.join(libraryRoot, top.name),
      `${CHAT_LIBRARY_DIR}/${top.name}`,
      (abs, ref, stat) => {
        const origin = libraryOrigin(top, ref);
        const kept = keptFlags(top, ref, keptMoves);
        push({
          path: ref,
          area: "library",
          category: keptFileCategory(origin.sourceSessionId === sessionId, kept.keptFrom),
          absolutePath: abs,
          size: stat.size,
          modifiedAt: stat.mtimeMs,
          ...origin,
          ...originField(top, ref),
          ...kept,
          ...(contextRefs.has(ref) ? { inContext: true as const } : {}),
          ...factsOf(
            { projectRoot, entryDir: path.join(libraryRoot, top.name), lineages: top.lineages },
            origin.lineage ?? null
          )
        });
      }
    );
  }
  entries.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return { sessionRoot, libraryRoot, entries };
}

/**
 * The library folder a copy goes to: `wanted`, or `wanted-2`, … when another
 * origin owns that name. A folder `owns` says is the same origin's earlier
 * copy is reused (`updated`).
 */
export function libraryNameFor(
  libraryRoot: string,
  wanted: string,
  owns: (lineage: Lineage | null) => boolean
): { name: string; updated: boolean } {
  for (let n = 1; n < 1000; n += 1) {
    const name = n === 1 ? wanted : `${wanted}-${n}`;
    const dir = path.join(libraryRoot, name);
    if (!fs.existsSync(dir)) return { name, updated: false };
    if (owns(readEntryLineage(dir))) return { name, updated: true };
  }
  throw new Error(`Could not find a free library name for ${wanted}`);
}
