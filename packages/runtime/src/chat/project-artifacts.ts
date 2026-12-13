/**
 * The Library page's catalog: every project library file plus the
 * deliverables of every chat of each project.
 */

import fs from "node:fs";
import path from "node:path";

import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_SKILL_OUTPUT_DIR,
  CHATS_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "./chat-session-layout.js";
import { lineageWireFields, sessionLineageReader } from "./artifact-lineage.js";
import { lineageFactsReader } from "./artifact-lineage-facts.js";
import {
  isChatWorkFile,
  isDesignSeedablePage,
  keptFlags,
  libraryOrigin,
  libraryTops,
  MAX_LISTED_FILES,
  originField,
  promotedFrom,
  promotedUnits,
  promotionUnit,
  walkFiles,
  type LibraryTop
} from "./chat-file-walk.js";
import type { ChatFileArea } from "./chat-file-ref.js";
import type { ChatFileEntry } from "./chat-files.js";
import { inContextRefs, storedDocumentFiles } from "./project-documents.js";
import { isValidSessionId } from "./session-id.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * One deliverable of a chat project for the Library page: a project library
 * file, or a file a chat produced (`artifacts/…`, `skill_output/…` — never
 * uploads or work files). Refs are relative to the owning chat (`sessionId`)
 * or the project (`library/…`), exactly as `listChatFiles` reports them.
 */
export interface ProjectArtifactEntry extends Omit<ChatFileEntry, "area"> {
  /**
   * `document`: a copy attached before files could be marked In context
   * (`<project>/documents/…`; `path` is relative to the project, `inContext` is
   * true, `origin` is the user). It has no chat-file ref: open it by `absolutePath`.
   */
  area: ChatFileArea | "document";
  projectId: string;
  /** Session entries: the chat that made it. Library entries: the chat it was promoted from. */
  sessionId?: string;
  /** HTML artifacts: the structured spec its manifest declares (a dashboard, a whiteboard). */
  specKind?: "dashboard" | "whiteboard";
}

export interface ProjectArtifactsSource {
  projectId: string;
  projectRoot: string;
}

export interface ProjectArtifactsListing {
  /** Newest first, at most `limit`. */
  entries: ProjectArtifactEntry[];
  /** More files existed than `limit`; the oldest were left out. */
  truncated: boolean;
}

/** Areas of a chat that hold deliverables (uploads are the user's, not the chat's). */
const DELIVERABLE_AREAS = [CHAT_ARTIFACTS_DIR, CHAT_SKILL_OUTPUT_DIR] as const;
const HTML_PAGE = /\.x?html?$/i;

/** The spec kind an HTML artifact's manifest points at (`.mokun/<name>.artifact.json`). */
function artifactSpecKind(abs: string): ProjectArtifactEntry["specKind"] {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(path.dirname(abs), ".mokun", `${path.basename(abs)}.artifact.json`),
        "utf8"
      )
    ) as { spec?: { kind?: unknown } } | null;
    const kind = manifest?.spec?.kind;
    return kind === "dashboard" || kind === "whiteboard" ? kind : undefined;
  } catch (error) {
    noteSuppressedError("chat-files.artifactSpecKind", error, "probe");
    return undefined; // no manifest: a page the chat wrote directly
  }
}

/** Valid session ids among a project's `chats/` folders. */
function projectChatIds(projectRoot: string): string[] {
  try {
    return fs
      .readdirSync(path.join(projectRoot, CHATS_DIR), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && isValidSessionId(entry.name))
      .map((entry) => entry.name);
  } catch (error) {
    noteSuppressedError("chat-files.projectChatIds", error, "probe");
    return [];
  }
}

/** What scanning one project's files needs: its roots, the library's entries and the shared readers. */
interface ProjectScan {
  projectId: string;
  root: string;
  libraryRoot: string;
  tops: readonly LibraryTop[];
  promoted: ReadonlySet<string>;
  contextRefs: ReadonlySet<string>;
  factsOf: ReturnType<typeof lineageFactsReader>;
  add: (entry: ProjectArtifactEntry, abs: string) => void;
}

