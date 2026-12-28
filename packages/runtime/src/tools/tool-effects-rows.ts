/**
 * The rows of the effect registry (`tool-effects.ts` owns the types and the
 * lookup API): shared row shapes, then one row per tool that writes, shells or
 * mutates the repository.
 */

import type { ToolEffectSpec, ToolPathArgument } from "./tool-effects.js";
import {
  normalizeSelector,
  classifyGitCall,
  resolveGitCall,
  resolveWebFetchMode
} from "./tool-selectors.js";
import { batchStepActions } from "./browser-pane/browser-pane-batch.js";
import { resolveArtifactHandlerName } from "./artifact/artifact-actions.js";
import { resolveSessionHandlerName } from "./session-actions.js";
import { resolveShellTaskHandlerName } from "./shell/shell-task-actions.js";

const PATH: ToolPathArgument = { kind: "path", key: "path" };
const FROM: ToolPathArgument = { kind: "path", key: "from" };
const TO: ToolPathArgument = { kind: "path", key: "to" };
const PATHS: ToolPathArgument = { kind: "paths", key: "paths" };
const FILES: ToolPathArgument = { kind: "nested", key: "files", pathKey: "path" };
const REPLACEMENTS: ToolPathArgument = {
  kind: "nested",
  key: "replacements",
  pathKey: "path"
};
const REPLACE_EDITS: ToolPathArgument = {
  kind: "nested",
  key: "edits",
  pathKey: "path"
};
const WORKSPACE_PATCH: ToolPathArgument = { kind: "workspace_patch", key: "patch" };

const FILE_WRITE_BASE: Omit<ToolEffectSpec, "pathArguments" | "fullFileRewrite"> = {
  writesFiles: true,
  checkpointedBy: "executor",
  pathObservation: "arguments",
  postWriteDiagnostics: true
};

/**
 * Deliverable authoring — artifacts, Office files, downloads, project docs.
 *
 * These resolve their own destination (deliverable scoping, generated names),
 * so the executor cannot snapshot from arguments and the handler checkpoints
 * instead. No post-write diagnostics: a .pptx or a downloaded binary has
 * nothing to lint, and the artifact family runs its own HTML quality pass.
 */
const DELIVERABLE_WRITE_BASE: Omit<ToolEffectSpec, "fullFileRewrite"> = {
  writesFiles: true,
  pathArguments: [],
  checkpointedBy: "handler",
  pathObservation: "result",
  postWriteDiagnostics: false
};

/** A deliverable writer whose `path` argument names where the file lands. */
const DELIVERABLE_PATH_WRITE: ToolEffectSpec = {
  ...DELIVERABLE_WRITE_BASE,
  writeScopeArguments: ["path"]
};

const READ_ONLY: ToolEffectSpec = {
  writesFiles: false,
  pathArguments: [],
  checkpointedBy: "none",
  pathObservation: "shell",
  postWriteDiagnostics: false
};

/** What `browser` is in every variant a call resolves to: `upload` reads the files named by `files`. */
const BROWSER_FACTS: Pick<ToolEffectSpec, "externalReadArguments"> = {
  externalReadArguments: ["files"]
};

/** What `run_analysis` is in every variant a call resolves to, writing or not. */
const RUN_ANALYSIS_FACTS: Pick<ToolEffectSpec, "executesCode" | "externalReadArguments"> = {
  executesCode: true,
  externalReadArguments: ["read"]
};

/** The `git` frontdoor selects with `action` + `operation` (`tool-selectors.ts`, shared with the handler). */
const GIT_EFFECTS: ToolEffectSpec = {
  ...READ_ONLY,
  resolveCall: (args) =>
    classifyGitCall(resolveGitCall("git", args)) === "read"
      ? READ_ONLY
      : { ...READ_ONLY, mutatesRepository: true }
};

const PARALLEL_READ: ToolEffectSpec = { ...READ_ONLY, parallelSafe: true };

