/**
 * What a tool call exposes to permission rules: its command, the paths it reads
 * or writes (declared, nested, implied), the pages it opens and the program
 * command lines it runs, read once from the call's arguments.
 */

import {
  isChromeEngineCall,
  resolveBrowserPermissionSubject
} from "../tools/browser-pane/browser-pane-permission.js";
import { gitCallCommandLines } from "../tools/git-call-command-lines.js";
import { resolveShellTaskHandlerName } from "../tools/shell/shell-task-actions.js";
import { declaredUrlTargets } from "../tools/tool-arg-targets.js";
import { extractWriteSubjectPaths, resolveToolCallEffects } from "../tools/tool-effects.js";
import {
  permissionPathArgumentKeys,
  undeclaredPathArguments
} from "../tools/tool-effects-path-arguments.js";
import {
  FILE_LISTING_READ_TOOLS,
  WORKSPACE_SWEEP_READ_TOOLS
} from "../tools/tool-effects-read-targets.js";
import { delegatedToolName } from "../tools/tool-selectors.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { PermissionCallFacts } from "./permission-rules.js";

const SHELL_STDIN_TOOLS: ReadonlySet<string> = new Set(["shell_stdin"]);

/**
 * Adds the paths a call argument names: a string, a list, an object entry
 * (`{ path }`) or a list / object written out as text.
 */
function addPathValue(paths: Set<string>, value: unknown, depth = 0): void {
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return;
    // A list or object written out as text holds the paths inside it.
    if (depth < 3 && /^[[{]/.test(text)) {
      try {
        addPathValue(paths, JSON.parse(text), depth + 1);
        return;
      } catch (error) {
        noteSuppressedError("permission-facts.addPath", error, "probe");
      }
    }
    paths.add(text);
  } else if (depth < 3 && Array.isArray(value)) {
    value.forEach((item) => addPathValue(paths, item, depth + 1));
  } else if (depth < 3 && value !== null && typeof value === "object") {
    const entry = value as Record<string, unknown>;
    for (const key of ["path", "file", "paths", "files"])
      addPathValue(paths, entry[key], depth + 1);
  }
}

/**
 * Command / paths / url a rule can match, from the call's arguments. A
 * `browser` call's url is the page it lands on — for an action on the open
 * page that comes from the pane (`context.browserPageUrl`), not from the model.
 */
export function extractPermissionFacts(
  toolName: string,
  args: Record<string, unknown>,
  extraPaths: readonly string[] = [],
  context: { browserPageUrl?: string; workspaceRoot?: string } = {}
): PermissionCallFacts {
  if (toolName === "browser") {
    const subject = resolveBrowserPermissionSubject(
      args,
      context.browserPageUrl,
      context.workspaceRoot
    );
    const uploads = new Set<string>();
    addPathValue(uploads, args.files);
    return {
      toolName,
      ...(uploads.size > 0 ? { paths: [...uploads] } : {}),
      ...(subject.url !== undefined ? { url: subject.url } : {}),
      ...(subject.urls.length > 1 ? { urls: subject.urls } : {}),
      ...(subject.textEntry ? { textEntry: true } : {}),
      ...(subject.privateNavigation ? { privateNavigation: true } : {}),
      ...(isChromeEngineCall(args) ? { engine: "chrome" as const } : {})
    };
  }
  const paths = new Set<string>(extraPaths);
  const addPath = (value: unknown): void => addPathValue(paths, value);
  for (const key of permissionPathArgumentKeys(toolName, args)) {
    const value = args[key];
    addPath(value);
  }
  const undeclared = undeclaredPathArguments(toolName, args);
  undeclared.forEach((entry) => entry.paths.forEach((p) => addPath(p)));
  // Every file the call writes (nested `files[].path`, `edits[].path`, patch bodies):
  // one extractor, so a rule on the second file matches like one on the first.
  const written = extractWriteSubjectPaths(toolName, args);
  written.forEach((p) => addPath(p));
  const effects = resolveToolCallEffects(toolName, args);
  const listsResults =
    FILE_LISTING_READ_TOOLS.has(delegatedToolName(toolName, args)) ||
    WORKSPACE_SWEEP_READ_TOOLS.has(toolName);
  // A call with no path of its own reaches the workspace: the root is its subject.
  if (paths.size === 0 && listsResults) paths.add(".");
  if (written.length === 0 && effects?.implicitWorkspaceScope) paths.add(".");
  const programCommands = gitCallCommandLines(toolName, args);
  const removed = toolName === "workspace_move" ? args.from : undefined;
  const command = typeof args.command === "string" ? args.command : undefined;
  const targets = declaredUrlTargets(toolName, args);
  const url = targets[0] ?? (typeof args.url === "string" ? args.url : undefined);
  const handler = toolName === "shell_task" ? resolveShellTaskHandlerName(args.action) : toolName;
  const stdin =
    handler !== undefined && SHELL_STDIN_TOOLS.has(handler) && typeof args.input === "string"
      ? args.input
      : undefined;
  const loadedServer =
    toolName === "enable_mcp_server" && typeof args.server === "string" && args.server.trim()
      ? args.server.trim()
      : undefined;
  return {
    toolName,
    ...(loadedServer !== undefined ? { mcpServerId: loadedServer } : {}),
    ...(command !== undefined ? { command } : {}),
    ...(stdin !== undefined ? { stdin } : {}),
    ...(paths.size > 0 ? { paths: [...paths] } : {}),
    ...(effects?.writesFiles ? { writesFiles: true as const } : {}),
    ...(listsResults ? { listsResults: true as const } : {}),
    ...(programCommands.length > 0 ? { programCommands } : {}),
    ...(undeclared.length > 0 ? { undeclaredPathKeys: undeclared.map((entry) => entry.key) } : {}),
    ...(typeof removed === "string" && removed.trim() ? { removedPaths: [removed.trim()] } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(targets.length > 0 ? { urls: targets } : {})
  };
}
