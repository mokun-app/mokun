/**
 * Markdown slash commands (Claude Code custom commands):
 * a file's body is the message the command sends, `$ARGUMENTS` / `$1…$9`
 * replaced by what the user typed after `/name`.
 *
 *   <ws>/.mokun/commands/*.md     project (wins on a name clash)
 *   <configDir>/commands/*.md     user
 *   <ws>/.claude/commands/*.md    Claude project commands, read-only import
 *   ~/.claude/commands/*.md       Claude user commands, read-only import
 *   <plugin>/commands/*.md        commands of enabled Claude plugins
 *
 * A command in a subfolder is called by its file name alone.
 *
 * Builtins and skills keep their names: a command file never shadows them
 * (`send-composer.ts` resolves those first). A plugin's command also answers to
 * `/plugin:name`, and only to that when its bare name is taken. Claude's
 * `!command` lines become a list the agent runs first with its shell tool, under
 * normal approval (`skill-dynamic-context.ts`); `@file` stays a path it reads.
 */

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { discoverClaudePluginComponents } from "../skills/claude-plugin-components.js";
import {
  HARNESS_FILE_MAX_BYTES,
  readPlainWorkspaceFile,
  warnHarnessRefusal
} from "../utils/harness-fs.js";
import { rewriteSkillDynamicContext } from "../skills/skill-dynamic-context.js";
import { rewriteForeignMcpToolNames } from "../skills/skill-tool-vocabulary.js";
import { parseFrontmatter } from "../skills/frontmatter-parser.js";
import { PROJECT_COMMAND_REL_DIRS } from "../contracts/command-file-dirs.js";
import type { ComposerCommandHint } from "./commands.js";
import { listMarkdownTree } from "../utils/markdown-tree.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { truncate } from "../utils/text-utils.js";

export interface CommandFile {
  id: string;
  description: string;
  argumentHint?: string;
  body: string;
  path: string;
  /** The plugin it came with. */
  plugin?: string;
}

