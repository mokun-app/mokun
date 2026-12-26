/**
 * Declarative tool effect contracts.
 *
 * Execution planes (checkpoint, post-effects, slice guards, sub-agents) derive
 * write/shell protections from this registry instead of divergent tool-name Sets.
 * New write-capable tools must declare effects here — registration alone is not enough.
 */

import {
  canonicalizePathBearingArgs,
  parseNormalizedToolArguments
} from "../agent/dialect/tool-arg-normalize.js";
import { coerceStringArray } from "../agent/dialect/tool-arg-json.js";
import { TOOL_EFFECTS } from "./tool-effects-rows.js";
import { parseWorkspacePatch, workspacePatchPaths } from "./workspace-write/patch.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Who snapshots the pre-image before a write.
 *
 *  - `executor` — the write paths are in the tool ARGUMENTS, so the tool
 *    executor checkpoints them before dispatch. One choke point, and the
 *    handler needs no checkpoint code at all.
 *  - `handler` — the path only exists after the handler resolves it (artifact
 *    scoping, generated filenames, download targets), so the handler owns the
 *    `recordBeforeWrite` call at its own write site.
 *  - `none` — the tool authors no files.
 *
 * A `writesFiles` tool may never be `none`; `tool-effects.test.ts` enforces it,
 * because a write with nobody snapshotting it is exactly what breaks /rewind.
 */
export type CheckpointOwner = "executor" | "handler" | "none";

/** How post-effects learn the paths this execution actually touched. */
export type PathObservation = "arguments" | "result" | "shell";

export type LiveStateObservation = "poll" | "wait";

export interface ToolEffectSpec {
  /** Tool authors or mutates workspace files. */
  writesFiles: boolean;
  /** Argument keys (or nested collectors) that name write subjects. */
  pathArguments: readonly ToolPathArgument[];
  /** Who captures the pre-image via CheckpointManager. */
  checkpointedBy: CheckpointOwner;
  /**
   * Where observed write paths come from for this execution.
   * `arguments` — executor-owned, from normalized args.
   * `result` — handler-owned, from structured `writtenPaths`.
   * `shell` — mutation class only; never fabricate exact paths.
   */
  pathObservation: PathObservation;
  /** Run post-edit diagnostics / code-repair after a successful write. */
  postWriteDiagnostics: boolean;
  /** Full-file rewrite (create/write) — slice/session overwrite guards apply. */
  fullFileRewrite?: boolean;
  /** Shell tools that can author files indirectly. */
  shellWrites?: boolean;
  /**
   * Execution can change workspace files the checkpoint plane cannot capture
   * (subprocess installs, git working-tree operations). The executor marks the
   * run so /rewind warns about a partial restore, and the call counts as work.
   */
  uncheckpointedMutation?: boolean;
  /**
   * Acts on something outside the workspace and the repository — a remote
   * web page the browser pane clicks or types into. Not "work" for the
   * evidence planes; it only makes the call non-read-only (plan mode, risk).
   */
  externalEffects?: boolean;
  /**
   * Changes repository state (refs, index, remote) without touching
   * checkpointed files — git commit/push/branch create. Not "work" for the
   * evidence plane, but never a read either (the permission plane asks).
   */
  mutatesRepository?: boolean;
  /**
   * Runs code the model wrote on this machine. Without an OS sandbox the
   * permission plane owes the user a question per call (`permission-owed-asks.ts`).
   */
  executesCode?: boolean;
  /**
   * The tool only shows the user something (chips, a card) and needs no model
   * continuation: a batch made of nothing else that carries answer text ends
   * the turn with that text as the answer (`batchClosesTurn`).
   */
  closesTurn?: boolean;
  /**
   * The call only reads and may run beside other calls of the same assistant
   * turn (`toolCallParallelSafe`); a row that does not say so keeps model order.
   */
  parallelSafe?: boolean;
  /**
   * How a write tool's argument paths map to physical targets — the shared
   * resolver in `tools/definitions/write-target.ts`, used identically by the
   * handler and the executor's checkpoint capture.
   */
  targetProfile?: "author" | "edit" | "entry";
  /** Argument holding the written content (artifact name normalization is content-aware). */
  contentArgument?: "content";
  /**
   * `copy` (default) — the executor captures a copied pre-image before dispatch.
   * `relocate` — the handler performs the delete/move through the write
   * plane's relocation primitives (reversible at any size, no copy); the
   * executor captures nothing up front.
   */
  checkpointMode?: "copy" | "relocate";
  /**
   * Argument keys naming folders/files outside the workspace the call READS
   * (string or string[]). The path-boundary plane asks the user before such a
   * call runs; a remembered "always allow" covers the folder afterwards.
   */
  externalReadArguments?: readonly string[];
  /**
   * Argument keys naming the destination (or the scope the edited set is
   * resolved from) of a handler-owned write. Nothing is snapshotted from them
   * (`pathArguments` stays empty), but the path boundary and permission rules
   * judge them like writes — a destination argument not declared here or in
   * `pathArguments` gets no write verdict.
   */
  writeScopeArguments?: readonly string[];
  /**
   * The call acts on the whole workspace when it names no path (a revert of
   * everything the run changed): the permission plane judges the workspace root
   * as its subject, so a path rule on any place below it applies.
   */
  implicitWorkspaceScope?: true;
  /**
   * The call observes state that changes without the model acting — a running
   * task, a sub-agent, a live page or terminal — so the same call is not the
   * same observation twice. `poll` returns at once; `wait` blocks up to a
   * timeout. The loop guard judges such calls by their result, not their
   * arguments (`LoopGuard.recordObservation`).
   */
  observesLiveState?: LiveStateObservation;
  /**
   * The call is one request for a page or a file: what leaves the machine is
   * its URL and any header the call adds, never a body. The egress policy
   * reads this to tell a read from a call that can send data.
   */
  fetchesUrl?: true;
  /**
   * Frontdoors whose effect depends on a selector argument (`git action`,
   * `web_fetch mode`). The static row is the default; this returns the
   * effective spec for one call's normalized arguments. Consumers that have
   * the call use `resolveToolCallEffects`, never the static row.
   */
  resolveCall?: (args: Record<string, unknown>) => ToolEffectSpec;
}

