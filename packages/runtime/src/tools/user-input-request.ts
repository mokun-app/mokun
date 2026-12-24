/**
 * Normalize request_user_input args into ordered steps for one UI pause.
 *
 * Steps carry a discriminant `kind`; a missing kind defaults to `choice` when
 * options exist, otherwise `text`. Text the model declared that exceeds its
 * field bound is cut at a grapheme and ends in an ellipsis, so the user sees
 * the cut.
 */

import {
  assessUserInputSteps,
  USER_INPUT_MAX_OPTIONS,
  USER_INPUT_MAX_STEPS
} from "./user-input-question-policy.js";
import type { UserInputStepPhrases } from "../contracts/presentation-types.js";
import { resolveWorkspaceToolPath } from "./workspace/workspace-path-resolve.js";
import { missingTargetError } from "./tool-arg-targets.js";
import { truncate } from "../utils/text-utils.js";
import * as path from "node:path";

export type UserInputStepKind = "choice" | "text" | "treeSelect" | "fileSelect" | "form";

export const USER_INPUT_MAX_TREE_NODES = 40; // @provenance cap
export const USER_INPUT_MAX_FORM_FIELDS = 8; // @provenance cap

export interface NormalizedUserInputOption {
  id: string;
  label: string;
  description?: string;
}

export interface NormalizedUserInputTreeNode {
  name: string;
  value?: string;
  children?: NormalizedUserInputTreeNode[];
}

export interface NormalizedUserInputFormField {
  id: string;
  kind: "choice" | "text";
  label: string;
  options?: NormalizedUserInputOption[];
  allowFreeform?: boolean;
  placeholder?: string;
}

export interface NormalizedUserInputStep {
  id: string;
  kind: UserInputStepKind;
  question: string;
  reason?: string;
  options: NormalizedUserInputOption[];
  allowFreeform: boolean;
  /** choice: several options may be ticked; the answer lists them all. */
  multiSelect?: boolean;
  placeholder?: string;
  /** treeSelect */
  tree?: NormalizedUserInputTreeNode[];
  /** fileSelect */
  allowFiles?: boolean;
  allowDirectories?: boolean;
  /** form */
  formFields?: NormalizedUserInputFormField[];
  /** Catalog phrases behind runtime-authored text (`agent/presentation/user-input-phrases.ts`). */
  phrases?: UserInputStepPhrases;
}

export type NormalizeUserInputResult =
  { ok: true; steps: NormalizedUserInputStep[] } | { ok: false; reason: string };

function normalizeOptions(rawOptions: unknown): NormalizedUserInputOption[] {
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .slice(0, USER_INPUT_MAX_OPTIONS)
    .map((raw, index): NormalizedUserInputOption | null => {
      if (typeof raw === "string") {
        const label = raw.trim();
        return label ? { id: `option_${index + 1}`, label } : null;
      }
      if (!raw || typeof raw !== "object") return null;
      const record = raw as Record<string, unknown>;
      const label = typeof record.label === "string" ? record.label.trim() : "";
      if (!label) return null;
      const rawId = typeof record.id === "string" ? record.id.trim() : "";
      const description =
        typeof record.description === "string" && record.description.trim()
          ? truncate(record.description.trim(), 500, "…")
          : undefined;
      return {
        id: rawId || `option_${index + 1}`,
        label: truncate(label, 120, "…"),
        ...(description ? { description } : {})
      };
    })
    .filter((option): option is NormalizedUserInputOption => option !== null);
}

function normalizeTreeNodes(
  raw: unknown,
  depth: number,
  budget: { remaining: number }
): NormalizedUserInputTreeNode[] {
  if (!Array.isArray(raw) || depth > 4 || budget.remaining <= 0) return [];
  const nodes: NormalizedUserInputTreeNode[] = [];
  for (const item of raw) {
    if (budget.remaining <= 0) break;
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? truncate(record.name.trim(), 120, "…") : "";
    if (!name) continue;
    budget.remaining -= 1;
    const value =
      typeof record.value === "string" && record.value.trim()
        ? truncate(record.value.trim(), 200, "")
        : undefined;
    const children = Array.isArray(record.children)
      ? normalizeTreeNodes(record.children, depth + 1, budget)
      : undefined;
    nodes.push({
      name,
      ...(value ? { value } : {}),
      ...(children?.length ? { children } : {})
    });
  }
  return nodes;
}