const OBSERVE_POLL: ToolEffectSpec = { ...READ_ONLY, observesLiveState: "poll" };
const OBSERVE_WAIT: ToolEffectSpec = { ...READ_ONLY, observesLiveState: "wait" };

/** Browser reads that answer from Mokun's own state, not from a page that keeps changing. */
const BROWSER_STABLE_READ_ACTIONS: ReadonlySet<string> = new Set([
  "record_start",
  "record_stop",
  "list_workflows"
]);

const BROWSER_READ_ACTIONS: ReadonlySet<string> = new Set([
  "snapshot",
  "read_text",
  "console",
  "network",
  "screenshot",
  // Emulation of the pane's window only; the page and the world are untouched.
  "viewport",
  "find",
  "wait",
  "tabs",
  "downloads",
  // The PDF lands in the bounded `.mokun/verify-screenshots` directory beside screenshots.
  "pdf",
  "record_start",
  "record_stop",
  "list_workflows"
]);

function browserCallReadsOnly(args: Record<string, unknown>): boolean {
  if (normalizeSelector(args.action) !== "batch") {
    return BROWSER_READ_ACTIONS.has(normalizeSelector(args.action));
  }
  const steps = batchStepActions(args);
  return (
    steps.length > 0 && steps.every((step) => step !== undefined && BROWSER_READ_ACTIONS.has(step))
  );
}

function browserCallObservesLiveState(args: Record<string, unknown>): boolean {
  const actions =
    normalizeSelector(args.action) === "batch"
      ? batchStepActions(args)
      : [normalizeSelector(args.action)];
  return (
    actions.length > 0 &&
    actions.every((a) => a !== undefined && !BROWSER_STABLE_READ_ACTIONS.has(a))
  );
}