export { TOOL_EFFECTS };

export type ToolPathArgument =
  | { kind: "path"; key: "path" | "from" | "to" }
  | { kind: "paths"; key: "paths" }
  | { kind: "nested"; key: "files" | "replacements" | "edits"; pathKey: "path" }
  | { kind: "workspace_patch"; key: "patch" };

function parsedWorkspacePatchPaths(raw: string): string[] {
  try {
    return workspacePatchPaths(parseWorkspacePatch(raw));
  } catch (error) {
    noteSuppressedError("tool-effects.parsedWorkspacePatchPaths", error, "probe");
    return [];
  }
}

export function getToolEffects(toolName: string): ToolEffectSpec | undefined {
  return TOOL_EFFECTS[toolName];
}

function coerceCallArgs(
  args: Record<string, unknown> | string | undefined
): Record<string, unknown> {
  if (typeof args === "string") return parseNormalizedToolArguments(args);
  return args ?? {};
}

/**
 * Effective spec for ONE call. Frontdoors with selector-dependent effects
 * (`git`, `web_fetch`, `workspace_bootstrap_stack`) resolve here; every other
 * row is returned unchanged. Accepts normalized args or the raw JSON string.
 */
export function resolveToolCallEffects(
  toolName: string,
  args?: Record<string, unknown> | string
): ToolEffectSpec | undefined {
  const row = TOOL_EFFECTS[toolName];
  if (!row?.resolveCall) return row;
  return row.resolveCall(coerceCallArgs(args));
}

/** Call-aware `toolWritesFiles` — `web_fetch mode:"collect"` writes, plain fetch does not. */
export function toolCallWritesFiles(
  toolName: string,
  args?: Record<string, unknown> | string
): boolean {
  return resolveToolCallEffects(toolName, args)?.writesFiles === true;
}

/**
 * The call may change files no checkpoint captured — shell commands, installer
 * subprocesses, git working-tree operations. The executor marks such runs so
 * /rewind warns that a restore can be partial.
 */
