/**
 * What a hook written for Claude Code reads and answers.
 *
 * Its script knows Claude's tool names and argument fields, so a Mokun call is
 * shown to it as the Claude call doing the same thing, and the input it sends
 * back is turned into the Mokun call again. One Mokun call may edit several
 * files where Claude makes one call per file: the hook then runs once per file.
 */

import path from "node:path";

import { canonicalizePathBearingArgs } from "../dialect/tool-arg-normalize.js";
import { parseMcpServerId, mcpNameSegment } from "../../tools/mcp-tool-names.js";
import { extractWriteSubjectPaths } from "../../tools/tool-effects.js";
import { parseWorkspacePatch } from "../../tools/workspace-write/patch-parse.js";
import { hookInvocationTools } from "../../skills/skill-tool-capabilities.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";

type Fields = Record<string, unknown>;

export interface ClaudeHookCall {
  /** The payload as Claude Code would send it. */
  input: Fields;
  /** The Mokun arguments for the input the hook sent back; undefined when they have no counterpart. */
  restore?: (updated: Fields) => Fields | undefined;
}

interface ClaudeToolCall {
  name: string;
  input: Fields;
  /** Claude field → Mokun argument, for the fields a rewrite may change. */
  fields?: Readonly<Record<string, string>>;
}

interface FileEdit {
  file: string;
  before: string;
  after: string;
  replaceAll?: boolean;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const records = (value: unknown): Fields[] =>
  (Array.isArray(value) ? value : []).map(asRecord).filter((entry): entry is Fields => !!entry);
const defined = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

const SHELL_FIELDS = { command: "command", description: "description", timeout: "timeout_ms" };
const WRITE_FIELDS = { file_path: "path", content: "content" };
const EDIT_FIELDS = {
  file_path: "path",
  old_string: "old_string",
  new_string: "new_string",
  replace_all: "replace_all"
};
const READ_FIELDS = { file_path: "path" };
const SEARCH_FIELDS = { pattern: "query", path: "path" };

function shellCall(tool: string, args: Fields): ClaudeToolCall {
  return {
    name: "Bash",
    fields: SHELL_FIELDS,
    input: defined({
      command: text(args.command),
      description: args.description,
      timeout: args.timeout_ms,
      run_in_background: tool === "shell_start"
    })
  };
}

/** The edits of a patch; a created file is a `Write`, a deleted one an edit that leaves nothing. */
function patchCalls(patch: string, absolute: (file: string) => string): ClaudeToolCall[] {
  const edits: FileEdit[] = [];
  const created: ClaudeToolCall[] = [];
  for (const operation of parseWorkspacePatch(patch).operations) {
    if (operation.kind === "add") {
      const input = { file_path: absolute(operation.path), content: operation.content };
      created.push({ name: "Write", input });
    } else if (operation.kind === "delete") {
      edits.push({ file: operation.path, before: "", after: "" });
    } else {
      for (const hunk of operation.hunks) {
        edits.push({ file: operation.path, before: hunk.oldText, after: hunk.newText });
      }
      if (operation.moveTo) edits.push({ file: operation.moveTo, before: "", after: "" });
    }
  }
  return [...created, ...editCalls(edits, absolute)];
}

/** One `Edit` per file; several edits of one file are joined, so a check of the text sees all of it. */
function editCalls(
  edits: readonly FileEdit[],
  absolute: (file: string) => string
): ClaudeToolCall[] {
  const byFile = new Map<string, FileEdit[]>();
  for (const edit of edits) byFile.set(edit.file, [...(byFile.get(edit.file) ?? []), edit]);
  return [...byFile].map(([file, own]) => ({
    name: "Edit",
    input: {
      file_path: absolute(file),
      old_string: own.map((edit) => edit.before).join("\n"),
      new_string: own.map((edit) => edit.after).join("\n"),
      replace_all: own.some((edit) => edit.replaceAll === true)
    }
  }));
}

function fileEditsOf(tool: string, args: Fields): FileEdit[] {
  const own = text(args.path);
  const classic = (edit: Fields): FileEdit => ({
    file: text(edit.path) || own,
    before: text(edit.old_string),
    after: text(edit.new_string),
    replaceAll: edit.replace_all === true
  });
  const edits = [
    ...records(args.edits).map(classic),
    ...records(args.files).flatMap((file) =>
      records(file.edits).map((edit) => ({
        file: text(file.path),
        before: text(edit.anchor),
        after: text(edit.text)
      }))
    ),
    ...records(args.replacements).map((entry) => ({
      file: text(entry.path),
      before: "",
      after: text(entry.text)
    }))
  ].filter((edit) => edit.file);
  const seen = new Set(edits.map((edit) => edit.file));
  // Whatever shape the call has, every file it names is shown to the hook.
  const rest = extractWriteSubjectPaths(tool, args).filter((file) => !seen.has(file));
  return [
    ...edits,
    ...rest.map((file) => ({
      file,
      before: text(args.old_string) || text(args.existing_symbol),
      after: text(args.new_string) || text(args.content) || text(args.new_symbol),
      replaceAll: args.replace_all === true
    }))
  ];
}

function editToolCalls(
  tool: string,
  args: Fields,
  absolute: (file: string) => string
): ClaudeToolCall[] {
  if (text(args.patch).trim()) return patchCalls(text(args.patch), absolute);
  const calls = editCalls(fileEditsOf(tool, args), absolute);
  // Only the classic form has the one file and one text a rewrite can be put back into.
  const classic = typeof args.old_string === "string" && calls.length === 1;
  return classic ? calls.map((call) => ({ ...call, fields: EDIT_FIELDS })) : calls;
}

function readCalls(args: Fields, absolute: (file: string) => string): ClaudeToolCall[] {
  const many = Array.isArray(args.paths) ? args.paths.map(text).filter(Boolean) : [];
  const files = many.length > 0 ? many : [text(args.path)].filter(Boolean);
  return files.map((file) => ({
    name: "Read",
    input: { file_path: absolute(file) },
    ...(files.length === 1 && many.length === 0 ? { fields: READ_FIELDS } : {})
  }));
}

const isInvocationOf = (tool: string, canonical: string): boolean =>
  hookInvocationTools(canonical, true).includes(tool);

/** The Claude calls a Mokun call stands for; none when Claude has no such tool. */
function claudeToolCalls(tool: string, rawArgs: Fields, workspaceRoot: string): ClaudeToolCall[] {
  const args = canonicalizePathBearingArgs(tool, rawArgs);
  const absolute = (file: string): string => path.resolve(workspaceRoot, file);
  if (isInvocationOf(tool, "shell_exec")) return [shellCall(tool, args)];
  if (isInvocationOf(tool, "workspace_create")) {
    const input = { file_path: absolute(text(args.path)), content: text(args.content) };
    return [{ name: "Write", input, fields: WRITE_FIELDS }];
  }
  if (isInvocationOf(tool, "workspace_replace")) return editToolCalls(tool, args, absolute);
  if (isInvocationOf(tool, "workspace_read")) return readCalls(args, absolute);
  if (isInvocationOf(tool, "workspace_search")) {
    const input = defined({
      pattern: args.query ?? args.pattern,
      path: args.path ? absolute(text(args.path)) : undefined
    });
    return [{ name: "Grep", input, fields: SEARCH_FIELDS }];
  }
  const server = parseMcpServerId(tool);
  if (!server) return [];
  const own = tool.slice(`mcp_${mcpNameSegment(server)}_`.length);
  return [{ name: `mcp__${server}__${own}`, input: rawArgs }];
}

/** Claude's `tool_response`: an object for the tools whose result Claude hands over as one. */
function claudeResponse(call: ClaudeToolCall, output: unknown): unknown {
  if (call.name === "Bash") {
    return { stdout: output, stderr: "", interrupted: false, isImage: false };
  }
  if (call.name === "Write" || call.name === "Edit") {
    return {
      filePath: call.input.file_path,
      ...(call.name === "Write" ? { type: "create" } : {})
    };
  }
  return output;
}

function restorer(call: ClaudeToolCall, original: Fields): (updated: Fields) => Fields | undefined {
  return (updated) => {
    if (call.name.startsWith("mcp__")) return updated;
    const changed = Object.entries(updated).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(call.input[key])
    );
    const next = { ...original };
    for (const [key, value] of changed) {
      const argument = call.fields?.[key];
      if (!argument) return undefined;
      next[argument] = value;
    }
    return next;
  };
}

/**
 * The payloads a Claude hook gets for one event. A tool without a Claude
 * counterpart, and every event without a tool, is passed on as it is.
 */
export function claudeHookCalls(input: Fields, workspaceRoot: string): ClaudeHookCall[] {
  const tool = input.tool_name;
  const args = asRecord(input.tool_input);
  if (typeof tool !== "string" || !args) return [{ input }];
  let calls: ClaudeToolCall[];
  try {
    calls = claudeToolCalls(tool, args, workspaceRoot);
  } catch (error) {
    // An unreadable patch is refused by the tool itself; the hook sees the call as it was made.
    noteSuppressedError("claude-hook-io.project", error, "probe");
    calls = [];
  }
  if (calls.length === 0) return [{ input }];
  const { tool_input_raw: _raw, tool_response: output, ...common } = input;
  return calls.map((call) => ({
    input: {
      ...common,
      tool_name: call.name,
      tool_input: call.input,
      ...(output === undefined
        ? {}
        : input.hook_event_name === "PostToolUseFailure"
          ? { error: output }
          : { tool_response: claudeResponse(call, output) })
    },
    restore: restorer(call, args)
  }));
}
