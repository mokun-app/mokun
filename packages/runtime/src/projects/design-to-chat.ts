import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  DesignRefusalError,
  refuse,
  type DesignDepsResult,
  type DesignErrorCode
} from "../design/design-error.js";
import { handoffTargetProblem } from "./design-handoff.js";
import {
  normalizeDesignProjectFact,
  type DesignProjectFact
} from "../tools/artifact/design-project.js";
import { isDesignOutputType } from "../contracts/design-output-type.js";
import {
  seedDesignFromChatPage,
  seedDesignFromWorkspacePage,
  type ChatPageSeed
} from "./design-chat-seed.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { writeDesignToLibrary } from "./design-chat-handoff.js";
import type { LineageSource } from "../tools/artifact/artifact-lineage.js";

import {
  chatProjectSummary,
  createChatProject,
  type ChatProjectSummary
} from "./chat-project-admin.js";
import { withReadOnlyPath } from "./chat-project-read-only-paths.js";
import { withRepoSystem } from "./design-folder-system.js";
import { recordDesignSourceBaseline } from "./design-source-sync.js";
import {
  findChatProject,
  readChatProjectIndex,
  removeChatProjectFromIndex,
  saveChatProject
} from "../chat/chat-project-index.js";
import type { ProjectRecord } from "../chat/chat-project-types.js";
import { findDesignFolder } from "../chat/design-folder-index.js";

/**
 * Designs and chat projects hand work to each other, always as a copy:
 * `handOffDesignToChatProject` puts a design into a chat project's library;
 * `openInDesign` starts a design from a page of a chat; `openRepoInDesign`
 * starts one from a code workspace. Pages and systems are copies — the design's
 * `origin` and the library entry's provenance only say where they came from.
 * The one live link is the repo itself, attached to the design read-only
 * (`readOnlyPaths`), which nothing here ever writes to.
 */

function refused(code: DesignErrorCode): DesignDepsResult {
  const { error } = refuse(code);
  return { success: false, error, code };
}

/** Hand a design to a chat project: its newest pages and system as `library/<name>/` there. */
export function handOffDesignToChatProject(
  configDir: string,
  input: { id: string; targetProjectId: string }
): DesignDepsResult & { path?: string; absolutePath?: string; openRef?: string } {
  const design = findChatProject(configDir, input.id);
  const fact = normalizeDesignProjectFact(design?.design);
  const target = findChatProject(configDir, input.targetProjectId);
  if (!design || !fact || !target || !fs.existsSync(target.rootPath)) {
    return refused("project_not_found");
  }
  // A design is not a place to keep a design's copy, and a design never hands off to itself.
  if (target.id === design.id || normalizeDesignProjectFact(target.design)) {
    return refused("invalid_params");
  }
  const folder = fact.folderId ? findDesignFolder(configDir, fact.folderId) : undefined;
  try {
    const copy = writeDesignToLibrary({
      designRoot: design.rootPath,
      designProjectId: design.id,
      designName: design.name,
      ...(folder ? { folderName: folder.name } : {}),
      targetProjectId: target.id,
      targetRoot: target.rootPath
    });
    if (!copy) return refused("no_pages");
    return {
      success: true,
      path: copy.ref,
      absolutePath: copy.dir,
      ...(copy.openRef ? { openRef: copy.openRef } : {})
    };
  } catch (error) {
    return { ...refused("save_failed"), error: unknownErrorMessage(error) };
  }
}

/** The medium a seeded design takes: a stated one stands, `auto` becomes the seed's own. */
function seededOutputType(fact: DesignProjectFact, seed: ChatPageSeed): DesignProjectFact {
  return fact.outputType === "auto" && seed.outputType
    ? { ...fact, outputType: seed.outputType }
    : fact;
}

/** What an "Open in Design" answers: the design it made, or — nothing made — the one that already came from the same source. */
export type OpenInDesignResult = DesignDepsResult & {
  project?: ChatProjectSummary;
  existingDesignId?: string;
};

/** The design the same source already made, as the result that offers it instead of a duplicate. */
function existingDesign(
  configDir: string,
  matches: (fact: DesignProjectFact) => boolean
): OpenInDesignResult | undefined {
  const record = readChatProjectIndex(configDir).projects.find((project) => {
    const fact = normalizeDesignProjectFact(project.design);
    return fact !== null && matches(fact);
  });
  return record
    ? { success: true, existingDesignId: record.id, project: chatProjectSummary(record) }
    : undefined;
}

/**
 * Create a design seeded with the page `ref` of a chat; its first chat opens
 * on the copy. A design that already came from this page is answered as
 * `existingDesignId` and nothing is made, unless `duplicate` asks for another.
 */