export interface CommandFilePaths {
  workspaceRoot: string;
  configDir?: string;
  homeDir?: string;
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const MAX_BODY_CHARS = 32_000; // @provenance cap

/** `confinedTo` is the workspace for the dirs a cloned repository controls. */
interface CommandDir {
  dir: string;
  confinedTo?: string;
  plugin?: { name: string; root: string };
}

function commandDirs(paths: CommandFilePaths): CommandDir[] {
  const home = paths.homeDir ?? os.homedir();
  const workspace = (relDir: string): CommandDir => ({
    dir: path.join(paths.workspaceRoot, relDir),
    confinedTo: paths.workspaceRoot
  });
  return [
    workspace(PROJECT_COMMAND_REL_DIRS.mokun),
    ...(paths.configDir ? [{ dir: path.join(paths.configDir, "commands") }] : []),
    workspace(PROJECT_COMMAND_REL_DIRS.claude),
    { dir: path.join(home, ".claude", "commands") },
    ...discoverClaudePluginComponents(home, paths.workspaceRoot).flatMap((plugin) =>
      plugin.commandsDir
        ? [
            {
              dir: plugin.commandsDir,
              plugin: { name: plugin.install.pluginName, root: plugin.install.installPath }
            }
          ]
        : []
    )
  ];
}

/** A command body in Mokun's terms: its tools, its plugin folder, its `!command` lines. */
function commandBody(text: string, pluginRoot: string | undefined): string {
  const named = rewriteForeignMcpToolNames(text);
  const placed = pluginRoot
    ? named.replace(/\$\{CLAUDE_PLUGIN_ROOT\}|\$CLAUDE_PLUGIN_ROOT\b/g, () => pluginRoot)
    : named;
  return rewriteSkillDynamicContext(placed, "command");
}

function readCommand(
  filePath: string,
  { confinedTo, plugin }: CommandDir,
  installRoots: () => string[]
): CommandFile | undefined {
  const id = path.basename(filePath, ".md");
  if (!ID_RE.test(id)) return undefined;
  let raw: string;
  try {
    if (confinedTo) {
      const read = readPlainWorkspaceFile(
        confinedTo,
        path.relative(confinedTo, filePath),
        HARNESS_FILE_MAX_BYTES,
        installRoots
      );
      if (!read.ok) {
        if (read.reason === "refused") warnHarnessRefusal("commands", filePath, "command");
        return undefined;
      }
      raw = read.text;
    } else {
      raw = readFileSync(filePath, "utf8");
    }
  } catch (error) {
    console.warn(`[commands] cannot read ${filePath}: ${unknownErrorMessage(error)}`);
    return undefined;
  }
  const { meta, body } = parseFrontmatter(raw);
  const text = truncate(body.trim(), MAX_BODY_CHARS, "");
  if (!text) return undefined;
  const description =
    (typeof meta.description === "string" && meta.description.trim()) ||
    truncate(text.split("\n")[0]!.replace(/^#+\s*/, ""), 120, "");
  // `argument-hint: [number]` parses as a YAML sequence; show it as written.
  const rawHint = meta["argument-hint"];
  const hint = Array.isArray(rawHint) ? rawHint.map((part) => `[${part}]`).join(" ") : rawHint;
  return {
    id,
    description,
    ...(typeof hint === "string" && hint.trim() ? { argumentHint: hint.trim() } : {}),
    body: commandBody(text, plugin?.root),
    path: filePath,
    ...(plugin ? { plugin: plugin.name } : {})
  };
}

/** Every command file, first directory wins on an id clash (case-insensitive). */
export function loadCommandFiles(paths: CommandFilePaths): CommandFile[] {
  const byId = new Map<string, CommandFile>();
  const dirs = commandDirs(paths);
  // The user's own command dirs: a project command may be a link into them.
  const installRoots = () => dirs.filter((entry) => !entry.confinedTo).map((entry) => entry.dir);
  for (const entry of dirs) {
    const { dir } = entry;
    if (!existsSync(dir)) continue;
    let files: string[];
    try {
      files = listMarkdownTree(dir);
    } catch (error) {
      console.warn(`[commands] cannot list ${dir}: ${unknownErrorMessage(error)}`);
      continue;
    }
    for (const file of files) {
      const command = readCommand(path.join(dir, file), entry, installRoots);
      if (!command) continue;
      const taken = byId.has(command.id.toLowerCase());
      const id = taken && command.plugin ? `${command.plugin}:${command.id}` : command.id;
      if (!byId.has(id.toLowerCase())) byId.set(id.toLowerCase(), { ...command, id });
    }
  }
  return [...byId.values()];
}

export function commandFileHint(command: CommandFile): ComposerCommandHint {
  return {
    id: command.id,
    label: command.id,
    category: "Commands",
    detail: command.description,
    source: "command-file",
    ...(command.argumentHint ? { argumentHint: command.argumentHint } : {})
  };
}

/** `body` with `$ARGUMENTS` and `$1…$9` filled. */
function filledBody(body: string, args: string): string {
  const words = args.split(/\s+/).filter(Boolean);
  // One pass with a replacer: the user's text is never read as `$&` / `$1` patterns, nor refilled.
  return body.replace(/\$ARGUMENTS|\$([1-9])/g, (_, index: string | undefined) =>
    index ? (words[Number(index) - 1] ?? "") : args
  );
}

/** The filled body; arguments without a placeholder are appended. */
export function renderCommandFile(command: CommandFile, argumentText: string): string {
  const args = argumentText.trim();
  const usesPlaceholder = /\$ARGUMENTS|\$[1-9]/.test(command.body);
  const filled = filledBody(command.body, args);
  return usesPlaceholder || !args ? filled : `${filled}\n\nARGUMENTS: ${args}`;
}

/**
 * The parts of a command whose file is outside content: the filled body, the
 * body as its author wrote it, and the typed arguments on their own, so a
 * caller can declare only the author's text and the user's words stay the user's.
 */
export function splitCommandFile(
  command: CommandFile,
  argumentText: string
): { text: string; template: string; args: string } {
  const args = argumentText.trim();
  return { text: filledBody(command.body, args), template: command.body, args };
}

export function findCommandFile(
  commands: readonly CommandFile[],
  id: string | undefined
): CommandFile | undefined {
  if (!id) return undefined;
  const key = id.replace(/^\//, "").toLowerCase();
  const exact = commands.find((command) => command.id.toLowerCase() === key);
  if (exact) return exact;
  const byPlugin = commands.find(
    (command) => command.plugin && `${command.plugin}:${command.id}`.toLowerCase() === key
  );
  // Under the name the user typed: what follows it in the message is the arguments.
  return byPlugin && { ...byPlugin, id: key };
}
