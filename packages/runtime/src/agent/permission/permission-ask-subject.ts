/**
 * What a tool's permission dialog names. A file-mutating tool: the paths the
 * call writes, read from the same declaration the checkpoint plane snapshots by
 * (`tools/tool-effects.ts`), so a tool that declares its write subjects there
 * is named in the dialog without a branch of its own. Any other tool: its own
 * subject or its activity label, never a bare tool name.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { extractWritePathsFromArgs } from "../../tools/tool-effects.js";
import { commitPaths, plannedCommits } from "../../tools/git-commit-plan.js";
import { leavesSandbox, resolveGitCall } from "../../tools/tool-selectors.js";
import { truncate } from "../../utils/text-utils.js";
import { standingTextPreview } from "../provenance/persistent-instruction-sinks.js";
import { resolveShellTaskHandlerName } from "../../tools/shell/shell-task-actions.js";
import { toolLabelPhrase } from "../presentation/formatters/tool-labels.js";
import {
  browserApprovalPhrase,
  type BrowserApprovalPage
} from "../presentation/formatters/tool-labels-browser-approval.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/**
 * Paths listed before "and N more". @provenance design: a dialog reads as a
 * list only while it fits one screen; the count of the rest is always stated.
 */
const MAX_LISTED_PATHS = 12;
/**
 * Longest commit subject or pull request title shown.
 * @provenance design
 */
const MAX_HEADLINE_CHARS = 120;

/** The lines of a list that must fit one dialog: the first ones, then how many more there are. */
export function listedPhrases(lines: readonly DisplayPhrase[]): DisplayPhrase {
  const shown = lines.slice(0, MAX_LISTED_PATHS);
  const hidden = lines.length - shown.length;
  const parts =
    hidden > 0 ? [...shown, phrase("ask.permission.subjects_more", { count: hidden })] : shown;
  return joinedPhrase("ask.layout.lines", parts as [DisplayPhrase, ...DisplayPhrase[]]);
}

function listedPaths(paths: readonly string[]): DisplayPhrase {
  return listedPhrases(paths.map((path) => textPhrase(path)));
}

/**
 * The paths a write tool's call names, as the model passed them (workspace
 * relative, never shortened); undefined when the call names none up front
 * (a handler-resolved target such as a revert scope).
 */
export function writeSubjectPhrase(
  toolName: string,
  args: Record<string, unknown>
): DisplayPhrase | undefined {
  const paths = extractWritePathsFromArgs(toolName, args);
  const [first, second] = paths;
  if (first === undefined) return undefined;
  if (toolName === "workspace_move" && paths.length === 2 && second !== undefined) {
    return phrase("ask.permission.move", { from: first, to: second });
  }
  const tool = textPhrase(toolName.replace(/_/g, " "));
  const detail =
    paths.length === 1
      ? phrase("ask.permission.subjects_one", { tool, path: first })
      : phrase("ask.permission.subjects_many", {
          tool,
          count: paths.length,
          paths: listedPaths(paths)
        });
  return args.recursive === true ? phrase("ask.permission.subjects_recursive", { detail }) : detail;
}

/** One line of a commit message or title: a dialog names the step, it does not print a body. */
function headline(value: unknown): string {
  const first = typeof value === "string" ? (value.trim().split("\n")[0] ?? "") : "";
  return truncate(first, MAX_HEADLINE_CHARS, "…");
}

function gitCommitPhrase(args: Record<string, unknown>): DisplayPhrase {
  const series = plannedCommits(args);
  if (series?.length === 1) return gitCommitPhrase({ ...series[0] });
  if (series) {
    return joinedPhrase("ask.layout.lines", [
      phrase("ask.permission.git_commit_series", { count: series.length }),
      ...series.map(({ message, paths }) => gitCommitPhrase({ message, paths }))
    ]);
  }
  const message = headline(args.message);
  const paths = commitPaths(args.paths);
  if (paths.length > 0) {
    return phrase("ask.permission.git_commit_paths", { message, paths: listedPaths(paths) });
  }
  return args.stageAll === true
    ? phrase("ask.permission.git_commit_all", { message })
    : phrase("ask.permission.git_commit_staged", { message });
}

/** The title line, then a bounded preview of the description the pull request publishes. */
function gitPullRequestPhrase(args: Record<string, unknown>): DisplayPhrase {
  const title = phrase("ask.permission.git_pr_create", { title: headline(args.title) });
  const body = typeof args.body === "string" ? args.body.trim() : "";
  return body
    ? joinedPhrase("ask.layout.lines", [title, textPhrase(standingTextPreview(body))])
    : title;
}

