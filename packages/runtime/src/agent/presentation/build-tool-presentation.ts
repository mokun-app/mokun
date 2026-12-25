import { truncateWithin } from "../../utils/text-utils.js";
import { browserActionSubject } from "../formatters/tool-labels-browser.js";
import { toolLabelPhrase } from "../formatters/tool-labels.js";
import { outlineToolPresentationFields } from "./conversation-outline.js";
import { emailDraftToolPresentationFields } from "./email-draft.js";
import { followUpsToolPresentationFields } from "./follow-ups.js";
import { placesToolPresentationFields } from "./places.js";
import { carriesLineCounts } from "./diff-stats.js";
import { resolveReadLineRange } from "./read-line-range.js";
import {
  deliverableCheckNotes,
  observedWrittenFiles,
  extractResultPath,
  widgetDetailPhraseFromOutput
} from "./result-evidence.js";
import { extractToolCommand, extractToolQuery } from "./tool-arg-extract.js";
import { displayTargetPath, resolveRailTarget, type RailTarget } from "./tool-display-target.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import { mcpServerLabel, mcpStepPhrases, resolveMcpRailTitle } from "./mcp-step-phrases.js";
import {
  resolveShellCommand,
  shellArgv0Brief,
  shellStepSummary
} from "./shell-step-presentation.js";
import { resolveEffectiveArtifactToolName } from "../../tools/artifact/artifact-actions.js";
import { resolveEffectiveSessionToolName } from "../../tools/session-actions.js";
import { sessionStepPhrases } from "./session-message-result.js";
import { resolveStepDescription } from "./step-description.js";
import { railOutcome, resolveRailTitle, stoppedStepTitle } from "./tool-rail-titles.js";
import { deriveStepOutcome, type StepOutcome } from "../airlock/display-outcome.js";
import { BUILTIN_TOOL_ICONS } from "../../tools/builtin-tool-icons.js";
import { resolveShellTaskHandlerName } from "../../tools/shell/shell-task-actions.js";
import type {
  DisplayPhrase,
  FileChangeStat,
  MessagePresentation,
  PresentationIcon,
  PresentationPhase,
  StepPhrases
} from "../../contracts/presentation-types.js";

/** One-line Cursor-style shell preview (`npm test --coverage…`). */
function compactShellCommand(command: string, max = 88): string {
  return truncateWithin(command.replace(/\s+/g, " ").trim(), max);
}

function baseName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** Tools no longer offered whose steps stay in stored transcripts: icon only (the title lives in `TOOL_RAIL_TITLES`). */
const STORED_ONLY_TOOL_ICONS: Readonly<Record<string, PresentationIcon>> = {
  image_playground_generate: "image"
};

export function resolveToolPresentationIcon(toolName: string): PresentationIcon {
  const name = toolName.toLowerCase();
  if (name.startsWith("mcp")) return "mcp";
  return BUILTIN_TOOL_ICONS[name] ?? STORED_ONLY_TOOL_ICONS[name] ?? "tool";
}

/** A step title: a catalog title key, or a phrase (data, or the activity label). */
type ToolTitle = StepTitleKey | DisplayPhrase;

function resolveToolTitle(
  toolName: string,
  label: DisplayPhrase,
  args: Record<string, unknown>,
  phase: PresentationPhase,
  resultKind?: "vision_attach",
  isError?: boolean
): ToolTitle {
  const outcome = railOutcome(phase, isError);
  if (outcome === "failed" || outcome === "cancelled") {
    const name = toolName.toLowerCase();
    const railTool =
      name === "shell_task" ? (resolveShellTaskHandlerName(args.action) ?? name) : name;
    return stoppedStepTitle(railTool, outcome, args);
  }
  return resolveActiveTitle(toolName, label, args, phase, resultKind);
}

