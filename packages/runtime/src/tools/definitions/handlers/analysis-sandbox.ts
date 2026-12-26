/**
 * What the run_analysis program may touch: the folders the user approved for
 * the call as read grants, and the sandbox options (read roots, plots and data
 * destinations with their checkpoints, `read_document`).
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { approvedExternalReadRoots } from "../../approval/external-read-approval.js";
import { extractDocumentArtifact } from "../../document/extract-artifact.js";
import { unitsForAnchor } from "../../document/anchored-units.js";
import { tablesFromArtifact } from "../../run-analysis/run-analysis-tables.js";
import { resolveWorkspaceToolAbsPath } from "../../../workspace/workspace-path-resolve.js";
import { splitAnalysisRef } from "../../run-analysis/analysis-inputs.js";
import type { AnalysisToolDeps } from "./analysis-tool-handlers.js";
import {
  displayGrantedPath,
  makeWorkspaceGrant,
  resolveGrantedReadPath,
  type GrantPathContext,
  type WorkspaceGrant
} from "../../sandbox-roots.js";

/** A `read` entry is a grant only where the permission plane's approval covers it — never on the argument's word. */
function isUnderApprovedRead(abs: string): boolean {
  return approvedExternalReadRoots().some(
    (root) => abs === root || abs.startsWith(root.endsWith(path.sep) ? root : root + path.sep)
  );
}

export function approvedReadGrants(raw: unknown, workspaceRoot: string): WorkspaceGrant[] {
  const values = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  return values
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => resolveWorkspaceToolAbsPath(value.trim(), workspaceRoot))
    .filter((abs) => existsSync(abs) && isUnderApprovedRead(abs))
    .map((abs) => makeWorkspaceGrant("project-context", abs, "read", "approved for this analysis"));
}

/**
 * What the Python program may touch: read the workspace and the chat's
 * granted folders, read any document through the one document plane
 * (`read_document`), and save data files / images that the host moves into
 * artifacts/data and artifacts/charts — checkpointed like every tool write.
 */
export function analysisSandboxOptions(
  workspaceRoot: string,
  ctx: GrantPathContext,
  deps: AnalysisToolDeps
) {
  const plotsTarget = resolvePlotsTarget(workspaceRoot);
  const dataRel = "artifacts/data";
  return {
    readRoots: [workspaceRoot, ...(ctx.grants ?? []).map((grant) => grant.path)],
    // Relative paths resolve where every other tool resolves them: the chat's
    // working folder when one is attached (`mapPathToWorkingFolder`), else the
    // workspace; globbing the session folder would miss the attached files.
    cwd:
      (ctx.grants ?? []).find((grant) => grant.origin === "working-folder")?.path ?? workspaceRoot,
    workspace: workspaceRoot,
    readDocument: (ref: string) => readDocumentForSandbox(ref, ctx),
    plotsDirAbs: plotsTarget.abs,
    plotsDirRel: plotsTarget.rel,
    beforePlotWrite: (fileName: string) =>
      deps.checkpointManager?.recordBeforeWrite(path.join(plotsTarget.rel, fileName)),
    ...(deps.analysisKernels ? { kernelHost: deps.analysisKernels } : {}),
    dataDirAbs: path.join(workspaceRoot, dataRel),
    dataDirRel: dataRel,
    beforeDataWrite: (fileName: string) =>
      deps.checkpointManager?.recordBeforeWrite(path.join(dataRel, fileName))
  };
}

/** `read_document(ref)` in the sandbox: text, units and tables through the read grants. */
async function readDocumentForSandbox(
  ref: string,
  ctx: GrantPathContext
): Promise<Record<string, unknown>> {
  const { file, anchor } = splitAnalysisRef(ref, ctx);
  const abs = resolveGrantedReadPath(file, ctx);
  if (!existsSync(abs))
    throw new Error(`read_document: ${ref} not found in the workspace or the granted folders`);
  const artifact = await extractDocumentArtifact(abs);
  const units = unitsForAnchor(artifact, anchor);
  const shown = displayGrantedPath(abs, ctx);
  return {
    file: shown,
    kind: artifact.kind,
    text: anchor && units.length > 0 ? units.map((unit) => unit.text).join("\n\n") : artifact.text,
    units: units.map((unit) => ({
      ref: unit.ref ? `${shown}#${unit.ref}` : shown,
      kind: unit.kind,
      index: unit.index,
      ...(unit.title ? { title: unit.title } : {}),
      text: unit.text
    })),
    tables: tablesFromArtifact(artifact, shown, anchor ? { anchor } : {}).map((table) => ({
      name: table.name,
      ref: table.refs[0] ?? shown,
      columns: table.columns,
      rows: table.rows
    })),
    ...(artifact.error ? { error: artifact.error } : {})
  };
}

/** The plot destination: `artifacts/charts` under the workspace (chat session) root. */
function resolvePlotsTarget(workspaceRoot: string): { abs: string; rel: string } {
  return { abs: path.join(workspaceRoot, "artifacts", "charts"), rel: "artifacts/charts" };
}