export function openInDesign(
  configDir: string,
  input: {
    sessionId: string;
    projectRoots: readonly string[];
    ref: string;
    folderId?: string;
    name?: string;
    brief?: string;
    duplicate?: boolean;
  }
): OpenInDesignResult {
  const roots = input.projectRoots.map((root) => path.resolve(root));
  const source = readChatProjectIndex(configDir).projects.find((project) =>
    roots.includes(path.resolve(project.rootPath))
  );
  if (!source) return refused("project_not_found");
  if (input.folderId && !findDesignFolder(configDir, input.folderId)) {
    return refused("project_not_found");
  }
  const existing = input.duplicate
    ? undefined
    : existingDesign(
        configDir,
        ({ origin }) =>
          origin?.kind === "chat" &&
          origin.projectId === source.id &&
          origin.sessionId === input.sessionId &&
          origin.ref === input.ref
      );
  if (existing) return existing;
  const created = createChatProject(configDir, {
    name: input.name?.trim() || "Design",
    design: { outputType: "auto", ...(input.folderId ? { folderId: input.folderId } : {}) }
  });
  const record = findChatProject(configDir, created.id);
  const fact = normalizeDesignProjectFact(record?.design);
  if (!record || !fact) return refused("save_failed");
  const seedSessionId = randomUUID();
  try {
    const seed = seedDesignFromChatPage({
      projectRoots: roots,
      sessionId: input.sessionId,
      ref: input.ref,
      sourceProjectId: source.id,
      designProjectId: record.id,
      designRoot: record.rootPath,
      designSessionId: seedSessionId
    });
    const seeded = {
      ...record,
      name: input.name?.trim() || seed.title || path.basename(seed.ref).replace(/\.html?$/i, ""),
      ...(input.brief?.trim() ? { pendingBrief: input.brief.trim() } : {}),
      seedSessionId,
      design: {
        ...seededOutputType(fact, seed),
        ...(seed.source ? { origin: seed.source } : {})
      }
    };
    saveChatProject(configDir, seeded);
    return { success: true, project: chatProjectSummary(seeded) };
  } catch (error) {
    return discardNewDesign(configDir, record, "page_not_found", error);
  }
}

/** The new design never existed: only what this call wrote is on disk, and it goes. */
function discardNewDesign(
  configDir: string,
  record: ProjectRecord,
  code: DesignErrorCode,
  error: unknown
): DesignDepsResult {
  fs.rmSync(record.rootPath, { recursive: true, force: true });
  removeChatProjectFromIndex(configDir, record.id);
  if (error instanceof DesignRefusalError) {
    const { error: text, code: refusedCode, args } = error.refusal;
    return { success: false, error: text, code: refusedCode, ...(args ? { args } : {}) };
  }
  return { ...refused(code), error: unknownErrorMessage(error) };
}

/** `record` with the workspace it was started from; a seeded page adds itself (`seed.source`). */
function withWorkspaceOrigin(record: ProjectRecord, source: LineageSource): ProjectRecord {
  const fact = normalizeDesignProjectFact(record.design);
  return fact ? { ...record, design: { ...fact, origin: source } } : record;
}

/**
 * Create a design from a code workspace: the repo attached read-only as a
 * source, its design system (`loadCodeDesignSystem`: root `DESIGN.md` with
 * `design-system/` beside it, else the newest hand-off) copied into the
 * design, and `seedPage` (an HTML page inside the repo) copied in as the first
 * chat's page. The mirror of `writeDesignHandoff`; the repo is never written.
 */
export function openRepoInDesign(
  configDir: string,
  input: {
    workspaceRoot: string;
    seedPage?: string;
    outputType?: string;
    name?: string;
    folderId?: string;
    duplicate?: boolean;
  }
): OpenInDesignResult {
  const outputType = input.outputType ?? "auto";
  if (!isDesignOutputType(outputType)) return refused("invalid_params");
  const problem = handoffTargetProblem(input.workspaceRoot, configDir);
  if (problem) return refused(problem);
  if (input.folderId && !findDesignFolder(configDir, input.folderId)) {
    return refused("project_not_found");
  }
  const repoPath = path.resolve(input.workspaceRoot);
  const existing = input.duplicate
    ? undefined
    : existingDesign(
        configDir,
        ({ origin }) =>
          origin?.kind === "workspace" && origin.path === repoPath && origin.ref === input.seedPage
      );
  if (existing) return existing;
  const repoName = path.basename(repoPath) || "Design";
  const created = createChatProject(configDir, {
    name: input.name?.trim() || repoName,
    design: { outputType, ...(input.folderId ? { folderId: input.folderId } : {}) }
  });
  const record = findChatProject(configDir, created.id);
  const fact = normalizeDesignProjectFact(record?.design);
  if (!record || !fact) return refused("save_failed");
  let next: ProjectRecord = record;
  try {
    const { entries, ...attached } = withReadOnlyPath(
      record.readOnlyPaths,
      input.workspaceRoot,
      repoName
    );
    if (!entries) throw new Error(attached.error ?? "the workspace could not be attached");
    next = withRepoSystem({ ...record, readOnlyPaths: entries }, fact, {
      path: path.resolve(attached.path ?? input.workspaceRoot),
      title: repoName
    });
    next = withWorkspaceOrigin(next, { kind: "workspace", path: repoPath });
    if (next.design?.repoSystem) recordDesignSourceBaseline(next);
  } catch (error) {
    return discardNewDesign(configDir, record, "save_failed", error);
  }
  if (!input.seedPage) {
    saveChatProject(configDir, next);
    return { success: true, project: chatProjectSummary(next) };
  }
  const seedSessionId = randomUUID();
  try {
    const seed = seedDesignFromWorkspacePage({
      workspaceRoot: input.workspaceRoot,
      page: input.seedPage,
      designProjectId: record.id,
      designRoot: record.rootPath,
      designSessionId: seedSessionId
    });
    const withOrigin = seed.source ? withWorkspaceOrigin(next, seed.source) : next;
    const typed = normalizeDesignProjectFact(withOrigin.design);
    const seeded = {
      ...withOrigin,
      ...(typed ? { design: seededOutputType(typed, seed) } : {}),
      name: input.name?.trim() || seed.title || repoName,
      seedSessionId
    };
    saveChatProject(configDir, seeded);
    return { success: true, project: chatProjectSummary(seeded) };
  } catch (error) {
    return discardNewDesign(configDir, record, "page_not_found", error);
  }
}