function resolveActiveTitle(
  toolName: string,
  label: DisplayPhrase,
  args: Record<string, unknown>,
  phase: PresentationPhase,
  resultKind?: "vision_attach"
): ToolTitle {
  const name = toolName.toLowerCase();
  const running = phase === "running" || phase === "pending";
  if (resultKind === "vision_attach") return "attached";

  // Arg-dependent titles stay here; everything else is TOOL_RAIL_TITLES.
  if (name === "shell_task") {
    const actionTool = resolveShellTaskHandlerName(args.action);
    return actionTool ? (resolveRailTitle(actionTool, phase) ?? "shell_task") : "shell_task";
  }
  if (name.startsWith("mcp_")) return textPhrase(resolveMcpRailTitle(toolName));
  if (name === "edit_document") return "edited_document";
  if (name === "create_inline_widget") {
    const widgetTitle = typeof args.title === "string" ? args.title.trim() : "";
    if (widgetTitle) return textPhrase(truncateWithin(widgetTitle, 56));
  }

  // Unknown shell_* variants still get the generic Running/Ran treatment.
  if (name.startsWith("shell_")) {
    const fromTable = resolveRailTitle(name, phase);
    if (fromTable) return fromTable;
    return running ? "running" : "ran";
  }

  return resolveRailTitle(name, phase, args) ?? { ...label, capitalize: true };
}

