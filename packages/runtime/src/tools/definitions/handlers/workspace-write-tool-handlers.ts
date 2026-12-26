import { getWriteTools, notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { isNullSpelling } from "../../../agent/airlock/wire-normalizer.js";
import { coerceFileContentArg, coerceJsonArray } from "../../../utils/tool-arg-utils.js";
import { applyAnchoredEditsBatch, type AnchoredFileEdit } from "../../anchored-edit.js";
import { validateWriteTarget } from "../../../workspace/guards.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";
import { resolveWriteSandboxRoots, type WorkspaceGrant } from "../../sandbox-roots.js";
import { appendTmpSkillOutputWriteRecovery } from "../../../skills/skill-output-write-recovery.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import {
  resolveWriteTarget,
  type WriteTarget,
  type WriteTargetProfile
} from "../../artifact/write-target.js";
import type { EditFileResult } from "../../workspace-write/write-results.js";
import { chooseAppendSource, readAppendSourceText } from "./workspace-append-source.js";
import { formatTargetKeys, toolTargetKeys } from "../../tool-arg-targets.js";
import { fileLines } from "../../workspace-write/diff.js";
import { patchNamesAFile } from "../../workspace-write/patch.js";

/** The canonical replace pair; the airlock has already named aliases and typed the text. */
function replacePairOf(
  args: Record<string, unknown>
): { oldText: string; newText: string } | undefined {
  const { old_string: oldText, new_string: newText } = args;
  if (typeof oldText !== "string" || !oldText || typeof newText !== "string") return undefined;
  return { oldText, newText };
}

const WORKSPACE_WRITE_TOOL_NAMES = new Set([
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "workspace_edit_anchored"
]);

export interface WorkspaceWriteToolDeps {
  workspaceRoot: string;
  /** Read-only reference folders — never a write target (see sandbox-roots). */
  readOnlyRoots?: string[];
  /** Session working folder — extra writable sandbox root (chat Cowork). */
  workingFolder?: string | null;
  /** Canonical grant list (wins over the legacy folder pair) — includes the project library. */
  grants?: readonly WorkspaceGrant[];
  sessionId?: string;
  /** Chat session marker — off-scope creates are redirected into artifacts/. */
  deliverableScope?: ChatDeliverableScope | null;
  /** Active skill owns visual output — skip artifacts/ remapping. */
  skillOwnsOutput?: boolean;
  /** Tools this request offers; failure messages name only these. */
  offeredTools?: ReadonlySet<string> | undefined;
}

/**
 * Physical target via the shared resolver — the executor write plane
 * checkpoints exactly this path (see write-target.ts).
 */
function targetFor(
  rawPath: string,
  deps: WorkspaceWriteToolDeps,
  profile: WriteTargetProfile,
  content?: string
): WriteTarget {
  return resolveWriteTarget(
    rawPath,
    {
      workspaceRoot: deps.workspaceRoot,
      ...(deps.grants ? { grants: deps.grants } : {}),
      workingFolder: deps.workingFolder ?? null,
      readOnlyRoots: deps.readOnlyRoots ?? [],
      deliverableScope: deps.deliverableScope ?? null,
      skillOwnsOutput: deps.skillOwnsOutput === true
    },
    profile,
    content
  );
}

/** The typed fact the airlock turns into a `path_redirected` outcome note. */
function attachPathRedirect(
  result: Record<string, unknown>,
  redirect: PathRedirect | undefined
): Record<string, unknown> {
  return redirect ? { ...result, path_redirected: redirect } : result;
}

type ReplaceEdit = { path?: string; oldText: string; newText: string; replaceAll?: boolean };

/** An entry naming no text on either side is a forced-open slot, not an edit. */
function isStubEntry(entry: unknown): boolean {
  if (entry === null || entry === undefined) return true;
  if (typeof entry !== "object") return entry === "";
  const { old_string: oldText, new_string: newText } = entry as Record<string, unknown>;
  return !oldText && !newText;
}

