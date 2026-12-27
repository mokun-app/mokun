/**
 * Default dual-channel enrichment.
 *
 * Handlers may still attach an explicit `<!--mokun-channel-->` trailer for
 * richer GUI chrome (see `workspace_search`). Every other tool inherits a
 * short `displaySummary` (via `formatToolResultBody`, with its catalog phrase)
 * and optional expand-only `displayActions` here — one plane, not N per-tool patches.
 *
 * Never write these fields into model history; finalize strips the trailer
 * and keeps `modelContent` on the body (+ modelAttachments).
 */

import { resolveEffectiveArtifactToolName } from "../../tools/artifact/artifact-actions.js";
import { formatToolResultBody } from "../presentation/formatters/tool-results.js";
import type { DualChannelPayload } from "./dual-channel.js";
import {
  extractTestFailureCatalog,
  isTestCommand
} from "../../tools/shell/shell-result-interpretation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isToolResultFailure } from "../../tools/tool-result/tool-result-outcome.js";
import { deriveStepDetail } from "../presentation/display-detail.js";

const MAX_ACTIONS = 12; // @provenance cap
/** Head of the action line that names a file a result wrote or returned. */
export const ACTION_PATH_PREFIX = "Path: ";

function tryParseJsonObject(body: string): Record<string, unknown> | null {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("default-dual-channel.tryParseJsonObject", error, "probe");
    return null;
  }
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function pathishActions(record: Record<string, unknown>): string[] {
  const actions: string[] = [];
  const path = stringField(record, "path", "relativePath", "file", "outputPath", "artifactPath");
  if (path) actions.push(`${ACTION_PATH_PREFIX}${path}`);
  const files = record.files;
  if (Array.isArray(files)) {
    for (const file of files.slice(0, MAX_ACTIONS)) {
      if (!file || typeof file !== "object") continue;
      const nested = stringField(file as Record<string, unknown>, "path", "relativePath", "file");
      if (nested) actions.push(`${ACTION_PATH_PREFIX}${nested}`);
    }
  }
  const url = stringField(record, "url", "sourceUrl", "href");
  if (url) actions.push(`URL: ${url}`);
  const title = stringField(record, "title", "name", "label");
  if (title) actions.push(`Title: ${title}`);
  return actions;
}

function lineActions(body: string, limit: number): string[] {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, limit);
}

/** Exit code, folder and command of a shell or git result; its first lines otherwise. */
function shellActions(body: string, args?: Record<string, unknown>): string[] {
  const record = tryParseJsonObject(body);
  if (record) {
    const actions: string[] = [];
    const exit = record.exitCode ?? record.exit_code ?? record.code;
    if (typeof exit === "number" || typeof exit === "string") {
      actions.push(`Exit: ${exit}`);
    }
    const cwd = stringField(record, "cwd", "workdir");
    if (cwd) actions.push(`cwd: ${cwd}`);
    const cmd =
      stringField(record, "command") ??
      (typeof args?.command === "string" ? args.command.trim() : undefined);
    if (cmd) actions.push(cmd.length > 120 ? `${cmd.slice(0, 117)}…` : cmd);
    if (actions.length) return actions.slice(0, MAX_ACTIONS);
  }
  return lineActions(body, 4);
}

/**
 * Expand-only action lines for known tool families. Empty when there is no
 * structured signal worth showing — GUI then relies on displaySummary alone.
 */
export function deriveDisplayActions(
  toolName: string,
  body: string,
  args?: Record<string, unknown>
): string[] {
  if (!body.trim()) return [];
  toolName = resolveEffectiveArtifactToolName(toolName, args ?? {});

  if (toolName === "workspace_search") {
    return lineActions(body, 8);
  }

  // Web rows show the pages in their typed detail, never as action lines.
  if (
    toolName === "web_search" ||
    toolName === "web_fetch" ||
    toolName === "web_collect" ||
    toolName === "web_scrape" ||
    toolName === "web_monitor" ||
    toolName === "download_file" ||
    toolName === "deep_research"
  ) {
    return [];
  }

  if (
    toolName === "create_artifact" ||
    toolName === "update_artifact" ||
    toolName === "patch_artifact" ||
    toolName === "create_whiteboard_artifact" ||
    toolName === "create_document" ||
    toolName === "create_spreadsheet" ||
    toolName === "create_presentation" ||
    toolName === "save_project_document"
  ) {
    const record = tryParseJsonObject(body);
    return record ? pathishActions(record).slice(0, MAX_ACTIONS) : [];
  }

  if (toolName.startsWith("shell_") || toolName.startsWith("git_")) {
    return shellActions(body, args);
  }

  if (
    toolName === "workspace_ls" ||
    toolName === "workspace_glob" ||
    toolName === "workspace_pwd"
  ) {
    return lineActions(body, 8);
  }

  const record = tryParseJsonObject(body);
  if (record) {
    const actions = pathishActions(record);
    if (actions.length) return actions.slice(0, MAX_ACTIONS);
  }

  return [];
}

/**
 * Merge handler-supplied channel fields with plane defaults. Explicit trailer
 * values always win.
 */
export function deriveDefaultDualChannel(input: {
  toolName: string;
  body: string;
  args?: Record<string, unknown>;
  existing?: DualChannelPayload | null;
}): DualChannelPayload {
  const channel: DualChannelPayload = { ...(input.existing ?? {}) };

  if (!channel.displaySummary?.trim()) {
    const body = formatToolResultBody({
      toolName: input.toolName,
      rawOutput: input.body,
      ...(input.args ? { args: input.args } : {})
    });
    const summary = body.text.trim();
    if (summary) {
      channel.displaySummary = summary;
      if (body.phrase) channel.displayPhrase = body.phrase;
    }
  }

  if (!channel.displayActions?.length) {
    const actions = deriveDisplayActions(input.toolName, input.body, input.args);
    if (actions.length) channel.displayActions = actions;
  }

  if (!channel.detail) {
    const detail = deriveStepDetail({
      toolName: input.toolName,
      output: input.body,
      args: input.args,
      failed: isToolResultFailure(input.body)
    });
    if (detail) channel.detail = detail;
  }

  if (
    !channel.structuredEvidence?.failingTests?.length &&
    /^(?:shell_exec|shell_start|shell_task|shell_read|shell_wait)$/u.test(input.toolName)
  ) {
    let command = typeof input.args?.command === "string" ? input.args.command : "";
    if (!command && input.body.trimStart().startsWith("{")) {
      try {
        const parsed = JSON.parse(input.body) as { command?: unknown };
        if (typeof parsed.command === "string") command = parsed.command;
      } catch {
        command = "";
      }
    }
    if (command && isTestCommand(command)) {
      const failingTests = extractTestFailureCatalog(input.body, 32);
      if (failingTests.length > 0) channel.structuredEvidence = { failingTests };
    }
  }

  return channel;
}