function extractWidgetDetail(args: Record<string, unknown>): DisplayPhrase | undefined {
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

/** The catalog keys behind a step's fields; data-only fields carry none. */
function catalogPhrases(fields: {
  title: DisplayPhrase;
  subtitle: DisplayPhrase | undefined;
  summary: DisplayPhrase | DisplayPhrase[];
  outcome: DisplayPhrase | DisplayPhrase[] | undefined;
}): StepPhrases | undefined {
  const fromCatalog = (value: DisplayPhrase | DisplayPhrase[] | undefined): boolean =>
    value !== undefined &&
    (Array.isArray(value) ? value : [value]).some((part) => part.key !== "text");
  const phrases: StepPhrases = {
    ...(fromCatalog(fields.title) ? { title: fields.title } : {}),
    ...(fields.subtitle && fromCatalog(fields.subtitle) ? { subtitle: fields.subtitle } : {}),
    ...(fromCatalog(fields.summary) ? { summary: fields.summary } : {}),
    ...(fields.outcome ? { outcome: fields.outcome } : {})
  };
  return Object.keys(phrases).length > 0 ? phrases : undefined;
}

/** The result phrase of a finished step (`deriveStepOutcome`); a running step has none. */
function settledOutcome(input: {
  toolName: string;
  args?: Record<string, unknown>;
  phase: PresentationPhase;
  isError?: boolean;
  rawOutput?: string;
}): StepOutcome | undefined {
  const settled = input.phase === "completed" || input.phase === "failed";
  if (!settled || typeof input.rawOutput !== "string") return undefined;
  return deriveStepOutcome({
    toolName: input.toolName,
    output: input.rawOutput,
    args: input.args,
    failed: input.phase === "failed" || input.isError === true
  });
}

/** The card the chat tools whose result is a card in the transcript put on their step. */
function cardToolPresentationFields(
  toolName: string,
  args: Record<string, unknown>
): Pick<MessagePresentation, "emailDraft" | "followUps" | "places"> {
  return {
    ...emailDraftToolPresentationFields(toolName, args),
    ...followUpsToolPresentationFields(toolName, args),
    ...placesToolPresentationFields(toolName, args)
  };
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

/** The fields a step carries over from its call and result as they are: timing, diff, counts, files. */
function carriedFields(input: {
  toolName: string;
  phase: PresentationPhase;
  isError?: boolean;
  argsPreview?: string;
  startedAt?: number;
  completedAt?: number;
  additions?: number;
  deletions?: number;
  fileChanges?: FileChangeStat[];
  diff?: string;
  rawOutput?: string;
  args?: Record<string, unknown>;
  actions?: string[];
  intermediateFiles?: readonly string[];
}): Partial<MessagePresentation> {
  const writtenFiles =
    input.phase === "completed" && !input.isError && typeof input.rawOutput === "string"
      ? observedWrittenFiles(
          input.toolName,
          JSON.stringify(input.args ?? {}),
          input.rawOutput,
          input.intermediateFiles
        )
      : undefined;
  const counted = carriesLineCounts(input.toolName);
  const additions =
    counted && input.additions !== undefined && input.additions > 0 ? input.additions : undefined;
  const deletions =
    counted && input.deletions !== undefined && input.deletions > 0 ? input.deletions : undefined;
  return {
    ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
    ...(input.startedAt ? { startedAt: input.startedAt } : {}),
    ...(input.completedAt ? { completedAt: input.completedAt } : {}),
    ...(additions !== undefined ? { additions } : {}),
    ...(deletions !== undefined ? { deletions } : {}),
    ...(counted && input.fileChanges?.length ? { fileChanges: input.fileChanges } : {}),
    ...(input.diff ? { diff: input.diff } : {}),
    ...(input.actions?.length ? { actions: input.actions } : {}),
    ...(writtenFiles ? { writtenFiles } : {})
  };
}

/** The program a foreground or background shell step runs, drawn beside its row. */
function shellProgram(toolName: string, command: string | undefined): string | undefined {
  const starts = toolName === "shell_exec" || toolName === "shell_start";
  return command && starts ? shellArgv0Brief(command) : undefined;
}

interface ToolPresentationInput {
  toolName: string;
  args?: Record<string, unknown>;
  argsPreview?: string;
  phase: PresentationPhase;
  isError?: boolean;
  startedAt?: number;
  completedAt?: number;
  additions?: number;
  deletions?: number;
  /** What each file of a multi-file write changed (`resolveFileChanges`). */
  fileChanges?: FileChangeStat[];
  /** Capped unified diff for expand-in-UI (human only). */
  diff?: string;
  /** Completed workspace_read that auto-attached an image for vision. */
  resultKind?: "vision_attach";
  /** Raw tool output — used to stamp actual path / window / counts on completion. */
  rawOutput?: string;
  /** Dual-channel expand-only action lines (never model history). */
  actions?: string[];
  /** The active skills' `intermediate_files` globs: writes they match are not listed. */
  intermediateFiles?: readonly string[];
}

/** The `session` and `artifact` frontdoors present as the handler their action runs. */
export function buildToolPresentation(input: ToolPresentationInput): MessagePresentation {
  const name = input.toolName.toLowerCase();
  const handler = resolveEffectiveArtifactToolName(
    resolveEffectiveSessionToolName(name, input.args ?? {}),
    input.args ?? {}
  );
  return buildToolStepPresentation(handler === name ? input : { ...input, toolName: handler });
}

/** What `buildToolStepPresentation` resolves once per step, before it words title, subtitle and summary. */
interface StepFacts {
  input: ToolPresentationInput;
  toolName: string;
  displayToolName: string;
  args: Record<string, unknown>;
  label: ReturnType<typeof toolLabelPhrase>;
  provisional: boolean;
  target: ReturnType<typeof resolveRailTarget>;
  command: string | undefined;
  query: string | undefined;
  widgetDetail: ReturnType<typeof extractWidgetDetail>;
  session: ReturnType<typeof sessionStepPhrases>;
  mcp: ReturnType<typeof mcpStepPhrases> | Record<string, never>;
  description: ReturnType<typeof resolveStepDescription>;
  stopped: boolean;
  describedTitle: ReturnType<typeof textPhrase> | undefined;
  /** A described step shows no command beside the title: the program is its own field. */
  briefCommand: string | undefined;
}

function collectStepFacts(input: ToolPresentationInput): StepFacts {
  const args = input.args ?? {};
  const evidencePath =
    typeof input.rawOutput === "string" ? extractResultPath(input.rawOutput) : undefined;
  const toolName = input.toolName.toLowerCase();
  const command = toolName.startsWith("shell_")
    ? resolveShellCommand(args, input.argsPreview)
    : extractToolCommand(args);
  // The model's description names the step; a stopped step keeps the catalog's failure title and
  // shows the description beneath it.
  const description = resolveStepDescription(toolName, args, input.argsPreview);
  const outcome = railOutcome(input.phase, input.isError);
  const stopped = outcome === "failed" || outcome === "cancelled";
  const describedTitle = description && !stopped ? textPhrase(description) : undefined;
  return {
    input,
    toolName,
    displayToolName:
      toolName === "shell_task" ? (resolveShellTaskHandlerName(args.action) ?? toolName) : toolName,
    args,
    label: toolLabelPhrase({ toolName: input.toolName, args }),
    provisional: input.phase === "running" || input.phase === "pending",
    target: resolveRailTarget({
      toolName,
      args,
      ...(evidencePath ? { evidencePath } : {}),
      formatPath: displayTargetPath
    }),
    command,
    query: extractToolQuery(args, input.toolName),
    widgetDetail:
      typeof input.rawOutput === "string"
        ? widgetDetailPhraseFromOutput(input.rawOutput)
        : extractWidgetDetail(args),
    session: sessionStepPhrases(
      toolName,
      args,
      input.phase === "completed" && !input.isError ? input.rawOutput : undefined
    ),
    mcp:
      input.isError || input.phase === "failed"
        ? {}
        : mcpStepPhrases(toolName, args, input.phase === "completed" ? input.rawOutput : undefined),
    description,
    stopped,
    describedTitle,
    briefCommand: describedTitle ? undefined : command
  };
}

function resolveStepSubtitlePhrase(facts: StepFacts): DisplayPhrase | undefined {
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
function resolveStepSummaryPhrase(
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

function buildToolStepPresentation(input: ToolPresentationInput): MessagePresentation {
  const facts = collectStepFacts(input);
  const { toolName, args, session, mcp, command, query, target } = facts;
  const program = shellProgram(facts.displayToolName, command);
  const toolTitle =
    session.title ??
    mcp.title ??
    facts.describedTitle ??
    resolveToolTitle(
      input.toolName,
      facts.label,
      args,
      input.phase,
      input.resultKind,
      input.isError
    );
  const titlePhrase: DisplayPhrase = typeof toolTitle === "string" ? { key: toolTitle } : toolTitle;
  const title = renderBasePhrase(titlePhrase);
  const subtitlePhrase = resolveStepSubtitlePhrase(facts);
  const subtitle = subtitlePhrase ? renderBasePhrase(subtitlePhrase) : undefined;
  const summaryPhrase = resolveStepSummaryPhrase(facts, title);
  const stepOutcome = settledOutcome(input);
  const summary = renderBasePhrase(summaryPhrase);
  const phrases = catalogPhrases({
    title: titlePhrase,
    subtitle: subtitlePhrase,
    summary: summaryPhrase,
    outcome: stepOutcome?.phrase
  });
  const icon: PresentationIcon =
    input.resultKind === "vision_attach" ? "image" : resolveToolPresentationIcon(input.toolName);
  const mcpServer = mcpServerLabel(toolName);
  const targetPath = target?.path;

  return {
    kind: "tool",
    phase: input.phase,
    title,
    summary,
    ...(stepOutcome ? { outcome: stepOutcome.text } : {}),
    ...(phrases ? { phrases } : {}),
    icon,
    ...(subtitle ? { subtitle } : {}),
    ...(targetPath ? { targetPath } : {}),
    ...(mcpServer ? { mcpServer } : {}),
    ...(command ? { command } : {}),
    ...(program ? { program } : {}),
    ...(query ? { query } : {}),
    ...carriedFields(input),
    ...outlineToolPresentationFields(toolName, args),
    ...cardToolPresentationFields(toolName, args)
  };
}

/** Plain display text for session persistence (no Unicode glyph prefixes). */
export function toolPresentationDisplayText(presentation: MessagePresentation): string {
  if (presentation.phase === "running" || presentation.phase === "pending") {
    return `${presentation.title}…`;
  }
  if (presentation.phase === "failed") {
    return `${presentation.title} — failed`;
  }
  return presentation.title;
}
