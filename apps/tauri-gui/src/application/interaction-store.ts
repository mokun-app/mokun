/**
 * Prompt display models derived from the canonical pending asks.
 * Permission decisions stay runtime-owned (`resolvePermission` /
 * `resolveUserInput`); this module validates wire payloads for display.
 * Authority: `PendingUserInput`/`PendingPermission` in
 * `MokunModels+AgentState.swift`, projected by `state-broadcaster.ts`.
 */
import { readDryRunAsk, type DryRunAskView } from "../domain/agent-dry-run.js";
import type { UserInputAnswered } from "./user-input-submission.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

/** One scope an answer may be remembered for (`PermissionAlwaysOption` of the runtime's dialog text). */
export interface PermissionAlwaysOptionView {
  id: string;
  kind: "path" | "rule" | "prefix" | "mcpTool" | "mode";
  label: string;
  help: string;
  /** The folder, the settings rule, the approval mode (`mode`), or the first name of `values`. */
  value: string;
  /** Every command prefix or tool name the choice saves. */
  values: string[];
}

/** One argument of the call as the runtime words it (`mcp-argument-fields.ts`). */
export interface PermissionFieldView {
  label: string;
  /** "" for a group: the label heads the fields one level deeper. */
  value: string;
  /** The connector's own description of the field, for a tooltip. */
  hint?: string;
  /** Multi-line or long: shown as a monospaced block. */
  block: boolean;
  depth: number;
}

/** The dialog text the runtime owns: no client builds a title, tool label or scope of its own. */
export interface PermissionPresentationView {
  /** False: offer no Allow. Absent from a runtime that does not send the flags. */
  canAllow?: boolean;
  refused?: boolean;
  flagged?: boolean;
  title: string;
  subtitle: string;
  preview?: string;
  /** Unified diff of what a file-writing call would change. */
  diff?: string;
  /** The call's arguments as a read-only form (an MCP tool); absent when the preview is a command. */
  fields?: PermissionFieldView[];
  /** What the call does in one sentence, in this app's language; absent when none was learned. */
  sentence?: string;
  alwaysLabel: string;
  alwaysOptions: PermissionAlwaysOptionView[];
}

function readField(value: unknown): PermissionFieldView | null {
  if (!isRecord(value)) return null;
  const { label, value: text, hint, block, depth } = value;
  if (typeof label !== "string" || typeof text !== "string") return null;
  return {
    label,
    value: text,
    ...(typeof hint === "string" && hint ? { hint } : {}),
    block: block === true,
    depth: typeof depth === "number" && depth > 0 ? Math.floor(depth) : 0
  };
}

function sameFields(
  a: readonly PermissionFieldView[] | undefined,
  b: readonly PermissionFieldView[] | undefined
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.length === b.length &&
    a.every((field, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        field.label === other.label &&
        field.value === other.value &&
        field.hint === other.hint &&
        field.block === other.block &&
        field.depth === other.depth
      );
    })
  );
}

const ALWAYS_KINDS: ReadonlySet<string> = new Set(["path", "rule", "prefix", "mcpTool", "mode"]);

function readAlwaysOption(value: unknown): PermissionAlwaysOptionView | null {
  if (!isRecord(value)) return null;
  const { id, kind, label, help, value: scope, values } = value;
  if (typeof id !== "string" || typeof kind !== "string" || !ALWAYS_KINDS.has(kind)) return null;
  if (typeof label !== "string" || typeof scope !== "string") return null;
  const list = Array.isArray(values)
    ? values.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    id,
    kind: kind as PermissionAlwaysOptionView["kind"],
    label,
    help: typeof help === "string" ? help : "",
    value: scope,
    values: list.length > 0 ? list : [scope]
  };
}

/** The runtime's answer flags (`permission-ask-flags.ts`); a runtime without them sends none. */
function readAskFlags(record: Record<string, unknown>) {
  const { canAllow, refused, flagged } = record;
  return {
    ...(typeof canAllow === "boolean" ? { canAllow } : {}),
    ...(typeof refused === "boolean" ? { refused } : {}),
    ...(typeof flagged === "boolean" ? { flagged } : {})
  };
}

