import { toolLabelPhrase } from "./formatters/tool-labels.js";
import { outlineToolPresentationFields } from "./conversation-outline.js";
import { emailDraftToolPresentationFields } from "./email-draft.js";
import { followUpsToolPresentationFields } from "./follow-ups.js";
import { placesToolPresentationFields } from "./places.js";
import { carriesLineCounts } from "./diff-stats.js";
import { isWriteDiffStep } from "./build-files-changed-summary.js";
import {
  observedWrittenFiles,
  extractResultPath,
  widgetDetailPhraseFromOutput
} from "./result-evidence.js";
import { extractToolCommand, extractToolQuery } from "./tool-arg-extract.js";
import { displayTargetPath, resolveRailTarget } from "./tool-display-target.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { mcpServerLabel, mcpStepPhrases, resolveMcpRailTitle } from "./mcp-step-phrases.js";
import { PREVIEW_TITLE_KEY } from "./preview-step.js";
import { resolveShellCommand, shellArgv0Brief } from "./shell-step-presentation.js";
import { resolveEffectiveArtifactToolName } from "../../tools/artifact/artifact-actions.js";
import { resolveEffectiveSessionToolName } from "../../tools/session-actions.js";
import { sessionStepPhrases } from "./session-message-result.js";
import { resolveStepDescription } from "./step-description.js";
import { DECLINED_TITLE, railOutcome } from "./tool-rail-titles.js";
import { deriveStepOutcome, type StepOutcome } from "./display-outcome.js";
import { shellExitCode } from "./display-detail-output.js";
import { coerceJsonObject } from "../../utils/tool-arg-utils.js";
import { resolveToolTitle } from "./step-title.js";
import { declaresCancelledResult } from "../../tools/tool-result/tool-result-outcome.js";
import {
  extractWidgetDetail,
  resolveStepSubtitlePhrase,
  resolveStepSummaryPhrase
} from "./step-row-text.js";
import { testRunNeedsLook, testRunOf, testRunTitle } from "./test-run-step.js";
import type { TestReport } from "../../tools/shell/test-report.js";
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

/** Tools no longer offered whose steps stay in stored transcripts: icon only (the title lives in `TOOL_RAIL_TITLES`). */
const STORED_ONLY_TOOL_ICONS: Readonly<Record<string, PresentationIcon>> = {
  image_playground_generate: "image"
};

