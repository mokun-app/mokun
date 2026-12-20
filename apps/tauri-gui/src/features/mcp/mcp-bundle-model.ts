/**
 * MCP Bundle install model (Swift `McpBundleInstallModel`): the runtime's
 * preview, the answers to its `userConfig` questions and the pure rules that
 * turn answers into the `installMcpBundle` payload. Pure — no IPC, no UI.
 */

import { isRecord } from "../../domain/is-record.js";

export type McpBundleFieldType = "string" | "number" | "boolean" | "directory" | "file";

export interface McpBundleField {
  key: string;
  type: McpBundleFieldType;
  title: string;
  description?: string;
  required: boolean;
  sensitive: boolean;
  multiple: boolean;
  default?: string | number | boolean | string[];
}

export interface McpBundlePreview {
  digest: string;
  displayName: string;
  version: string;
  description: string;
  author?: string;
  userConfig: McpBundleField[];
  tools: string[];
  incompatibility?: string;
  installed: boolean;
}

/** One answer: a switch, one text, or a list of texts (`multiple`). */
export type McpBundleAnswer = boolean | string | string[];
export type McpBundleAnswers = Record<string, McpBundleAnswer>;

const FIELD_TYPES: readonly string[] = ["string", "number", "boolean", "directory", "file"];

function readField(value: unknown): McpBundleField | null {
  if (!isRecord(value) || typeof value.key !== "string") return null;
  if (typeof value.type !== "string" || !FIELD_TYPES.includes(value.type)) return null;
  const fallback = value.default;
  const stringList = Array.isArray(fallback)
    ? fallback.filter((item): item is string => typeof item === "string")
    : null;
  return {
    key: value.key,
    type: value.type as McpBundleFieldType,
    title: typeof value.title === "string" && value.title.length > 0 ? value.title : value.key,
    ...(typeof value.description === "string" ? { description: value.description } : {}),
    required: value.required === true,
    sensitive: value.sensitive === true,
    multiple: value.multiple === true,
    ...(typeof fallback === "string" ||
    typeof fallback === "number" ||
    typeof fallback === "boolean"
      ? { default: fallback }
      : stringList
        ? { default: stringList }
        : {})
  };
}

export function readMcpBundlePreview(value: unknown): McpBundlePreview | null {
  if (!isRecord(value) || typeof value.digest !== "string" || typeof value.name !== "string") {
    return null;
  }
  const tools = Array.isArray(value.tools) ? value.tools : [];
  const fields = Array.isArray(value.userConfig) ? value.userConfig : [];
  return {
    digest: value.digest,
    displayName:
      typeof value.displayName === "string" && value.displayName.length > 0
        ? value.displayName
        : value.name,
    version: typeof value.version === "string" ? value.version : "",
    description: typeof value.description === "string" ? value.description : "",
    ...(typeof value.author === "string" && value.author.length > 0
      ? { author: value.author }
      : {}),
    userConfig: fields.map(readField).filter((field) => field !== null),
    tools: tools
      .map((tool) => (isRecord(tool) && typeof tool.name === "string" ? tool.name : null))
      .filter((name) => name !== null),
    ...(typeof value.incompatibility === "string" && value.incompatibility.length > 0
      ? { incompatibility: value.incompatibility }
      : {}),
    installed: value.installed === true
  };
}

/** Lists hold paths or texts one by one; every other type holds a single value. */
export function isListField(field: McpBundleField): boolean {
  return field.multiple && field.type !== "boolean";
}

/** The preview's defaults, pre-filled: a switch is off and a list empty unless the bundle says otherwise. */
export function seedAnswers(fields: readonly McpBundleField[]): McpBundleAnswers {
  const answers: McpBundleAnswers = {};
  for (const field of fields) {
    const fallback = field.default;
    if (field.type === "boolean") {
      answers[field.key] = fallback === true;
    } else if (isListField(field)) {
      answers[field.key] = Array.isArray(fallback)
        ? [...fallback]
        : fallback === undefined
          ? []
          : [String(fallback)];
    } else {
      answers[field.key] = Array.isArray(fallback) ? (fallback[0] ?? "") : String(fallback ?? "");
    }
  }
  return answers;
}

function textOf(answer: McpBundleAnswer | undefined): string {
  return typeof answer === "string" ? answer.trim() : "";
}

function listOf(answer: McpBundleAnswer | undefined): string[] {
  return Array.isArray(answer) ? answer.map((item) => item.trim()).filter((item) => item) : [];
}

function numberOf(answer: McpBundleAnswer | undefined): number | null {
  const text = textOf(answer);
  if (text.length === 0) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function isAnswered(field: McpBundleField, answer: McpBundleAnswer | undefined): boolean {
  if (field.type === "boolean") return true;
  if (isListField(field)) return listOf(answer).length > 0;
  if (field.type === "number") return numberOf(answer) !== null;
  return textOf(answer).length > 0;
}

/** True while a required question has no (valid) answer. */
export function missingRequired(
  fields: readonly McpBundleField[],
  answers: McpBundleAnswers
): boolean {
  return fields.some((field) => field.required && !isAnswered(field, answers[field.key]));
}

/** The `userConfig` of `installMcpBundle`: answered questions only, typed as the manifest asks. */
export function userConfigOf(
  fields: readonly McpBundleField[],
  answers: McpBundleAnswers
): Record<string, string | number | boolean | string[]> {
  const config: Record<string, string | number | boolean | string[]> = {};
  for (const field of fields) {
    const answer = answers[field.key];
    if (field.type === "boolean") {
      config[field.key] = answer === true;
    } else if (isListField(field)) {
      const list = listOf(answer);
      if (list.length > 0) config[field.key] = list;
    } else if (field.type === "number") {
      const value = numberOf(answer);
      if (value !== null) config[field.key] = value;
    } else if (textOf(answer).length > 0) {
      config[field.key] = textOf(answer);
    }
  }
  return config;
}

export interface McpBundleActions {
  /** Pick and preview a bundle; null when the picker was cancelled. */
  pick: () => Promise<{ token: string; preview: McpBundlePreview } | null>;
  install: (input: {
    token: string;
    digest: string;
    userConfig: Record<string, unknown>;
    scope: "global" | "project";
  }) => Promise<{ success: boolean; error?: string }>;
}