const USER_INPUT_KINDS: readonly UserInputStepKind[] = [
  "choice",
  "text",
  "treeSelect",
  "fileSelect",
  "form"
];

/** A declared kind wins; any other value is read from the step's structure. */
function resolveKind(
  raw: Record<string, unknown>,
  options: NormalizedUserInputOption[]
): UserInputStepKind {
  const declared = USER_INPUT_KINDS.find((kind) => kind === raw.kind);
  if (declared) return declared;
  if (Array.isArray(raw.tree) && raw.tree.length > 0) return "treeSelect";
  if (Array.isArray(raw.fields) && raw.fields.length > 0) return "form";
  return options.length > 0 ? "choice" : "text";
}

function normalizeStep(
  raw: Record<string, unknown>,
  index: number,
  defaults: { reason?: string; allowFreeform?: boolean; placeholder?: string }
): NormalizedUserInputStep | { error: string } {
  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  if (!question) return { error: `questions[${index}] requires question` };
  const options = normalizeOptions(raw.options);
  const kind = resolveKind(raw, options);

  // A typed answer is always on offer; only an explicit `allow_freeform: false` takes it away.
  const allowFreeform =
    typeof raw.allow_freeform === "boolean"
      ? raw.allow_freeform
      : typeof defaults.allowFreeform === "boolean"
        ? defaults.allowFreeform
        : true;
  const multiSelect = kind === "choice" && options.length > 1 && raw.multi_select === true;
  const reason =
    typeof raw.reason === "string" && raw.reason.trim()
      ? truncate(raw.reason.trim(), 500, "…")
      : defaults.reason;
  const placeholder =
    typeof raw.placeholder === "string" && raw.placeholder.trim()
      ? truncate(raw.placeholder.trim(), 160, "…")
      : defaults.placeholder;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";

  const step: NormalizedUserInputStep = {
    id: rawId || `step_${index + 1}`,
    kind,
    question: truncate(question, 1_000, "…"),
    ...(reason ? { reason } : {}),
    options: kind === "choice" ? options : kind === "text" ? [] : options,
    allowFreeform: kind === "text" ? true : allowFreeform,
    ...(multiSelect ? { multiSelect: true } : {}),
    ...(placeholder ? { placeholder } : {})
  };

  if (kind === "treeSelect") {
    const tree = normalizeTreeNodes(raw.tree, 0, { remaining: USER_INPUT_MAX_TREE_NODES });
    if (tree.length === 0) {
      return { error: `questions[${index}] treeSelect requires a non-empty tree` };
    }
    step.tree = tree;
    step.allowFreeform = Boolean(raw.allow_freeform === true);
  }

  if (kind === "fileSelect") {
    step.allowFiles = raw.allow_files !== false;
    step.allowDirectories = raw.allow_directories === true;
    if (!step.allowFiles && !step.allowDirectories) {
      return { error: `questions[${index}] fileSelect needs allow_files or allow_directories` };
    }
  }

  if (kind === "form") {
    const fieldsRaw: unknown[] = Array.isArray(raw.fields) ? raw.fields : [];
    const formFields: NormalizedUserInputFormField[] = [];
    for (let i = 0; i < Math.min(fieldsRaw.length, USER_INPUT_MAX_FORM_FIELDS); i++) {
      const field = fieldsRaw[i];
      if (!field || typeof field !== "object") continue;
      const record = field as Record<string, unknown>;
      const label = typeof record.label === "string" ? record.label.trim() : "";
      if (!label) continue;
      const fieldKind = record.kind === "choice" ? "choice" : "text";
      const fieldOptions = normalizeOptions(record.options);
      formFields.push({
        id: typeof record.id === "string" && record.id.trim() ? record.id.trim() : `field_${i + 1}`,
        kind: fieldKind,
        label: truncate(label, 120, "…"),
        ...(fieldOptions.length ? { options: fieldOptions } : {}),
        ...(typeof record.allow_freeform === "boolean"
          ? { allowFreeform: record.allow_freeform }
          : {}),
        ...(typeof record.placeholder === "string" && record.placeholder.trim()
          ? { placeholder: truncate(record.placeholder.trim(), 160, "…") }
          : {})
      });
    }
    if (formFields.length === 0) {
      return { error: `questions[${index}] form requires fields[]` };
    }
    step.formFields = formFields;
    step.options = [];
  }

  return step;
}