export function resolveToolPresentationIcon(toolName: string): PresentationIcon {
  const name = toolName.toLowerCase();
  if (name.startsWith("mcp")) return "mcp";
  return BUILTIN_TOOL_ICONS[name] ?? STORED_ONLY_TOOL_ICONS[name] ?? "tool";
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

/** The result phrase of a finished or called-off step (`deriveStepOutcome`); a running step has none. */
function settledOutcome(input: {
  toolName: string;
  args?: Record<string, unknown>;
  phase: PresentationPhase;
  isError?: boolean;
  rawOutput?: string;
}): StepOutcome | undefined {
  if (typeof input.rawOutput !== "string") return undefined;
  const settled =
    input.phase === "completed" ||
    input.phase === "failed" ||
    (input.phase === "cancelled" && declaresCancelledResult(input.rawOutput));
  if (!settled) return undefined;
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
  /** The user said no to the call, so it never ran. */
  declined?: boolean;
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
  /** A create call that replaced a file already there: an edit, not a new file. */
  replacedFile?: true;
  /** The call was answered without running (dry run): the step claims nothing. */
  previewed?: true;
  /** The tests the call ran: the step is their report. */
  tests?: TestReport;
}

/** The `session` and `artifact` frontdoors present as the handler their action runs. */
export function buildToolPresentation(input: ToolPresentationInput): MessagePresentation {
  const name = input.toolName.toLowerCase();
  const handler = resolveEffectiveArtifactToolName(
    resolveEffectiveSessionToolName(name, input.args ?? {}),
    input.args ?? {}
  );
  const effective = handler === name ? input : { ...input, toolName: handler };
  if (effective.previewed) return buildPreviewPresentation(effective);
  const settled = input.phase === "completed" || input.phase === "failed";
  const tests = settled ? testRunOf(effective, input.rawOutput) : undefined;
  const presentation = tests
    ? buildToolStepPresentation({ ...effective, phase: "completed", isError: false, tests })
    : buildToolStepPresentation(effective);
  const { icon } = presentation;
  return isWriteDiffStep({ kind: "tool", phase: input.phase, icon, toolName: input.toolName })
    ? { ...presentation, countsInDiff: true }
    : presentation;
}

/**
 * A previewed step is done under the preview title, "not run". Its subject
 * comes from the arguments alone, and it carries no file, diff or card field:
 * nothing exists that they could name.
 */
function buildPreviewPresentation(input: ToolPresentationInput): MessagePresentation {
  const { rawOutput: _rawOutput, ...call } = input;
  const facts = collectStepFacts({ ...call, phase: "completed" });
  const { toolName, description, command } = facts;
  const mcpServer = mcpServerLabel(toolName);
  // A completed step may name its file from the result; a preview has only the arguments.
  const named =
    (description ?? (typeof input.args?.title === "string" ? input.args.title.trim() : "")) ||
    (toolName.startsWith("mcp_") ? resolveMcpRailTitle(input.toolName) : "");
  const subtitlePhrase =
    resolveStepSubtitlePhrase(facts) ?? (named ? textPhrase(named) : undefined);
  const titlePhrase: DisplayPhrase = { key: PREVIEW_TITLE_KEY };
  const summaryPhrase = subtitlePhrase ?? textPhrase("");
  const outcomePhrase = phrase("outcome.not_run");
  const program = shellProgram(facts.displayToolName, command);
  const phrases = catalogPhrases({
    title: titlePhrase,
    subtitle: subtitlePhrase,
    summary: summaryPhrase,
    outcome: outcomePhrase
  });
  return {
    kind: "tool",
    phase: "completed",
    title: renderBasePhrase(titlePhrase),
    summary: renderBasePhrase(summaryPhrase),
    outcome: renderBasePhrase(outcomePhrase),
    ...(phrases ? { phrases } : {}),
    icon: resolveToolPresentationIcon(input.toolName),
    ...(subtitlePhrase ? { subtitle: renderBasePhrase(subtitlePhrase) } : {}),
    ...(mcpServer ? { mcpServer } : {}),
    ...(command ? { command } : {}),
    ...(program ? { program } : {}),
    ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
    ...(input.startedAt ? { startedAt: input.startedAt } : {}),
    ...(input.completedAt ? { completedAt: input.completedAt } : {})
  };
}

/** What `buildToolStepPresentation` resolves once per step, before it words title, subtitle and summary. */
export interface StepFacts {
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
  const describedTitle =
    description && !stopped && !input.tests ? textPhrase(description) : undefined;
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

function buildToolStepPresentation(input: ToolPresentationInput): MessagePresentation {
  const facts = collectStepFacts(input);
  const { toolName, args, session, mcp, command, query, target } = facts;
  const program = shellProgram(facts.displayToolName, command);
  const toolTitle =
    session.title ??
    mcp.title ??
    (input.tests ? testRunTitle(input.tests) : undefined) ??
    facts.describedTitle ??
    (input.declined ? DECLINED_TITLE : undefined) ??
    resolveToolTitle(
      input.replacedFile ? "workspace_write" : input.toolName,
      facts.label,
      args,
      input.phase,
      input.resultKind,
      input.isError,
      typeof input.rawOutput === "string" &&
        shellExitCode(toolName, input.rawOutput, coerceJsonObject(input.rawOutput)) !== undefined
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
    ...(input.tests && testRunNeedsLook(input.tests) ? { tone: "warning" as const } : {}),
    ...(phrases ? { phrases } : {}),
    icon,
    ...(subtitle ? { subtitle } : {}),
    ...(targetPath ? { targetPath } : {}),
    ...(target?.paths ? { targetPaths: target.paths } : {}),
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