/**
 * Normalize `workspace_replace.edits`. Accepts an array, a JSON-stringified
 * array, or a single edit object (models omit the wrapping `[]`). An entry that
 * names text but no usable pair is listed in `invalid`, never dropped: the
 * batch is one transaction. Key aliases go through the shared edit-arg plane.
 */
function parseReplaceEdits(value: unknown): { edits: ReplaceEdit[]; invalid: number[] } {
  let entries = coerceJsonArray(value);
  if (entries.length === 0 && value && typeof value === "object" && !Array.isArray(value)) {
    entries = [value];
  }
  const edits: ReplaceEdit[] = [];
  const invalid: number[] = [];
  entries.forEach((entry, index) => {
    const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const pair = replacePairOf(row);
    if (!pair) {
      if (!isStubEntry(entry)) invalid.push(index);
      return;
    }
    const replaceAll =
      row.replace_all === true || row.replaceAll === true || row.replace_all === "true";
    const editPath = typeof row.path === "string" && row.path.trim() ? row.path.trim() : undefined;
    edits.push({
      ...pair,
      ...(editPath ? { path: editPath } : {}),
      ...(replaceAll ? { replaceAll: true } : {})
    });
  });
  return { edits, invalid };
}

/** Refuse a batch holding an entry that cannot be applied. */
function unusableEntriesError(invalid: number[], applicable: number): string {
  return JSON.stringify({
    success: false,
    error: `${invalid.map((index) => `edits[${index}]`).join(", ")} lacks a non-empty old_string with a new_string, so nothing was written. Fix or remove it and send the whole call again.`,
    edits_requested: applicable + invalid.length,
    edits_applied: 0
  });
}

function groupReplaceEditsByPath(
  topLevelPath: string,
  edits: Array<{ path?: string; oldText: string; newText: string; replaceAll?: boolean }>
): { ok: true; groups: Map<string, typeof edits> } | { ok: false; error: string } {
  const groups = new Map<string, typeof edits>();
  for (const [index, edit] of edits.entries()) {
    const targetPath = edit.path ?? topLevelPath;
    if (!targetPath) {
      return {
        ok: false,
        error: `edits[${index}] names no file and the call has no top-level path: add \`path\` (top level for one file, or on each edit for several).`
      };
    }
    const bucket = groups.get(targetPath) ?? [];
    bucket.push(edit);
    groups.set(targetPath, bucket);
  }
  return { ok: true, groups };
}

/** Empty `edits: []` is absent (schema noise). Non-empty junk without pairs is malformed. */
function replaceEditsArgIsMalformed(value: unknown, parsedLength: number): boolean {
  if (parsedLength > 0) return false;
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  if (typeof value === "string" && value.trim() === "[]") return false;
  return true;
}

function singleReplaceResponse(result: EditFileResult): Record<string, unknown> {
  return {
    success: result.success,
    path: result.path,
    additions: result.additions,
    deletions: result.deletions,
    ...(result.strategy ? { strategy: result.strategy } : {}),
    ...(result.stored_differs ? { stored_differs: result.stored_differs } : {}),
    ...(result.warning ? { warning: result.warning } : {}),
    ...(result.structure_issues ? { structure_issues: result.structure_issues } : {}),
    ...(result.edited_region ? { edited_region: result.edited_region } : {}),
    ...(result.unchanged ? { unchanged: true } : {}),
    edits_requested: 1,
    edits_applied: result.unchanged ? 0 : 1
  };
}

/** `workspace_append`: the text is `content`, or the text of the `from` file. */
async function appendToFile(
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const rawPath = typeof args.path === "string" ? args.path : "";
  const coerced = coerceFileContentArg(args.content);
  const source = chooseAppendSource(args, coerced.content ?? "");
  if (source.kind === "refused") return JSON.stringify({ success: false, error: source.error });
  let content = source.kind === "text" ? source.text : "";
  if (source.kind === "copy") {
    const copied = await readAppendSourceText(source.from, deps, source.slots);
    if (!copied.ok) return JSON.stringify({ success: false, error: copied.error });
    content = copied.text;
  }
  // Append creates if missing — remapping applies only to new off-scope files. A
  // copy resolves its target without content, exactly as the executor's checkpoint does.
  const { path: filePath, redirect } = targetFor(
    rawPath,
    deps,
    "author",
    source.kind === "copy" ? undefined : content
  );
  const result = await writeTools.append(filePath, content, deps.offeredTools);
  return JSON.stringify(
    attachPathRedirect(
      {
        ...result,
        path: result.path,
        ...(source.kind === "copy" ? { copied_from: source.from } : {}),
        ...(source.kind === "copy" && Object.keys(source.slots).length > 0
          ? { filled_slots: Object.keys(source.slots) }
          : {})
      },
      redirect
    )
  );
}

