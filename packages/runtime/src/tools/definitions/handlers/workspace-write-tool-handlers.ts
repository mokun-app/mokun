import { getWriteTools, notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { coerceFileContentArg } from "../../../utils/tool-arg-utils.js";
import { applyAnchoredEditsBatch, type AnchoredFileEdit } from "../../anchored-edit.js";
import { validateWriteTarget } from "../../../workspace/guards.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";
import { resolveWriteSandboxRoots } from "../../sandbox-roots.js";
import { appendTmpSkillOutputWriteRecovery } from "../../../skills/skill-output-write-recovery.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { chooseAppendSource, readAppendSourceText } from "./workspace-append-source.js";
import { fileLines } from "../../workspace-write/diff.js";
import { type WorkspaceWriteToolDeps, targetFor } from "./workspace-write-target.js";
import { replaceInFiles } from "./workspace-replace-handler.js";

const WORKSPACE_WRITE_TOOL_NAMES = new Set([
  "workspace_create",
  "workspace_append",
  "workspace_replace",
  "workspace_edit_anchored"
]);

/** The typed fact the airlock turns into a `path_redirected` outcome note. */
function attachPathRedirect(
  result: Record<string, unknown>,
  redirect: PathRedirect | undefined
): Record<string, unknown> {
  return redirect ? { ...result, path_redirected: redirect } : result;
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
