/** A tool step's row text: the subtitle beside its title and the summary line. */

import { truncateWithin } from "../../utils/text-utils.js";
import { browserActionSubject } from "./formatters/tool-labels-browser.js";
import { resolveReadLineRange } from "./read-line-range.js";
import { deliverableCheckNotes } from "./result-evidence.js";
import { displayTargetPath, type RailTarget } from "./tool-display-target.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { shellStepSummary } from "./shell-step-presentation.js";
import type { DisplayPhrase, PresentationPhase } from "../../contracts/presentation-types.js";
import type { StepFacts } from "./build-tool-presentation.js";

/** One-line Cursor-style shell preview (`npm test --coverage…`). */
function compactShellCommand(command: string, max = 88): string {
  return truncateWithin(command.replace(/\s+/g, " ").trim(), max);
}

function baseName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function extractWidgetDetail(args: Record<string, unknown>): DisplayPhrase | undefined {
  const itemCount = Array.isArray(args.items) ? args.items.length : 0;
  const rowCount = Array.isArray(args.rows) ? args.rows.length : 0;
  const count = itemCount || rowCount;
  if (count > 0) return phrase("summary.items", { count });
  const subtitle = typeof args.subtitle === "string" ? args.subtitle.trim() : "";
  if (subtitle) return textPhrase(truncateWithin(subtitle, 48));
  return undefined;
}

function stepSubject(
  toolName: string,
  args: Record<string, unknown> | undefined
): { subject?: string } {
  const subject = toolName === "browser" && args ? browserActionSubject(args) : undefined;
  return subject ? { subject } : {};
}

function buildToolSummary(input: {
  toolName: string;
  label: DisplayPhrase;
  /** The row's target, shown (`resolveRailTarget`, `targetPhrase`). */
  target?: DisplayPhrase;
  command?: string;
  query?: string;
  widgetDetail?: DisplayPhrase;
  /** What a finished step acted on, when the page named it. */
  subject?: string;
  phase: PresentationPhase;
  isError?: boolean;
}): DisplayPhrase {
  const failed = input.phase === "failed" || input.isError === true;
  const running = input.phase === "running" || input.phase === "pending";
  const path = input.target;
  if (path) return failed ? phrase("summary.failed_on", { path }) : path;
  // Shell: the full command stays expand-only (`command`); the collapsed summary is a status verb,
  // the program (pytest / npm / …) is its own field.
  if (input.toolName.toLowerCase().startsWith("shell_")) return shellStepSummary(input);
  if (input.command) return textPhrase(truncateWithin(input.command.trim(), 48));
  if (input.toolName.toLowerCase() === "create_inline_widget") {
    if (failed) return phrase("summary.failed");
    return input.widgetDetail ?? phrase("summary.ready");
  }
  // Question text belongs in ComposerUserInputBar — keep the rail to a status verb.
  if (
    input.toolName.toLowerCase() === "request_user_input" ||
    input.toolName.toLowerCase() === "request_run_goal"
  ) {
    if (failed) return phrase("summary.failed");
    if (running) return phrase("summary.waiting_for_answer");
    return phrase(
      input.toolName.toLowerCase() === "request_run_goal"
        ? "summary.switched_run_goal"
        : "summary.asked_you"
    );
  }
  if (input.query) return textPhrase(truncateWithin(input.query.trim(), 48));
  if (failed) return phrase("summary.failed");
  if (running) return { ...input.label, capitalize: true };
  // A finished step never shows its progress text; the title already says what happened.
  return textPhrase(input.subject ?? "");
}

/** A row's target, with how many others the call has in the row's language. */
function targetPhrase(target: RailTarget): DisplayPhrase {
  return target.more
    ? phrase("summary.target_more", { target: target.text, count: target.more })
    : textPhrase(target.text);
}