/** The keys of a classic (non-patch) call: the tool's declared targets without `patch`, plus the single-pair keys. */
function classicEditKeys(): string[] {
  const targets = (toolTargetKeys("workspace_replace") ?? []).filter((key) => key !== "patch");
  return [...targets, "old_string", "new_string"];
}

/** The call's patch text; a slot spelled "None" is no patch, so the call is judged by the fields it does carry. */
function patchOf(args: Record<string, unknown>): string {
  return typeof args.patch === "string" && !isNullSpelling(args.patch) ? args.patch.trim() : "";
}

/** `workspace_replace` with a `patch`: one atomic transaction over its own paths. */
async function applyPatchCall(
  patch: string,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const result = await writeTools.applyPatch(
    patch,
    (patchPath) => targetFor(patchPath, deps, "author").path,
    deps.offeredTools
  );
  return JSON.stringify(result);
}

/** Create a file in the workspace or the working folder. */
async function createFile(
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const rawPath = typeof args.path === "string" ? args.path : "";
  const coerced = coerceFileContentArg(args.content);
  const content = coerced.content ?? "";
  const { path: filePath, redirect } = targetFor(rawPath, deps, "author", content);
  const result = await writeTools.create(filePath, content, deps.offeredTools);
  const scopedResult = attachPathRedirect({ ...result, path: result.path }, redirect);
  // Scratch-write recovery hangs off create, the only whole-file write tool.
  return appendTmpSkillOutputWriteRecovery(
    filePath || rawPath,
    content,
    JSON.stringify({ ...scopedResult, total_lines: fileLines(content).length })
  );
}

