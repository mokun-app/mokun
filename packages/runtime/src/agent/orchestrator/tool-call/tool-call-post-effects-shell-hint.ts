/**
 * Shell-authored source edits — a hint for fragile serving only.
 *
 * A shell command's file changes are observed after the run (ghost snapshot →
 * `[MOKUN_SHELL_EFFECTS]`), and they are recorded and undoable either way. A
 * fragile local model that hand-edits a workspace source file through the shell
 * (`sed -i`, `perl -pi`, a redirect or `tee` into it) is better served by
 * `workspace_replace`, whose exact-match edit cannot clobber the file. A file a
 * formatter, generator or build step rewrote is not such an edit: the note
 * names only touched files the command line itself writes. One short note per
 * submit; nothing is refused.
 */

import { isUnsanctionedHarnessPath } from "../../policy/path-boundary-policy.js";
import { parseShellEffects } from "../../../tools/shell/shell-effects.js";
import { splitShellCommandSegments } from "../../../tools/shell/shell-command-segments.js";
import {
  buildShellPathContext,
  resolveWorkspaceRelativePath
} from "../../../tools/shell/shell-path-resolution.js";
import {
  segmentShellWriteTargets,
  stripHeredocBodies
} from "../../../tools/shell/shell-redirect-targets.js";
import { parseNormalizedToolArguments } from "../../../tools/tool-arg-normalize.js";
import { REPO_CONTEXT_MAP_FILE_RE } from "../../../tools/workspace/workspace-scan-utils.js";
import { callNeverRan } from "../turn-budget-rollback.js";
import { resolveEffectiveStrictness } from "../../policy/harness-strictness.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

const SHELL_EDIT_HINT_KEY = "shell-edit-hint";

export function applyShellEditHint(ctx: PostEffectContext): void {
  const { regularCalls, results, loopCtx, sink, registryToolNames } = ctx;
  if (loopCtx.notes.has("shell_edit") || !registryToolNames?.includes("workspace_replace")) return;
  const fragile =
    resolveEffectiveStrictness({
      domain: "recovery",
      strictnessClass: "fragile_baseline",
      servingClass: loopCtx.taskHarness.servingClass
    }) !== "off";
  if (!fragile) return;

  const edited = regularCalls.flatMap((tc, index) => {
    if (tc.function.name !== "shell_exec" && tc.function.name !== "shell_start") return [];
    const effects = parseShellEffects(results[index]?.content ?? "");
    const named = handEditTargets(commandOf(tc.function.arguments) ?? "");
    return (effects?.touched ?? []).filter(
      (file) =>
        REPO_CONTEXT_MAP_FILE_RE.test(file) &&
        named.some((target) => target === file || target.endsWith(`/${file}`))
    );
  });
  if (edited.length === 0) return;

  loopCtx.notes.mark("shell_edit");
  const summary =
    `The shell command edited ${edited[0]!}${edited.length > 1 ? ` and ${edited.length - 1} more source file(s)` : ""} by hand. ` +
    "It is recorded and undoable. For source edits, `workspace_replace` (exact match) changes an existing file and cannot clobber the rest of it.";
  sink.addStructuredControl(
    SHELL_EDIT_HINT_KEY,
    { kind: "text", summary },
    { oneShot: true, ttlTurns: 2 }
  );
}

/** Stream editors whose `-i` / `--in-place` rewrites the files they are given. */
const IN_PLACE_EDITORS = new Set(["sed", "perl"]);
const IN_PLACE_FLAG = /^(?:-[a-zA-Z]*i\S*|--in-place\S*)$/;

/**
 * Paths a command line writes by hand: redirect and `tee` targets, and the
 * operands of an in-place stream edit. Words as written (quotes removed);
 * callers match them against the observed effects.
 */
function handEditTargets(command: string): string[] {
  return splitShellCommandSegments(stripHeredocBodies(command.trim())).flatMap((segment) => {
    const words = segment
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^['"]|['"]$/g, ""));
    const verb = (words[0] ?? "").split("/").pop() ?? "";
    const inPlace =
      IN_PLACE_EDITORS.has(verb) && words.slice(1).some((word) => IN_PLACE_FLAG.test(word));
    const operands = inPlace ? words.slice(1).filter((word) => !word.startsWith("-")) : [];
    return [...segmentShellWriteTargets(segment), ...operands].map((word) =>
      word.replace(/^\.\//, "")
    );
  });
}

const HARNESS_PATH_NOTE_KEY = "shell-harness-path";

/**
 * Workspace-relative files a shell line writes through redirection or `tee`
 * (parser-backed, `tools/shell/shell-redirect-targets.ts`). The ghost snapshot
 * excludes `.mokun/`, so its effects never show a write there.
 */
export function shellRedirectedWorkspacePaths(command: string, workspaceRoot: string): string[] {
  const pathCtx = buildShellPathContext(command, workspaceRoot);
  const found = splitShellCommandSegments(stripHeredocBodies(command.trim())).flatMap((segment) =>
    segmentShellWriteTargets(segment).flatMap((target) => {
      const relative = resolveWorkspaceRelativePath(target, pathCtx, segment);
      return relative ? [relative] : [];
    })
  );
  return [...new Set(found)];
}

/**
 * A shell command may write anywhere its sandbox lets it; the file tools may
 * not touch Mokun's own directories. When a command's redirect lands there,
 * say so at once — scratch moves to `.mokun/tmp/` and the leftover is removed
 * with the shell — instead of letting `workspace_delete` refuse it later. The
 * path rule is the write boundary's own.
 */
export function applyShellHarnessPathNote(ctx: PostEffectContext): void {
  const { regularCalls, results, sink, workspaceRoot } = ctx;
  // The target is read from the command (observed effects drop these paths),
  // but only for a call that ran and did not exit with a failure verdict; a
  // background start has not written anything yet.
  const owned = regularCalls.flatMap((tc, index) => {
    if (tc.function.name !== "shell_exec" && tc.function.name !== "shell_start") return [];
    const result = results[index];
    if (callNeverRan(result) || result?.programFailed) return [];
    const command = commandOf(tc.function.arguments);
    const paths = command ? shellRedirectedWorkspacePaths(command, workspaceRoot) : [];
    return paths.map((path) => ({ path, started: tc.function.name === "shell_start" }));
  });
  const hits = owned.filter((hit) => isUnsanctionedHarnessPath(hit.path));
  if (hits.length === 0) return;
  const verb = hits.every((hit) => hit.started) ? "writes to" : "wrote";
  const summary =
    `The shell command ${verb} ${hits[0]!.path}${hits.length > 1 ? ` and ${hits.length - 1} more path(s)` : ""} ` +
    "inside a directory Mokun owns, which file tools will not edit or delete. " +
    "Scratch files belong in this session's own folder below `.mokun/tmp/` (named in the session context; other chats share `.mokun/tmp/`): Mokun clears it when the chat closes, so it needs no `rm`.";
  sink.addStructuredControl(
    HARNESS_PATH_NOTE_KEY,
    { kind: "text", summary },
    { oneShot: true, ttlTurns: 2 }
  );
}

function commandOf(rawArguments: string): string | undefined {
  const command = parseNormalizedToolArguments(rawArguments).command;
  return typeof command === "string" ? command : undefined;
}