function readPermissionPresentation(value: unknown, toolName: string): PermissionPresentationView {
  const record = isRecord(value) ? value : {};
  const options = Array.isArray(record.alwaysOptions)
    ? record.alwaysOptions.flatMap((entry) => readAlwaysOption(entry) ?? [])
    : [];
  const fields = Array.isArray(record.fields)
    ? record.fields.flatMap((entry) => readField(entry) ?? [])
    : [];
  return {
    title: typeof record.title === "string" ? record.title : toolName,
    subtitle: typeof record.subtitle === "string" ? record.subtitle : "",
    ...(typeof record.preview === "string" && record.preview.length > 0
      ? { preview: record.preview }
      : {}),
    ...(typeof record.diff === "string" && record.diff ? { diff: record.diff } : {}),
    ...(fields.length > 0 ? { fields } : {}),
    ...(typeof record.sentence === "string" && record.sentence
      ? { sentence: record.sentence }
      : {}),
    ...readAskFlags(record),
    alwaysLabel: typeof record.alwaysLabel === "string" ? record.alwaysLabel : "",
    alwaysOptions: options
  };
}

function samePresentation(a: PermissionPresentationView, b: PermissionPresentationView): boolean {
  return (
    a.title === b.title &&
    a.subtitle === b.subtitle &&
    a.preview === b.preview &&
    a.diff === b.diff &&
    sameFields(a.fields, b.fields) &&
    a.sentence === b.sentence &&
    a.canAllow === b.canAllow &&
    a.refused === b.refused &&
    a.flagged === b.flagged &&
    a.alwaysLabel === b.alwaysLabel &&
    a.alwaysOptions.length === b.alwaysOptions.length &&
    a.alwaysOptions.every((option, index) => {
      const other = b.alwaysOptions[index];
      return (
        other !== undefined &&
        option.id === other.id &&
        option.label === other.label &&
        option.value === other.value &&
        option.values.join("\n") === other.values.join("\n")
      );
    })
  );
}

export interface PendingPermissionView {
  toolCallId: string;
  toolName: string;
  reason: string;
  safetyWarning?: string;
  /**
   * `shell-safety-policy.ts` level (`destructive` / `secret_exposure` /
   * `secret_write`). Its presence alone forbids an "always" choice.
   */
  safetyLevel?: string;
  /** An out-of-workspace write (the header shows a folder). */
  isPathPrompt: boolean;
  /** Sub-agent that made the call; absent for the main agent's own calls. */
  requestedBy?: { id: string; name: string };
  /**
   * The agent's stated reason (`tool-call-purpose.ts`) — a claim, shown
   * attributed to the agent below `reason`, never instead of it.
   */
  purpose?: string;
  /** A dry run's question about one MCP tool (`reason` is its label): run it for real or skip it. */
  dryRun?: DryRunAskView;
  presentation: PermissionPresentationView;
}

export function readPendingPermission(value: unknown): PendingPermissionView | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return null;
  if (typeof value.toolCallId !== "string" || value.toolCallId.length === 0) return null;
  if (typeof value.toolName !== "string" || value.toolName.length === 0) return null;
  const view: PendingPermissionView = {
    toolCallId: value.toolCallId,
    toolName: value.toolName,
    reason: typeof value.reason === "string" ? value.reason : "",
    isPathPrompt:
      typeof value.rememberPathPrefix === "string" && value.rememberPathPrefix.length > 0,
    presentation: readPermissionPresentation(value.presentation, value.toolName)
  };
  if (typeof value.safetyWarning === "string" && value.safetyWarning.length > 0) {
    view.safetyWarning = value.safetyWarning;
  }
  if (typeof value.safetyLevel === "string" && value.safetyLevel.length > 0) {
    view.safetyLevel = value.safetyLevel;
  }
  const requestedBy = value.requestedBy;
  if (
    isRecord(requestedBy) &&
    typeof requestedBy.id === "string" &&
    typeof requestedBy.name === "string" &&
    requestedBy.name.length > 0
  ) {
    view.requestedBy = { id: requestedBy.id, name: requestedBy.name };
  }
  if (typeof value.purpose === "string" && value.purpose.trim().length > 0) {
    view.purpose = value.purpose.trim();
  }
  const dryRun = readDryRunAsk(value.dryRun);
  if (dryRun) view.dryRun = dryRun;
  return view;
}

/** Content equality for stable view references across identical snapshots. */
export function samePendingPermission(
  a: PendingPermissionView | null,
  b: PendingPermissionView | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.toolCallId === b.toolCallId &&
    a.toolName === b.toolName &&
    a.reason === b.reason &&
    a.safetyWarning === b.safetyWarning &&
    a.safetyLevel === b.safetyLevel &&
    a.isPathPrompt === b.isPathPrompt &&
    a.requestedBy?.id === b.requestedBy?.id &&
    a.purpose === b.purpose &&
    a.dryRun?.hint === b.dryRun?.hint &&
    (a.dryRun === undefined) === (b.dryRun === undefined) &&
    samePresentation(a.presentation, b.presentation)
  );
}