/** Replace text in one or several files. */
async function replaceInFiles(
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  const classicKeys = [
    ...(rawPath ? ["path"] : []),
    ...(parseReplaceEdits(args.edits).edits.length > 0 ? ["edits"] : []),
    ...(replacePairOf(args) !== undefined ? ["old_string", "new_string"] : []),
    ...(args.replace_all === true ? ["replace_all"] : [])
  ];
  // Beside classic fields, a patch that names no file is a stub (a grammar can force the
  // slot open), so the call is judged by the fields it does carry.
  const rawPatch = patchOf(args);
  const patch = classicKeys.length > 0 && !patchNamesAFile(rawPatch) ? "" : rawPatch;
  if (patch && classicKeys.length > 0) {
    return JSON.stringify({
      success: false,
      committed: false,
      error: `workspace_replace got \`patch\` together with ${classicKeys.map((key) => `\`${key}\``).join(" and ")}: a call carries either \`patch\` or ${formatTargetKeys(classicEditKeys())} — resend it with only one of them.`
    });
  }
  if (patch) return applyPatchCall(patch, deps, writeTools);
  const { edits: batch, invalid } = parseReplaceEdits(args.edits);
  if (replaceEditsArgIsMalformed(args.edits, batch.length) && !replacePairOf(args)) {
    return JSON.stringify({
      success: false,
      error:
        "edits was provided but no valid entries were found. Each entry needs non-empty old_string + new_string (aliases: oldText/newText, search/replace). Pass edits as an array — a single {old_string,new_string} object is also accepted.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  if (batch.length > 0) {
    if (invalid.length > 0) return unusableEntriesError(invalid, batch.length);
    const grouped = groupReplaceEditsByPath(rawPath, batch);
    if (!grouped.ok) {
      return JSON.stringify({
        success: false,
        error: grouped.error,
        edits_requested: batch.length,
        edits_applied: 0
      });
    }
    const multiFile = grouped.groups.size > 1 || batch.some((edit) => edit.path !== undefined);
    if (multiFile) {
      const scopedBatches = [...grouped.groups.entries()].map(([editPath, editList]) => {
        return {
          relativePath: targetFor(editPath, deps, "author").path,
          edits: editList.map(({ oldText, newText, replaceAll }) => ({
            oldText,
            newText,
            ...(replaceAll ? { replaceAll: true } : {})
          }))
        };
      });
      const result = await writeTools.replaceManyAcrossFiles(scopedBatches, deps.offeredTools);
      return JSON.stringify({
        success: true,
        files: result.files.map((file) => ({
          ...file,
          path: file.path
        })),
        edits_requested: result.edits_requested,
        edits_applied: result.edits_applied
      });
    }

    const singlePath = [...grouped.groups.keys()][0] ?? rawPath;
    const filePath = targetFor(singlePath, deps, "author").path;
    const singleEdits = grouped.groups.get(singlePath) ?? batch;
    const result = await writeTools.replaceMany(
      filePath,
      singleEdits.map(({ oldText, newText, replaceAll }) => ({
        oldText,
        newText,
        ...(replaceAll ? { replaceAll: true } : {})
      })),
      { offered: deps.offeredTools }
    );
    return JSON.stringify({
      ...result,
      path: result.path
    });
  }

  if (!rawPath) {
    return JSON.stringify({
      success: false,
      error: "path is required for a single old_string/new_string replacement.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  const filePath = targetFor(rawPath, deps, "author").path;
  const pair = replacePairOf(args);
  if (!pair) {
    return JSON.stringify({
      success: false,
      error:
        "Provide either old_string + new_string for one replacement, or edits[] with {old_string, new_string} entries for several.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  const result = await writeTools.replace(filePath, pair.oldText, pair.newText, {
    replaceAll: args.replace_all === true || args.replaceAll === true,
    offered: deps.offeredTools
  });
  return JSON.stringify(singleReplaceResponse(result));
}

/** Anchored line edits across files. */
async function editAnchored(
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const writeExtraRoots = resolveWriteSandboxRoots(deps);
  const files = Array.isArray(args.files) ? (args.files as AnchoredFileEdit[]) : [];
  if (files.length === 0) {
    return JSON.stringify({ success: false, error: "files array required" });
  }
  const results = await applyAnchoredEditsBatch(
    files.map((file) => ({
      ...file,
      path: typeof file.path === "string" ? targetFor(file.path, deps, "edit").path : file.path
    })),
    (rel) => validateWriteTarget(workspaceRoot, rel, writeExtraRoots),
    deps.sessionId
  );
  for (const file of files) {
    if (typeof file.path === "string") {
      notifyWorkspaceAgentEdit(workspaceRoot, file.path, deps.sessionId ?? "");
    }
  }
  const allOk = results.every((r) => r.success);
  return JSON.stringify({ success: allOk, results });
}

/** Dispatch workspace write tools. Returns null when `name` is not handled here. */
export async function handleWorkspaceWriteTool(
  name: string,
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps
): Promise<string | null> {
  if (!WORKSPACE_WRITE_TOOL_NAMES.has(name)) return null;

  const { workspaceRoot } = deps;
  // Writes land in the workspace or the working folder — never a read-only root.
  const writeExtraRoots = resolveWriteSandboxRoots(deps);
  const writeTools = getWriteTools(workspaceRoot, writeExtraRoots, deps.sessionId ?? "");
  // Same canonical shape the checkpoint plane extracted its subjects from.
  args = canonicalizePathBearingArgs(name, args);

  if (name === "workspace_create") return createFile(args, deps, writeTools);

  if (name === "workspace_append") return appendToFile(args, deps, writeTools);

  if (name === "workspace_replace") return replaceInFiles(args, deps, writeTools);

  if (name === "workspace_edit_anchored") return editAnchored(args, deps);

  return null;
}