function gitPushPhrase(args: Record<string, unknown>): DisplayPhrase {
  const remote = typeof args.remote === "string" && args.remote.trim() ? args.remote : "origin";
  return typeof args.branch === "string" && args.branch.trim()
    ? phrase("ask.permission.git_push_branch", { branch: args.branch, remote })
    : phrase("ask.permission.git_push_current", { remote });
}

/** What a `git` call that leaves the OS sandbox does, and that it leaves; undefined for any other call. */
function gitSubjectPhrase(args: Record<string, unknown>): DisplayPhrase | undefined {
  const call = resolveGitCall("git", args);
  if (!leavesSandbox(call)) return undefined;
  const detail =
    call?.domain === "commit"
      ? gitCommitPhrase(args)
      : call?.domain === "push"
        ? gitPushPhrase(args)
        : gitPullRequestPhrase(args);
  return phrase("ask.permission.leave_sandbox", { detail });
}

/** The code an analysis runs, as a shell command stands in its own dialog. */
function analysisCodePhrase(toolName: string, args: Record<string, unknown>) {
  if (toolName !== "run_analysis" || typeof args.code !== "string") return undefined;
  const code = args.code.trim();
  return code ? textPhrase(standingTextPreview(code)) : undefined;
}

/**
 * What the dialog says a tool call does when it is no shell command: its own
 * subject where one is known, else the tool's activity label, which every tool
 * has in every UI language.
 */
export function toolCallSubjectPhrase(
  toolName: string,
  args: Record<string, unknown>
): DisplayPhrase {
  return (
    (toolName === "git" ? gitSubjectPhrase(args) : undefined) ??
    writeSubjectPhrase(toolName, args) ??
    analysisCodePhrase(toolName, args) ??
    toolLabelPhrase({ toolName, args })
  );
}

/** {@link toolCallSubjectPhrase} of a call as the model made it. */
export function callSubjectPhrase(call: ProviderToolCall): DisplayPhrase {
  const { name, arguments: json } = call.function;
  return toolCallSubjectPhrase(name, parseNormalizedToolArguments(json ?? "", { toolName: name }));
}

/** What an ask may know beyond the tool call itself. */
export interface NonCommandAskContext {
  browserPage?: BrowserApprovalPage;
  /** Characters of the project instructions an `update_project_instructions` call replaces. */
  replacedInstructionsChars?: number;
}

/** Human reason when the ask is not a shell command string. */
export function buildNonCommandPermissionReason(
  toolName: string,
  args: Record<string, unknown>,
  context: NonCommandAskContext = {}
): string {
  return renderBasePhrase(nonCommandPermissionReasonPhrase(toolName, args, context));
}

/** The phrase behind {@link buildNonCommandPermissionReason}. */
export function nonCommandPermissionReasonPhrase(
  toolName: string,
  args: Record<string, unknown>,
  context: NonCommandAskContext
): DisplayPhrase {
  if (toolName === "browser") return browserApprovalPhrase(args, context.browserPage);
  if (toolName === "update_project_instructions" && typeof args.instructions === "string") {
    const detail = textPhrase(standingTextPreview(args.instructions));
    const replaced = context.replacedInstructionsChars ?? 0;
    return replaced > 0
      ? phrase("ask.permission.project_instructions_replaces", { count: replaced, detail })
      : phrase("ask.permission.project_instructions", { detail });
  }
  const actionTool =
    toolName === "shell_task" ? resolveShellTaskHandlerName(args.action) : toolName;
  if (actionTool === "shell_stdin") {
    const taskId =
      typeof args.task_id === "string" && args.task_id.trim() ? args.task_id.trim() : "task";
    const input = typeof args.input === "string" ? args.input : "";
    const appendNewline = args.append_newline !== false;
    const closeStdin =
      typeof args.close_stdin === "boolean" ? args.close_stdin : args.close_stdin_after === true;
    const newline = phrase(
      appendNewline ? "ask.permission.appends_newline" : "ask.permission.no_newline"
    );
    const label = phrase("ask.permission.stdin_label", {
      action: "stdin",
      task: taskId,
      effects: closeStdin ? phrase("ask.permission.closes_stdin", { effect: newline }) : newline
    });
    return input.length > 0
      ? phrase("ask.permission.stdin_input", { label, input })
      : phrase("ask.permission.stdin_no_input", { label });
  }
  return toolCallSubjectPhrase(toolName, args);
}
