import { readFile } from "node:fs/promises";
import path from "node:path";

import { validateSandbox } from "../../../workspace/guards.js";
import { didYouMeanHint } from "../../workspace-read/utils.js";

import { getWorkspaceReader, recordWorkspaceRead } from "../../workspace/workspace-tools.js";

import {
  formatErrorEnvelope,
  formatListingEnvelope
} from "../../tool-result/tool-result-envelope.js";
import { withToolResultChrome } from "../../tool-result/tool-result-outcome.js";

import {
  readActiveSkillFile,
  resolveActiveSkillForPath
} from "../../../skills/skill-path-resolve.js";

import {
  readWorkspaceDocument,
  wantsDocumentPlane,
  type DocumentReadRequest
} from "./workspace-document-read.js";
import {
  tryWorkspaceReadVisionResult,
  unseenImageRead
} from "../../workspace/workspace-read-vision.js";
import { isWorkspaceVisionImagePath } from "../../tool-result-vision.js";
import { isNotebookPath, notebookViewFromText } from "../../notebook/notebook-document.js";

import { resolveReadSandboxRoots } from "../../sandbox-roots.js";

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";

/** A read the tool could not do, in the chrome the outcome classifier trusts. */
export function readFailed(message: string): string {
  return withToolResultChrome("failure", message);
}

export function resolveAttachedReadPath(
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string
): string | undefined {
  const abs =
    deps.getLatestAttachmentDocumentPath?.() ?? deps.getLatestAttachmentImagePath?.() ?? null;
  if (!abs) return undefined;
  const rel = path.relative(workspaceRoot, path.resolve(abs));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return abs;
  return rel.split(path.sep).join("/");
}

function isWorkspaceAbsolutePath(filePath: string): boolean {
  const trimmed = filePath.trim();
  return trimmed.startsWith("~/") || path.isAbsolute(trimmed);
}

export function parseUnitIndexArgs(args: Record<string, unknown>): number[] | undefined {
  const raw = args.pages ?? args.slides ?? args.sheets ?? args.units;
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw : [raw];
  const indexes = list
    .map((v) => (typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN))
    .filter((n) => Number.isInteger(n) && n >= 1);
  return indexes.length > 0 ? indexes : undefined;
}

/** When workspace_read misses, read the path from a readable skill package — `read_skill_file`'s reader and rewrites. */
function tryReadActiveSkillFile(filePath: string, deps: WorkspaceReadToolDeps): string | null {
  const skills = deps.readableSkillPaths;
  if (!skills?.length || isWorkspaceAbsolutePath(filePath)) return null;
  try {
    const skill = resolveActiveSkillForPath(filePath, skills);
    return readActiveSkillFile(skill.id, filePath, skills, {
      projectDir: deps.workingFolder ?? deps.workspaceRoot
    });
  } catch (error) {
    noteSuppressedError("workspace-read-tool-handlers.tryReadActiveSkillFile", error, "probe");
    return null;
  }
}

export function extraReadRoots(deps: WorkspaceReadToolDeps): string[] {
  return resolveReadSandboxRoots(deps);
}

function visionDeps(deps: WorkspaceReadToolDeps) {
  return {
    workspaceRoot: deps.workspaceRoot,
    readOnlyRoots: extraReadRoots(deps),
    ...(deps.sessionId ? { sessionId: deps.sessionId } : {}),
    ...(deps.attachImageFromPath ? { attachImageFromPath: deps.attachImageFromPath } : {})
  };
}

export function readDepsForPath(deps: WorkspaceReadToolDeps): WorkspaceReadToolDeps {
  return {
    workspaceRoot: deps.workspaceRoot,
    readOnlyRoots: extraReadRoots(deps),
    ...(deps.workingFolder ? { workingFolder: deps.workingFolder } : {}),
    ...(deps.sessionId ? { sessionId: deps.sessionId } : {}),
    ...(deps.readableSkillPaths ? { readableSkillPaths: deps.readableSkillPaths } : {}),
    ...(deps.attachImageFromPath ? { attachImageFromPath: deps.attachImageFromPath } : {}),
    ...(deps.visionAvailable === false ? { visionAvailable: false as const } : {}),
    ...(deps.noteDocumentsTouched ? { noteDocumentsTouched: deps.noteDocumentsTouched } : {})
  };
}