/** The collapsed rail's detail line: the target, search words, or the short annotation the tool's kind shows. */
function resolveSubtitle(ctx: {
  toolName: string;
  args: Record<string, unknown>;
  target: RailTarget | undefined;
  lineRange: ReturnType<typeof resolveReadLineRange>;
  command: string | undefined;
  query: string | undefined;
  widgetDetail: DisplayPhrase | undefined;
}): string | DisplayPhrase | undefined {
  const { toolName, args, target, lineRange, command, query, widgetDetail } = ctx;
  if (target?.path != null && lineRange) {
    return `${baseName(target.path)} L${lineRange.start}-${lineRange.end}`;
  }
  if (target) return targetPhrase(target);
  // A task control (read, wait, stop) names no target: the task id is the runtime's handle, not words
  // for the person, and the action's title already says what was done.
  if (toolName === "shell_task") return undefined;
  // A shell step's program is its own field (`presentation.program`), the command itself is
  // expand-only (`presentation.command`). A cwd annotates only when it names a real subfolder.
  if (toolName === "shell_exec" || toolName === "shell_start") {
    const cwd =
      (typeof args.working_directory === "string" && args.working_directory.trim()) ||
      (typeof args.cwd === "string" && args.cwd.trim()) ||
      undefined;
    return cwd && !/^(\.{1,2}\/?)+$/.test(cwd) && cwd !== "/" ? displayTargetPath(cwd) : undefined;
  }
  if (command) return command;
  if (toolName === "create_inline_widget") return widgetDetail;
  return query ? truncateWithin(query.trim(), 72) : undefined;
}

export function resolveStepSubtitlePhrase(facts: StepFacts): DisplayPhrase | undefined {
  const { input, toolName, args, session, mcp } = facts;
  // Line ranges are a workspace_read concern — read_artifact is char-budget JSON.
  const lineRange =
    toolName === "workspace_read"
      ? resolveReadLineRange({
          args,
          provisional: facts.provisional,
          ...(typeof input.rawOutput === "string" ? { rawOutput: input.rawOutput } : {})
        })
      : undefined;
  const subtitleValue =
    session.subtitle ??
    mcp.subtitle ??
    (input.tests && facts.command ? compactShellCommand(facts.command, 72) : undefined) ??
    (facts.description && facts.stopped ? facts.description : undefined) ??
    resolveSubtitle({
      toolName,
      args,
      target: facts.target,
      lineRange,
      command: facts.briefCommand,
      query: facts.query,
      widgetDetail: facts.widgetDetail
    });
  return typeof subtitleValue === "string" ? textPhrase(subtitleValue) : subtitleValue;
}

/** The summary phrase: a finished step that only repeats its title shows none; check notes ride behind it. */
export function resolveStepSummaryPhrase(
  facts: StepFacts,
  title: string
): DisplayPhrase | DisplayPhrase[] {
  const { input, session, briefCommand, query, widgetDetail, target } = facts;
  const checkNotes =
    input.phase === "completed" && !input.isError && typeof input.rawOutput === "string"
      ? deliverableCheckNotes(input.toolName, input.rawOutput)
      : undefined;
  const baseSummary =
    session.summary ??
    buildToolSummary({
      toolName: facts.displayToolName,
      label: facts.label,
      phase: input.phase,
      ...(target?.text ? { target: targetPhrase(target) } : {}),
      ...(briefCommand ? { command: compactShellCommand(briefCommand, 120) } : {}),
      ...(query ? { query } : {}),
      ...(widgetDetail ? { widgetDetail } : {}),
      ...stepSubject(facts.displayToolName, input.args),
      ...(input.isError ? { isError: input.isError } : {})
    });
  // A finished step whose summary only repeats its title, or whose title is the model's description,
  // shows no summary.
  const settledSummary =
    !facts.provisional &&
    !input.isError &&
    (facts.describedTitle || renderBasePhrase(baseSummary) === title)
      ? textPhrase("")
      : baseSummary;
  return checkNotes ? [settledSummary, ...checkNotes] : settledSummary;
}