/**
 * Build ordered steps from the `questions` array. The single-question form
 * (top-level `question`, `kind`, `options`, …) left the wire schema; it is
 * still read here for restored sessions and models that learned it elsewhere.
 */
export function normalizeRequestUserInputArgs(
  args: Record<string, unknown>
): NormalizeUserInputResult {
  const topReason =
    typeof args.reason === "string" && args.reason.trim()
      ? truncate(args.reason.trim(), 500, "…")
      : undefined;
  const topPlaceholder =
    typeof args.placeholder === "string" && args.placeholder.trim()
      ? truncate(args.placeholder.trim(), 160, "…")
      : undefined;
  const topAllow = typeof args.allow_freeform === "boolean" ? args.allow_freeform : undefined;

  const defaults = {
    ...(topReason ? { reason: topReason } : {}),
    ...(topAllow !== undefined ? { allowFreeform: topAllow } : {}),
    ...(topPlaceholder ? { placeholder: topPlaceholder } : {})
  };

  const rawQuestions = args.questions;
  const steps: NormalizedUserInputStep[] = [];

  if (Array.isArray(rawQuestions) && rawQuestions.length > 0) {
    for (let i = 0; i < Math.min(rawQuestions.length, USER_INPUT_MAX_STEPS + 1); i++) {
      const item: unknown = rawQuestions[i];
      if (!item || typeof item !== "object") {
        return { ok: false, reason: `questions[${i}] must be an object` };
      }
      const step = normalizeStep(item as Record<string, unknown>, i, defaults);
      if ("error" in step) return { ok: false, reason: step.error };
      steps.push(step);
    }
  } else {
    const question = typeof args.question === "string" ? args.question.trim() : "";
    if (!question) {
      return { ok: false, reason: missingTargetError("request_user_input") };
    }
    const step = normalizeStep(
      {
        question,
        options: args.options,
        ...(typeof args.kind === "string" ? { kind: args.kind } : {}),
        ...(args.multi_select === true ? { multi_select: true } : {}),
        ...(topAllow !== undefined ? { allow_freeform: topAllow } : {}),
        ...(topReason ? { reason: topReason } : {}),
        ...(topPlaceholder ? { placeholder: topPlaceholder } : {}),
        ...(typeof args.id === "string" ? { id: args.id } : {}),
        ...(args.tree !== undefined ? { tree: args.tree } : {}),
        ...(args.fields !== undefined ? { fields: args.fields } : {}),
        ...(args.allow_files !== undefined ? { allow_files: args.allow_files } : {}),
        ...(args.allow_directories !== undefined
          ? { allow_directories: args.allow_directories }
          : {})
      },
      0,
      defaults
    );
    if ("error" in step) return { ok: false, reason: step.error };
    steps.push(step);
  }

  const gate = assessUserInputSteps(
    steps.map((s) => ({
      question: s.question,
      optionCount: s.kind === "choice" ? s.options.length : 0
    }))
  );
  if (!gate.ok) return { ok: false, reason: gate.reason ?? "Invalid questions" };
  return { ok: true, steps };
}

/**
 * fileSelect answers must stay inside the workspace (TokenRing One M3).
 * Comma-/newline-separated multi-select is allowed; each path is checked.
 */
export function sanitizeFileSelectAnswer(
  answer: string,
  workspaceRoot: string
): { ok: true; answer: string } | { ok: false; reason: string } {
  const trimmed = answer.trim();
  if (!trimmed) {
    return { ok: false, reason: "fileSelect requires at least one path" };
  }
  const parts = trimmed
    .split(/[\n,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { ok: false, reason: "fileSelect requires at least one path" };
  }
  const root = path.resolve(workspaceRoot);
  const sanitized: string[] = [];
  for (const part of parts) {
    const resolved = resolveWorkspaceToolPath(part, workspaceRoot);
    if (resolved.kind === "outside") {
      return {
        ok: false,
        reason: `fileSelect path must stay inside the workspace: ${part}`
      };
    }
    const abs = path.resolve(root, resolved.relative);
    if (abs !== root && !abs.startsWith(root + path.sep)) {
      return {
        ok: false,
        reason: `fileSelect path must not escape the workspace: ${part}`
      };
    }
    const relative = path.relative(root, abs).split(path.sep).join("/");
    sanitized.push(relative === "" ? "." : relative);
  }
  return { ok: true, answer: sanitized.join("\n") };
}