async function readNotebookCells(
  logicalPath: string,
  physicalPath: string,
  deps: WorkspaceReadToolDeps
): Promise<string | null> {
  try {
    const absPath = validateSandbox(deps.workspaceRoot, physicalPath, extraReadRoots(deps));
    const view = notebookViewFromText(await readFile(absPath, "utf8"), logicalPath);
    if (!view) return null;
    await recordWorkspaceRead(
      deps.workspaceRoot,
      physicalPath,
      extraReadRoots(deps),
      deps.sessionId ?? ""
    );
    return view;
  } catch (error) {
    noteSuppressedError("workspace-read-tool-handlers.readNotebookCells", error, "probe");
    // Unreadable or out of sandbox: the plain reader reports it properly.
    return null;
  }
}

/** What the document plane needs to read a path for its text. */
function textReadContext(deps: WorkspaceReadToolDeps) {
  return {
    workspaceRoot: deps.workspaceRoot,
    readRoots: extraReadRoots(deps),
    ...(deps.noteDocumentsTouched ? { noteDocumentsTouched: deps.noteDocumentsTouched } : {}),
    ...(deps.sessionId ? { sessionId: deps.sessionId } : {})
  };
}

/**
 * Binary documents and ref/unit/vision reads go to the document plane, with the
 * caller's offset/limit applied to the document text.
 */
function windowedRequest(
  documentRequest: DocumentReadRequest,
  readOptions: Record<string, unknown>
): DocumentReadRequest {
  return {
    ...documentRequest,
    ...(typeof readOptions.offset === "number" && !documentRequest.anchor
      ? { offset: readOptions.offset }
      : {}),
    ...(typeof readOptions.limit === "number" && !documentRequest.anchor
      ? { limit: readOptions.limit }
      : {})
  };
}

/** A path neither reader could open: a skill file of that name, else the error with near matches. */
function unreadPathResult(
  logicalPath: string,
  result: { error: string; suggestions?: Parameters<typeof didYouMeanHint>[0] },
  deps: WorkspaceReadToolDeps
): string {
  const skillContent = tryReadActiveSkillFile(logicalPath, deps);
  if (skillContent) return skillContent;
  const hint = didYouMeanHint(result.suggestions);
  const kind = /does not exist/i.test(result.error) ? "not_found" : "error";
  return formatErrorEnvelope(kind, logicalPath, `${result.error}${hint}`);
}

export async function readWorkspacePathContent(
  logicalPath: string,
  physicalPath: string,
  deps: WorkspaceReadToolDeps,
  readOptions: Record<string, unknown>,
  documentRequest: DocumentReadRequest = {}
): Promise<string> {
  // Notebooks read as addressable cells; an offset asks for the raw JSON.
  if (isNotebookPath(physicalPath) && readOptions.offset === undefined) {
    const notebookView = await readNotebookCells(logicalPath, physicalPath, deps);
    if (notebookView) return notebookView;
  }
  const textContext = textReadContext(deps);
  if (deps.visionAvailable === false && isWorkspaceVisionImagePath(logicalPath)) {
    return unseenImageRead(
      logicalPath,
      await readWorkspaceDocument(physicalPath, logicalPath, textContext)
    );
  }
  const documentContext = {
    ...textContext,
    ...(deps.attachImageFromPath ? { attachImageFromPath: deps.attachImageFromPath } : {})
  };
  const vision = await tryWorkspaceReadVisionResult(logicalPath, physicalPath, visionDeps(deps));
  if (vision && !vision.includes("vision attach failed")) return vision;

  const withWindow = windowedRequest(documentRequest, readOptions);
  if (wantsDocumentPlane(physicalPath, withWindow)) {
    const documentText = await readWorkspaceDocument(
      physicalPath,
      logicalPath,
      documentContext,
      withWindow
    );
    if (documentText) return documentText;
  }

  const result = await getWorkspaceReader(deps.workspaceRoot, extraReadRoots(deps)).execute(
    physicalPath,
    readOptions
  );
  if (!result.success) {
    const documentText = await readWorkspaceDocument(
      physicalPath,
      logicalPath,
      documentContext,
      documentRequest
    );
    return documentText || unreadPathResult(logicalPath, result, deps);
  }
  if ("entries" in result) {
    return formatListingEnvelope(logicalPath, result.entries, {
      totalEntries: result.totalEntries,
      truncated: result.truncated
    });
  }
  if (typeof result.content === "string" && result.content.startsWith("Image file:")) {
    const documentText = await readWorkspaceDocument(
      physicalPath,
      logicalPath,
      documentContext,
      documentRequest
    );
    if (documentText) return documentText;
    if (vision?.includes("vision attach failed")) return vision;
  }
  await recordWorkspaceRead(
    deps.workspaceRoot,
    physicalPath,
    extraReadRoots(deps),
    deps.sessionId ?? ""
  ).catch((error: unknown) => {
    noteSuppressedError("workspace-read-tool-handlers.readWorkspacePathContent", error, "probe");
  });
  return result.content;
}