export function toolCallMutatesOutsideCheckpoint(
  toolName: string,
  args?: Record<string, unknown> | string
): boolean {
  const effects = resolveToolCallEffects(toolName, args);
  return effects?.shellWrites === true || effects?.uncheckpointedMutation === true;
}

/** The tool is presentation only and needs no model continuation (`closesTurn`). */
export function toolClosesTurn(toolName: string): boolean {
  return TOOL_EFFECTS[toolName]?.closesTurn === true;
}

export function toolWritesFiles(toolName: string): boolean {
  return TOOL_EFFECTS[toolName]?.writesFiles === true;
}

/**
 * The call only inspects: no file write, no shell, no uncheckpointed
 * mutation, no repository mutation. Only meaningful for rows that resolve
 * per call (selector frontdoors); other rows answer from their static shape.
 */
export function toolCallIsReadOnly(
  toolName: string,
  args?: Record<string, unknown> | string
): boolean {
  const effects = resolveToolCallEffects(toolName, args);
  if (!effects) return false;
  return !(
    effects.writesFiles ||
    effects.shellWrites ||
    effects.uncheckpointedMutation ||
    effects.mutatesRepository ||
    effects.externalEffects
  );
}

/** The call rewrites the todo list. */
export function toolCallWritesTodoList(toolName: string): boolean {
  return toolName === "update_todo_list";
}

/**
 * Tools that mutate files and feed evidence / workplan post-effects. Pass the
 * call's arguments when available so selector-dependent frontdoors (`git`
 * checkout, `web_fetch` collect) are judged by what this call does.
 */
export function isWorkAffectingTool(
  toolName: string,
  args?: Record<string, unknown> | string
): boolean {
  const effects =
    args === undefined ? TOOL_EFFECTS[toolName] : resolveToolCallEffects(toolName, args);
  return (
    effects?.writesFiles === true ||
    effects?.shellWrites === true ||
    effects?.uncheckpointedMutation === true
  );
}

/**
 * Extract write subject paths from already-normalized tool arguments.
 * Callers must pass the canonical object from `parseNormalizedToolArguments`.
 */
export function extractWritePathsFromArgs(
  toolName: string,
  rawArgs: Record<string, unknown>
): string[] {
  const effects = resolveToolCallEffects(toolName, rawArgs);
  if (!effects?.writesFiles) return [];
  // Same canonical shape the handlers execute (idempotent when the executor
  // already canonicalized) — a coercion one side accepts, both accept.
  const args = canonicalizePathBearingArgs(toolName, rawArgs);

  const paths: string[] = [];
  const addPath = (value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      paths.push(value.trim());
    }
  };

  for (const spec of effects.pathArguments) {
    if (spec.kind === "workspace_patch") {
      const raw = args[spec.key];
      if (typeof raw === "string" && raw.trim()) {
        for (const patchPath of parsedWorkspacePatchPaths(raw)) addPath(patchPath);
      }
      continue;
    }
    if (spec.kind === "path") {
      addPath(args[spec.key]);
      continue;
    }
    if (spec.kind === "paths") {
      for (const candidate of coerceStringArray(args[spec.key])) addPath(candidate);
      continue;
    }
    const nested = args[spec.key];
    if (Array.isArray(nested)) {
      for (const entry of nested) {
        if (entry && typeof entry === "object") {
          addPath((entry as Record<string, unknown>)[spec.pathKey]);
        }
      }
    }
  }

  return [...new Set(paths)];
}

/** Write subjects plus the scopes a handler-owned write resolves its edited set from. */
export function extractWriteSubjectPaths(
  toolName: string,
  rawArgs: Record<string, unknown>
): string[] {
  const effects = resolveToolCallEffects(toolName, rawArgs);
  const paths = extractWritePathsFromArgs(toolName, rawArgs);
  if (!effects?.writesFiles || !effects.writeScopeArguments) return paths;
  const args = canonicalizePathBearingArgs(toolName, rawArgs);
  for (const key of effects.writeScopeArguments) {
    for (const scope of coerceStringArray(args[key])) {
      if (scope.trim()) paths.push(scope.trim());
    }
  }
  return [...new Set(paths)];
}

