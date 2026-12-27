/**
 * The walk and classification every chat-file catalog shares: the dotfile-free
 * file walk, the library's top-level entries with their lineage and origin
 * fields, and which pages a chat promotes or Design can take over.
 */

import fs from "node:fs";
import path from "node:path";

import { ANALYSIS_SCRIPTS_DIR } from "../tools/run-analysis/analysis-scripts.js";
import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_SKILL_OUTPUT_DIR
} from "../workspace/chat-session-layout.js";
import { lineageWireFields, type Lineage } from "../tools/artifact/artifact-lineage.js";
import {
  lineageCovering,
  readEntryLineages,
  type EntryLineage
} from "../tools/artifact/artifact-lineage-entries.js";
import { keptOriginOf, type KeptMove } from "../workspace/chat-kept.js";
import { hasUserAddedMarker, libraryOriginOf, type LibraryOrigin } from "./library-origin.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ChatFileArea } from "./chat-file-ref.js";

/**
 * Most files one listing carries.
 * @provenance cap
 */
export const MAX_LISTED_FILES = 2_000;

export function walkFiles(
  absoluteDir: string,
  refDir: string,
  visit: (abs: string, ref: string, stat: fs.Stats) => void,
  skip: (ref: string) => boolean = () => false
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("chat-file-walk.walkFiles", error, "probe");
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(absoluteDir, entry.name);
    const ref = `${refDir}/${entry.name}`;
    if (skip(ref)) continue;
    if (entry.isDirectory()) {
      walkFiles(abs, ref, visit, skip);
      continue;
    }
    if (!entry.isFile()) continue;
    try {
      visit(abs, ref, fs.statSync(abs));
    } catch (error) {
      noteSuppressedError("chat-file-walk.walkFiles-2", error, "probe");
      continue; // raced deletion — the file is gone, list the rest
    }
  }
}

export interface LibraryTop {
  name: string;
  lineages: EntryLineage[];
  /** The user put the entry into the library (`library-origin.ts`). */
  userAdded: boolean;
}

/** What a library file says about where it came from: the lineage of the copy it sits in. */
export function libraryOrigin(top: LibraryTop, ref: string): ReturnType<typeof lineageWireFields> {
  const entryRef = `${CHAT_LIBRARY_DIR}/${top.name}`;
  return lineageWireFields(lineageCovering(top.lineages, ref.slice(entryRef.length + 1), entryRef));
}

/** The `origin` field of a library file. */
export function originField(top: LibraryTop, ref: string): { origin?: LibraryOrigin } {
  const origin = libraryOriginOf({
    ref,
    lineage: libraryOrigin(top, ref).lineage ?? null,
    userAdded: top.userAdded
  });
  return origin ? { origin } : {};
}

/** Whether the entry is a file a chat kept (its own lineage says so). */
function isKeptEntry(top: LibraryTop): boolean {
  return top.lineages.some((entry) => entry.root === "" && entry.lineage.kept === true);
}

/** The flags a library file carries because a chat kept it. */
export function keptFlags(
  top: LibraryTop,
  ref: string,
  moves: readonly KeptMove[]
): { promoted?: true; canOpenInDesign?: true; keptFrom?: string } {
  if (!isKeptEntry(top)) return {};
  const from = keptOriginOf(moves, ref);
  return {
    promoted: true as const,
    ...(isDesignSeedablePage(ref, "library", true) ? { canOpenInDesign: true as const } : {}),
    ...(from ? { keptFrom: from } : {})
  };
}

/** The chat a kept or copied library file came from (`ProjectArtifactEntry.sessionId`). */
export function promotedFrom(lineage: Lineage | undefined): { sessionId?: string } {
  return lineage?.source.kind === "chat" && lineage.source.sessionId
    ? { sessionId: lineage.source.sessionId }
    : {};
}

/** The units of chat `sessionId` (any chat: `undefined`) a library entry was promoted from, as `<session>/<unit>`. */
export function promotedUnits(tops: readonly LibraryTop[], sessionId?: string): Set<string> {
  return new Set(
    tops.flatMap((top) =>
      top.lineages.flatMap(({ lineage: { source } }) =>
        source.kind === "chat" &&
        source.sessionId &&
        source.ref &&
        (sessionId === undefined || source.sessionId === sessionId)
          ? [`${source.sessionId}/${source.ref}`]
          : []
      )
    )
  );
}

/** The library's top-level entries with their lineages. */
export function libraryTops(libraryRoot: string): LibraryTop[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(libraryRoot, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("chat-file-walk.libraryTops", error, "probe");
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => ({
      name: entry.name,
      lineages: readEntryLineages(path.join(libraryRoot, entry.name)),
      userAdded: hasUserAddedMarker(path.join(libraryRoot, entry.name))
    }));
}

/**
 * Work files, not deliverables: skill scratch and run_analysis programs (kept
 * for re-runs and repairs) stay out of every chat file listing.
 */
export function isChatWorkFile(ref: string): boolean {
  return ref === `${CHAT_SKILL_OUTPUT_DIR}/tmp` || ref === ANALYSIS_SCRIPTS_DIR;
}

/** The folder a promotion copies: `artifacts/<folder>` for a file in a folder, else the file itself. */
export function promotionUnit(ref: string): string | null {
  const segments = ref.split("/");
  const top = segments[0];
  if (top !== CHAT_ARTIFACTS_DIR && top !== CHAT_SKILL_OUTPUT_DIR) return null;
  if (segments.length < 2) return null;
  return segments.slice(0, 2).join("/");
}

/**
 * Whether the file `ref` of `area` is a page Design can take over: an HTML page
 * or a PowerPoint file (`.pptx`, which becomes a deck) of a chat's `artifacts/`,
 * or of a library entry a chat kept (`kept`: its lineage says so).
 */
export function isDesignSeedablePage(ref: string, area: ChatFileArea, kept = false): boolean {
  const page = /\.(?:html?|pptx)$/i.test(ref);
  if (area === "library") return kept && page && ref.split("/").length > 2;
  const unit = promotionUnit(ref);
  return !!unit && unit.startsWith(`${CHAT_ARTIFACTS_DIR}/`) && page;
}