/** The deliverables of every chat of the project (artifacts and skill output). */
function addChatDeliverables(scan: ProjectScan): void {
  const { projectId, root, promoted, factsOf, add } = scan;
  for (const sessionId of projectChatIds(root)) {
    const sessionRoot = chatSessionRoot(root, sessionId);
    const lineageOf = sessionLineageReader(sessionRoot);
    for (const area of DELIVERABLE_AREAS) {
      walkFiles(
        path.join(sessionRoot, area),
        area,
        (abs, ref, stat) => {
          const unit = promotionUnit(ref);
          add(
            {
              path: ref,
              area: "session",
              absolutePath: abs,
              size: stat.size,
              modifiedAt: stat.mtimeMs,
              projectId,
              sessionId,
              ...(unit && promoted.has(`${sessionId}/${unit}`) ? { promoted: true as const } : {}),
              ...(isDesignSeedablePage(ref, "session") ? { canOpenInDesign: true as const } : {}),
              ...lineageWireFields(lineageOf(ref)),
              ...factsOf({ projectRoot: root, sessionRoot, ref, unit }, lineageOf(ref))
            },
            abs
          );
        },
        isChatWorkFile
      );
    }
  }
}

/** Every file of the project's library. */
function addLibraryFiles(scan: ProjectScan): void {
  const { projectId, root, libraryRoot, tops, contextRefs, factsOf, add } = scan;
  for (const top of tops) {
    walkFiles(
      path.join(libraryRoot, top.name),
      `${CHAT_LIBRARY_DIR}/${top.name}`,
      (abs, ref, stat) => {
        add(
          {
            path: ref,
            area: "library",
            absolutePath: abs,
            size: stat.size,
            modifiedAt: stat.mtimeMs,
            projectId,
            ...libraryOrigin(top, ref),
            ...originField(top, ref),
            ...promotedFrom(libraryOrigin(top, ref).lineage),
            ...keptFlags(top, ref, []),
            ...(contextRefs.has(ref) ? { inContext: true as const } : {}),
            ...factsOf(
              {
                projectRoot: root,
                entryDir: path.join(libraryRoot, top.name),
                lineages: top.lineages
              },
              libraryOrigin(top, ref).lineage ?? null
            )
          },
          abs
        );
      }
    );
  }
}

/** Copies attached before files could be marked In context. */
function addStoredDocuments(scan: ProjectScan): void {
  for (const document of storedDocumentFiles(scan.root)) {
    scan.add(
      {
        path: document.path,
        area: "document",
        absolutePath: document.absolutePath,
        size: document.size,
        modifiedAt: document.modifiedAt,
        projectId: scan.projectId,
        origin: { kind: "user" },
        inContext: true
      },
      document.absolutePath
    );
  }
}

/**
 * The Library page's catalog: every project library file plus the
 * deliverables of every chat of each project (same exclusions as
 * `listChatFiles`), newest first, capped at `limit`.
 */
export function listProjectArtifacts(
  sources: readonly ProjectArtifactsSource[],
  limit: number = MAX_LISTED_FILES
): ProjectArtifactsListing {
  const entries: ProjectArtifactEntry[] = [];
  const factsOf = lineageFactsReader();
  const seenRoots = new Set<string>();
  const add = (entry: ProjectArtifactEntry, abs: string) => {
    if (HTML_PAGE.test(abs)) {
      const specKind = artifactSpecKind(abs);
      if (specKind) entry.specKind = specKind;
    }
    entries.push(entry);
  };
  for (const { projectId, projectRoot } of sources) {
    const root = path.resolve(projectRoot);
    if (seenRoots.has(root)) continue;
    seenRoots.add(root);
    const libraryRoot = chatProjectLibraryRoot(root);
    const tops = libraryTops(libraryRoot);
    const scan: ProjectScan = {
      projectId,
      root,
      libraryRoot,
      tops,
      promoted: promotedUnits(tops),
      contextRefs: inContextRefs(root),
      factsOf,
      add
    };
    addChatDeliverables(scan);
    addLibraryFiles(scan);
    addStoredDocuments(scan);
  }
  entries.sort((a, b) => b.modifiedAt - a.modifiedAt || a.path.localeCompare(b.path));
  return { entries: entries.slice(0, limit), truncated: entries.length > limit };
}