export function normalizeObservedWritePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

export function normalizeObservedWritePaths(paths: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of paths) {
    if (typeof value !== "string") continue;
    const normalized = normalizeObservedWritePath(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Attach the structured write contract every handler-owned success payload
 * must carry. Empty paths require an explicit unavailability reason so
 * post-effects can tell "stdout only" from a silent miss.
 */
export function attachWrittenPaths<T extends Record<string, unknown>>(
  payload: T,
  paths: readonly unknown[],
  unavailableReason?: string
): T & { writtenPaths: string[]; pathObservationUnavailable?: string } {
  const writtenPaths = normalizeObservedWritePaths(paths);
  if (writtenPaths.length > 0) {
    return { ...payload, writtenPaths };
  }
  if (unavailableReason) {
    return { ...payload, writtenPaths, pathObservationUnavailable: unavailableReason };
  }
  return { ...payload, writtenPaths };
}

/**
 * The second half of that contract: a write whose saved content equals what
 * was there (a renderer handed the spec it already held) adds `unchanged: true`
 * and leads with `unchangedWriteMessage`. Post-effects count it as no write, so
 * a repeat stays visible to the repetition guard (`isNoopWriteResult`).
 */
export function markUnchangedWrite<T extends Record<string, unknown>>(
  payload: T,
  unchanged: boolean
): T {
  return unchanged ? { ...payload, unchanged: true } : payload;
}

export const unchangedWriteMessage = (subject: string): string =>
  `Nothing changed: ${subject} already holds exactly this content (the spec equals the one it was built from). Sending the same spec again changes nothing — if it is complete, stop editing it and answer; otherwise send only what must differ.`;

export function isUnchangedWriteResult(content: string): boolean {
  return resultRecord(content)?.unchanged === true;
}

function resultRecord(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("tool-effects.resultRecord", error, "probe");
    return null;
  }
}

export function extractWrittenPathsFromResult(content: string): string[] {
  const writtenPaths = resultRecord(content)?.writtenPaths;
  return Array.isArray(writtenPaths) ? normalizeObservedWritePaths(writtenPaths) : [];
}

/**
 * Observed write subjects for this execution. Static capability stays on
 * `TOOL_EFFECTS`; this helper is the only place post-effects learn *which*
 * paths actually changed.
 */
export function resolveObservedWritePaths(input: {
  toolName: string;
  argumentsJson: string;
  resultContent?: string;
}): string[] {
  const args = parseNormalizedToolArguments(input.argumentsJson ?? "");
  const spec = resolveToolCallEffects(input.toolName, args);
  // A writer that reports its writes in the result is believed over the
  // per-call guess from its arguments: evidence beats inference.
  const staticSpec = getToolEffects(input.toolName);
  if (!spec?.writesFiles && staticSpec?.writesFiles && staticSpec.pathObservation === "result") {
    return extractWrittenPathsFromResult(input.resultContent ?? "");
  }
  if (!spec?.writesFiles) return [];
  if (spec.pathObservation === "shell") return [];
  if (spec.pathObservation === "result") {
    return extractWrittenPathsFromResult(input.resultContent ?? "");
  }
  return normalizeObservedWritePaths(extractWritePathsFromArgs(input.toolName, args));
}

/** Lazy Sets derived from the registry — keep call sites ergonomic. */
export const FILE_WRITE_TOOLS: ReadonlySet<string> = new Set(
  Object.entries(TOOL_EFFECTS)
    .filter(([, e]) => e.writesFiles)
    .map(([name]) => name)
);

export const FULL_FILE_REWRITE_TOOLS: ReadonlySet<string> = new Set(
  Object.entries(TOOL_EFFECTS)
    .filter(([, e]) => e.fullFileRewrite)
    .map(([name]) => name)
);

export const SHELL_WRITE_TOOLS: ReadonlySet<string> = new Set(
  Object.entries(TOOL_EFFECTS)
    .filter(([, e]) => e.shellWrites)
    .map(([name]) => name)
);
