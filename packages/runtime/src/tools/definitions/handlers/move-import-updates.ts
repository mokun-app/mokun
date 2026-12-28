/**
 * The import side of `workspace_move`: which files name the old path, whether
 * the call may change them, and what the result says about them.
 */

import path from "node:path";

import {
  announceMove,
  applyMoveImports,
  findMoveImports,
  type MoveImports
} from "../../../lsp/move-imports.js";
import { asStringArray } from "../../../utils/tool-arg-utils.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { validateWriteTarget } from "../../../workspace/guards.js";
import { resolveWriteSandboxRoots, type WorkspaceGrant } from "../../sandbox-roots.js";

/** @provenance cap */
const LISTED_IMPORTING_FILES = 20;

export interface MoveImportDeps {
  workspaceRoot: string;
  readOnlyRoots?: string[];
  workingFolder?: string | null;
  grants?: readonly WorkspaceGrant[];
  beforeWrite: (physicalPath: string) => void;
}

export interface PlannedMoveImports {
  /** The call must stop before anything is written. */
  refusal?: string;
  /** Files the call rewrites, under the path they have after the move. */
  updated: string[];
  /** What the tool result says about imports. */
  report: Record<string, unknown>;
  /** Writes the new paths; the result puts the old texts back when the move fails. */
  apply: () => Promise<() => Promise<void>>;
  announce: () => Promise<void>;
}

function isInside(target: string, folder: string): boolean {
  return target === folder || target.startsWith(folder + path.sep);
}

function listed(files: readonly string[]): string {
  const rest = files.length - LISTED_IMPORTING_FILES;
  return `${files.slice(0, LISTED_IMPORTING_FILES).join(", ")}${rest > 0 ? `, and ${rest} more` : ""}`;
}

/** Without a scope the call only reports the files that still name the old path. */
function reportOnly(imports: MoveImports): Record<string, unknown> {
  if (imports.files.length === 0) return {};
  return {
    imports: `Not updated. ${imports.files.length} file(s) have import paths that no longer fit: ${listed(imports.files)}. Fix them, or next time pass update_imports.`
  };
}

export async function planMoveImports(
  args: Record<string, unknown>,
  deps: MoveImportDeps,
  move: { fromAbs: string; toAbs: string }
): Promise<PlannedMoveImports> {
  const { workspaceRoot } = deps;
  const { fromAbs, toAbs } = move;
  const imports = await findMoveImports({ workspaceRoot, fromAbs, toAbs });
  const announce = async (): Promise<void> => {
    try {
      await announceMove(imports, fromAbs, toAbs);
    } catch (error) {
      noteSuppressedError("move-import-updates.announce", error, "best-effort");
    }
  };
  const nothing = { updated: [], apply: () => Promise.resolve(() => Promise.resolve()), announce };
  const roots = resolveWriteSandboxRoots(deps);
  const validate = (rel: string): string => validateWriteTarget(workspaceRoot, rel, roots);
  // A scope only bounds the edit; each file inside it is validated as a write target.
  const scopes = asStringArray(args.update_imports, 32).map((scope) =>
    path.resolve(workspaceRoot, scope)
  );
  if (scopes.length === 0) return { ...nothing, report: reportOnly(imports) };

  const allowed = [fromAbs, ...scopes];
  const outside = imports.files.filter((rel) => {
    const absPath = path.resolve(workspaceRoot, rel);
    return !allowed.some((scope) => isInside(absPath, scope));
  });
  if (outside.length > 0) {
    return {
      ...nothing,
      report: {},
      refusal: `${outside.length} file(s) outside update_imports also import the old path: ${listed(outside)}. Nothing was moved; add them to update_imports and move again.`
    };
  }
  const updated = imports.files.map((rel) => {
    const absPath = path.resolve(workspaceRoot, rel);
    if (!isInside(absPath, fromAbs)) return rel;
    return path.relative(workspaceRoot, path.join(toAbs, path.relative(fromAbs, absPath)));
  });
  const incomplete = imports.unavailable ? `May be incomplete: ${imports.unavailable}.` : "";
  const outcome =
    updated.length > 0
      ? `Updated in ${updated.length} file(s): ${listed(updated)}.`
      : incomplete
        ? "Not updated."
        : "No file imports the old path.";
  return {
    updated,
    report: { imports: [outcome, incomplete].filter(Boolean).join(" ") },
    apply: () =>
      updated.length > 0
        ? applyMoveImports(workspaceRoot, imports, validate, { beforeWrite: deps.beforeWrite })
        : nothing.apply(),
    announce
  };
}