export function samePendingUserInput(
  a: PendingUserInputView | null,
  b: PendingUserInputView | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.question === b.question &&
    a.reason === b.reason &&
    a.allowFreeform === b.allowFreeform &&
    a.multiSelect === b.multiSelect &&
    a.placeholder === b.placeholder &&
    a.stepLabel === b.stepLabel &&
    a.walk?.isFirst === b.walk?.isFirst &&
    a.walk?.isLast === b.walk?.isLast &&
    JSON.stringify(a.answered) === JSON.stringify(b.answered) &&
    a.fallbackHint === b.fallbackHint &&
    a.options.length === b.options.length &&
    a.options.every(
      (option, index) =>
        option.id === b.options[index]?.id &&
        option.label === b.options[index]?.label &&
        option.description === b.options[index]?.description
    )
  );
}

export type UserInputKind = "choice" | "text" | "other";

export interface PendingUserInputOption {
  id: string;
  label: string;
  description?: string;
}

export interface PendingUserInputView {
  id: string;
  kind: UserInputKind;
  question: string;
  reason?: string;
  options: PendingUserInputOption[];
  allowFreeform: boolean;
  /** Choice step the user may tick several options of. */
  multiSelect?: boolean;
  placeholder?: string;
  /** Swift `progressLabel`: "2/3", only for a questionnaire of several steps. */
  stepLabel?: string;
  /** A questionnaire of several steps, walked back and forth and sent at the end. */
  walk?: { isFirst: boolean; isLast: boolean };
  /** This step's earlier answer when the person came back to it. */
  answered?: UserInputAnswered;
  /** Swift `fallbackHint`: how to type an answer for a kind without native UI. */
  fallbackHint?: string;
}

/** Swift `UserInputStepPresentation.fallbackHint` copy, keyed by wire kind. */
function fallbackHintOf(kind: string): string | undefined {
  switch (kind) {
    case "treeSelect":
      return uiText("interactions.userInput.fallbackTree");
    case "fileSelect":
      return uiText("interactions.userInput.fallbackFile");
    case "form":
      return uiText("interactions.userInput.fallbackForm");
    default:
      return undefined;
  }
}

function readUserInputOption(value: unknown): PendingUserInputOption | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.label !== "string") return null;
  return {
    id: value.id,
    label: value.label,
    ...(typeof value.description === "string" ? { description: value.description } : {})
  };
}

function readAnswered(value: unknown): UserInputAnswered | undefined {
  if (!isRecord(value) || typeof value.answer !== "string") return undefined;
  const ids = Array.isArray(value.optionIds)
    ? value.optionIds.filter((id): id is string => typeof id === "string")
    : undefined;
  return {
    answer: value.answer,
    ...(typeof value.optionId === "string" ? { optionId: value.optionId } : {}),
    ...(ids && ids.length > 0 ? { optionIds: ids } : {}),
    ...(typeof value.customText === "string" ? { customText: value.customText } : {})
  };
}

/**
 * Mirror Swift `resolvedKind`: explicit choice/text win; tree/file/form kinds
 * fall back to a typed answer; a missing kind derives from option presence.
 */
export function readPendingUserInput(value: unknown): PendingUserInputView | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.question !== "string" || value.question.length === 0) return null;
  const options: PendingUserInputOption[] = [];
  if (Array.isArray(value.options)) {
    for (const option of value.options) {
      const parsed = readUserInputOption(option);
      if (parsed) options.push(parsed);
    }
  }
  const kind: UserInputKind =
    value.kind === "choice" || (value.kind === undefined && options.length > 0)
      ? "choice"
      : value.kind === "text" || (value.kind === undefined && options.length === 0)
        ? "text"
        : "other";
  const view: PendingUserInputView = {
    id: value.id,
    kind,
    question: value.question,
    options,
    allowFreeform: value.allowFreeform === true
  };
  if (typeof value.reason === "string" && value.reason.length > 0) view.reason = value.reason;
  if (kind === "choice" && value.multiSelect === true && options.length > 1)
    view.multiSelect = true;
  if (typeof value.placeholder === "string" && value.placeholder.length > 0) {
    view.placeholder = value.placeholder;
  }
  if (typeof value.stepCount === "number" && value.stepCount > 1) {
    const index = typeof value.stepIndex === "number" ? value.stepIndex : 0;
    view.stepLabel = `${index + 1}/${value.stepCount}`;
    view.walk = { isFirst: index === 0, isLast: index >= value.stepCount - 1 };
  }
  const answered = readAnswered(value.answered);
  if (answered) view.answered = answered;
  const hint = typeof value.kind === "string" ? fallbackHintOf(value.kind) : undefined;
  if (kind === "other" && hint) view.fallbackHint = hint;
  return view;
}