/** Canonical effect registry — single source of truth for write-capable builtins. */
export const TOOL_EFFECTS: Readonly<Record<string, ToolEffectSpec>> = {
  // No effect beyond a card, but the one row that declares `closesTurn`.
  suggest_followups: { ...READ_ONLY, closesTurn: true },
  workspace_create: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH],
    fullFileRewrite: true,
    targetProfile: "author",
    contentArgument: "content"
  },
  // `from` (the file whose text is appended) is read through the read grants, not a write subject.
  workspace_append: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH],
    targetProfile: "author",
    contentArgument: "content"
  },
  workspace_replace: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH, REPLACE_EDITS, WORKSPACE_PATCH],
    targetProfile: "author"
  },
  workspace_edit_anchored: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH, FILES],
    targetProfile: "edit"
  },
  workspace_replace_symbol: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH, REPLACEMENTS],
    targetProfile: "edit"
  },
  // Cell edits of an existing .ipynb; the handler emits valid nbformat itself,
  // and code diagnostics do not read notebook JSON.
  notebook_edit: {
    ...FILE_WRITE_BASE,
    pathArguments: [PATH],
    targetProfile: "edit",
    postWriteDiagnostics: false
  },
  // `paths` are SCOPES (directories or files); the edited set is only known
  // once the rename resolves occurrences. The handler checkpoints each edited
  // file through the executor's pre-write hook and reports `writtenPaths`.
  workspace_rename_symbol: {
    writesFiles: true,
    pathArguments: [],
    writeScopeArguments: ["paths"],
    checkpointedBy: "handler",
    pathObservation: "result",
    postWriteDiagnostics: true
  },
  // Deleting is the write whose pre-image matters most. The executor plane
  // owns it through relocation: the handler removes each validated target via
  // the plane, which renames it into the run's trash (any size, no copy). No
  // post-write diagnostics: the file is gone, so there is nothing to lint.
  workspace_delete: {
    writesFiles: true,
    pathArguments: [PATH, PATHS],
    checkpointedBy: "executor",
    checkpointMode: "relocate",
    targetProfile: "entry",
    pathObservation: "arguments",
    postWriteDiagnostics: false
  },
  workspace_revert: {
    writesFiles: true,
    pathArguments: [],
    // `paths` narrow the restore; without them it restores whatever the run changed.
    writeScopeArguments: ["paths"],
    implicitWorkspaceScope: true,
    checkpointedBy: "handler",
    pathObservation: "result",
    postWriteDiagnostics: false
  },
  // A move is recorded AS a move (both ends, one unit) and a displaced
  // destination is relocated — performed by the plane, never copied.
  workspace_move: {
    ...FILE_WRITE_BASE,
    pathArguments: [FROM, TO],
    // The files whose imports follow the move are only known once the language
    // server has answered; the handler checkpoints each of them.
    writeScopeArguments: ["update_imports"],
    checkpointMode: "relocate",
    targetProfile: "entry",
    pathObservation: "result"
  },
  shell_exec: {
    writesFiles: false,
    pathArguments: [],
    checkpointedBy: "none",
    pathObservation: "shell",
    postWriteDiagnostics: false,
    shellWrites: true
  },
  shell_start: {
    writesFiles: false,
    pathArguments: [],
    checkpointedBy: "none",
    pathObservation: "shell",
    postWriteDiagnostics: false,
    shellWrites: true
  },
  // Canonical task control only delegates to an already-running shell task;
  // command execution remains classified by shell_exec/shell_start — except
  // stdin, whose input the running shell executes as commands.
  shell_task: {
    ...READ_ONLY,
    resolveCall: (args) => {
      const handler = resolveShellTaskHandlerName(args.action);
      if (handler === "shell_stdin") return { ...READ_ONLY, shellWrites: true };
      if (handler === "shell_wait") return OBSERVE_WAIT;
      return handler === "shell_read" || handler === "shell_list" ? OBSERVE_POLL : READ_ONLY;
    }
  },
  // Session frontdoor: list and read only look; send reaches another conversation and
  // suggest offers the user a card, so neither is a read (an unknown action fails closed).
  session: {
    ...READ_ONLY,
    externalEffects: true,
    resolveCall: (args) => {
      const handler = resolveSessionHandlerName(args.action);
      return handler === "list_sessions" || handler === "read_session"
        ? READ_ONLY
        : { ...READ_ONLY, externalEffects: true };
    }
  },
  // Git: status/diff/log read; commit, push and a PR create change refs or the remote.
  git: GIT_EFFECTS,

  // Deliverables. Declared here so the evidence plane, the "did this turn do
  // work" check, and the write guards see them — before this they were
  // invisible to every plane, and a turn that produced a dashboard counted as
  // no progress at all.
  // Artifact frontdoor: read, list and validate only look; every other call,
  // an unknown action included, is judged as the writer it may be.
  artifact: {
    ...DELIVERABLE_PATH_WRITE,
    resolveCall: (args) => {
      const handler = resolveArtifactHandlerName(args.action);
      return handler === "read_artifact" ||
        handler === "list_artifacts" ||
        handler === "validate_artifact"
        ? READ_ONLY
        : DELIVERABLE_PATH_WRITE;
    }
  },
  create_artifact: DELIVERABLE_PATH_WRITE,
  update_artifact: DELIVERABLE_PATH_WRITE,
  patch_artifact: DELIVERABLE_PATH_WRITE,
  create_whiteboard_artifact: DELIVERABLE_PATH_WRITE,
  create_document: DELIVERABLE_PATH_WRITE,
  create_spreadsheet: DELIVERABLE_PATH_WRITE,
  create_presentation: DELIVERABLE_PATH_WRITE,
  edit_document: DELIVERABLE_PATH_WRITE,
  download_file: { ...DELIVERABLE_PATH_WRITE, fetchesUrl: true },
  // Normal web_fetch is read-only. Its collect mode delegates to the
  // handler-owned web_collect writer, which keeps its own checkpoint paths.
  web_fetch: {
    ...PARALLEL_READ,
    fetchesUrl: true,
    // The handler dispatches on the same resolver.
    resolveCall: (args) => ({
      ...(resolveWebFetchMode(args) === "collect" ? DELIVERABLE_PATH_WRITE : PARALLEL_READ),
      fetchesUrl: true
    })
  },
  web_collect: { ...DELIVERABLE_PATH_WRITE, fetchesUrl: true },
  // Reading a skill file is a read; `to` copies it into the chat (handler-owned)
  // and is the write subject, `path` only the source.
  read_skill_file: {
    ...READ_ONLY,
    resolveCall: (args) =>
      typeof args.to === "string" && args.to.trim()
        ? { ...DELIVERABLE_WRITE_BASE, pathArguments: [TO] }
        : READ_ONLY
  },
  // The browser pane: looking (snapshot, text, find, screenshot) and resizing the
  // pane's window (viewport) are reads; clicking, hovering, typing, setting values, dragging, scrolling,
  // navigating, answering a dialog and uploading act on the page. A batch is as
  // strong as its strongest step. `upload` reads the files named by `files`.
  browser: {
    ...READ_ONLY,
    ...BROWSER_FACTS,
    externalEffects: true,
    resolveCall: (args) => {
      if (!browserCallReadsOnly(args)) {
        return { ...READ_ONLY, ...BROWSER_FACTS, externalEffects: true };
      }
      return {
        ...(browserCallObservesLiveState(args) ? OBSERVE_POLL : READ_ONLY),
        ...BROWSER_FACTS
      };
    }
  },
  web_monitor: DELIVERABLE_PATH_WRITE,
  save_project_document: DELIVERABLE_WRITE_BASE,

  // Stack bootstrap authors manifests + lock/install artifacts + marker.
  // Handler checkpoints (paths resolved inside the toolchain), same class as
  // deliverables — without this row, bootstrap turns counted as no-mutate and
  // left filesModifiedThisSession empty (enablement inversion C2/C6).
  // Its bootstrap action also runs installers (npm/cargo/pip) whose writes are
  // not checkpointed.
  workspace_bootstrap_stack: {
    ...DELIVERABLE_WRITE_BASE,
    resolveCall: (args) => {
      const action = normalizeSelector(args.action) || "bootstrap";
      return action === "bootstrap"
        ? { ...DELIVERABLE_WRITE_BASE, uncheckpointedMutation: true }
        : READ_ONLY;
    }
  },

  // Handler writes `output_file` and finalized plots (`savefig` into PLOT_DIR)
  // into the workspace; a plain analysis only reads and computes. The static
  // row stays a writer (work accounting), the per-call row says which calls
  // write — read-only sub-agents may compute, a writing call is refused.
  run_analysis: {
    ...DELIVERABLE_WRITE_BASE,
    ...RUN_ANALYSIS_FACTS,
    resolveCall: (args) => {
      const output = ["output_file", "output", "output_path", "dest", "destination"].some(
        (key) => typeof args[key] === "string" && args[key].trim().length > 0
      );
      // OUT_DIR / PLOT_DIR are the program's writes. `script` saves a file (with
      // code) or runs one whose writes are not in the arguments — a writer either way.
      const staged =
        typeof args.code === "string" && /\b(?:savefig|PLOT_DIR|OUT_DIR)\b/.test(args.code);
      const script = typeof args.script === "string" && args.script.trim().length > 0;
      if (!output && !staged && !script) return { ...READ_ONLY, ...RUN_ANALYSIS_FACTS };
      // `script` is a destination only when `code` accompanies it (the program is saved there).
      const saved = script && typeof args.code === "string" && args.code.trim().length > 0;
      return {
        ...DELIVERABLE_WRITE_BASE,
        ...RUN_ANALYSIS_FACTS,
        writeScopeArguments: saved ? ["output_file", "script"] : ["output_file"]
      };
    }
  }
};
