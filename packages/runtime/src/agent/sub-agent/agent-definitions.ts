/**
 * Named sub-agent definitions: Markdown files with
 * frontmatter `name`, `description`, optional `tools`, `title`, `model`,
 * `triggers`, `grants`, `notify` (`agent-definition-fields.ts`), and the agent's
 * instructions as the body.
 *
 *   <ws>/.mokun/agents/*.md      project (wins on a name clash)
 *   <configDir>/agents/*.md      user
 *   <ws>/.claude/agents/*.md     Claude project agents, read-only import
 *   ~/.claude/agents/*.md        Claude user agents, read-only import
 *   <plugin>/agents/*.md         agents of enabled Claude plugins
 *
 * A definition's `tools` list (Claude or Mokun names) REPLACES the goal
 * rerank for that agent; a list of read-only tools makes it an explore agent.
 * Definitions are read once per conversation (the spawn tool's schema names
 * them, and the tool block is byte-stable per session — KV).
 * `disallowedTools` is taken from whichever set applies.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { discoverClaudePluginComponents } from "../../skills/claude-plugin-components.js";
import { parseFrontmatterDocument, splitAllowedTools } from "../../skills/frontmatter-parser.js";
import {
  claudeToolFamily,
  codeFrontdoorForLegacyTool
} from "../../skills/skill-tool-vocabulary-map.js";
import { bridgedMcpToolName } from "../../tools/mcp-tool-names.js";
import { toolCallDeclaredReadOnly } from "../../tools/tool-effects-read-only.js";
import type { SubAgentType } from "./types.js";
import {
  AGENT_GRANT_MAX_CHARS,
  AGENT_MAX_GRANTS,
  AGENT_MAX_SKILLS,
  AGENT_PROMPT_MAX_CHARS,
  AGENT_SCRIPT_MAX_CHARS,
  AGENT_SKILL_MAX_CHARS,
  AGENT_TITLE_MAX_CHARS,
  describeDroppedEntry,
  parseAgentFields,
  type AgentFields
} from "./agent-definition-fields.js";
import { listMarkdownTree } from "../../utils/markdown-tree.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { PROJECT_AGENT_DEFINITION_REL_DIRS } from "../../contracts/agent-definition-dirs.js";

export type SubAgentDefinitionSource =
  "project" | "user" | "claude-project" | "claude-user" | "claude-plugin";

export interface SubAgentDefinition extends Partial<AgentFields> {
  name: string;
  description: string;
  /** Instructions the agent works by (the file body). */
  prompt: string;
  /** Mokun tool names it may use; undefined = the normal goal-ranked set. */
  tools?: string[];
  /** Tools it must not use, as the file names them (`disallowedTools`); they win over `tools`. */
  disallowedTools?: string[];
  agentType: SubAgentType;
  source: SubAgentDefinitionSource;
  path: string;
}

export interface SubAgentDefinitionPaths {
  workspaceRoot: string;
  configDir?: string;
  homeDir?: string;
  /**
   * Whether a skill id names an installed skill for a definition of `source`
   * (an app-wide agent and a project's own look in different catalogs);
   * absent = not checked.
   */
  skillResolves?: (id: string, source: SubAgentDefinitionSource) => boolean;
}

/**
 * Characters of an agent name (a file name stem).
 * @provenance cap
 */
export const AGENT_NAME_MAX_CHARS = 64;
/** The characters of a name, whatever its length. */
export const AGENT_NAME_CHARS_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_DEFINITIONS = 32; // @provenance cap
/**
 * Characters of frontmatter besides the capped fields: the description (a save carries up to
 * 20,000) and the triggers.
 * @provenance cap
 */
const FRONTMATTER_SLACK_CHARS = 24_000;
/**
 * Bytes of one definition file the loader reads: every capped field at its cap, 4 bytes a character.
 * @provenance derived
 */
const MAX_DEFINITION_BYTES =
  4 *
  (AGENT_PROMPT_MAX_CHARS +
    AGENT_MAX_GRANTS * AGENT_GRANT_MAX_CHARS +
    AGENT_MAX_SKILLS * AGENT_SKILL_MAX_CHARS +
    AGENT_SCRIPT_MAX_CHARS +
    AGENT_TITLE_MAX_CHARS +
    FRONTMATTER_SLACK_CHARS);
/** The two built-in kinds stay reserved — a file cannot redefine them. */
const RESERVED_NAMES = new Set(["explore", "general"]);

export function isValidAgentName(name: string): boolean {
  return (
    name.length <= AGENT_NAME_MAX_CHARS &&
    AGENT_NAME_CHARS_RE.test(name) &&
    !RESERVED_NAMES.has(name.toLowerCase())
  );
}

export { PROJECT_AGENT_DEFINITION_REL_DIRS };

function definitionDirs(paths: SubAgentDefinitionPaths): Array<{
  dir: string;
  source: SubAgentDefinitionSource;
}> {
  const home = paths.homeDir ?? os.homedir();
  return [
    {
      dir: path.join(paths.workspaceRoot, PROJECT_AGENT_DEFINITION_REL_DIRS.mokun),
      source: "project"
    },
    ...(paths.configDir
      ? [{ dir: path.join(paths.configDir, "agents"), source: "user" as const }]
      : []),
    {
      dir: path.join(paths.workspaceRoot, PROJECT_AGENT_DEFINITION_REL_DIRS.claude),
      source: "claude-project"
    },
    { dir: path.join(home, ".claude", "agents"), source: "claude-user" },
    // Agents of enabled Claude plugins (`claude-plugin-components.ts`).
    ...discoverClaudePluginComponents(home, paths.workspaceRoot).flatMap((plugin) =>
      plugin.agentsDir ? [{ dir: plugin.agentsDir, source: "claude-plugin" as const }] : []
    )
  ];
}

/** `Bash, Read` / `[Bash, Read]` / `mcp__srv__tool` → Mokun tool names. */
export function mapDefinitionTools(raw: string | string[] | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const names = (Array.isArray(raw) ? raw : raw.split(","))
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0 || names.includes("*")) return undefined;
  const out = new Set<string>();
  for (const name of names) {
    const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
    if (mcp) {
      out.add(bridgedMcpToolName(mcp[1]!, mcp[2]!));
      continue;
    }
    for (const tool of claudeToolFamily(name) ?? [name]) {
      out.add(codeFrontdoorForLegacyTool(tool) ?? tool);
    }
  }
  return [...out];
}

/** Scalar frontmatter value as text (YAML types plain `123` / `true`). */
function scalarText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  return typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

function toolsField(
  value: unknown,
  report: (message: string) => void
): string | string[] | undefined {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return undefined;
  const kept: string[] = [];
  for (const entry of value) {
    const tool = scalarText(entry);
    if (tool) kept.push(tool);
    else report(`tool dropped: ${describeDroppedEntry(entry)}`);
  }
  return kept;
}

function disallowedField(value: unknown, report: (message: string) => void): string[] {
  const raw = toolsField(value, report);
  return (Array.isArray(raw) ? raw : raw ? [raw] : []).flatMap(splitAllowedTools);
}

export interface AgentDefinitionDiagnostic {
  path: string;
  source: SubAgentDefinitionSource;
  message: string;
  /** The agent the message is about, when the file got far enough to name one. */
  agent?: string;
}

/** The file's text, or undefined with a diagnostic: only a regular file of sane size is read, never a device or pipe. */
export function readDefinitionText(
  filePath: string,
  report: (message: string) => void
): string | undefined {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      report("file ignored: not a regular file");
      return undefined;
    }
    if (stat.size > MAX_DEFINITION_BYTES) {
      report(
        `file ignored: ${stat.size} bytes is more than the ${MAX_DEFINITION_BYTES} an agent definition can hold`
      );
      return undefined;
    }
    return readFileSync(filePath, "utf8");
  } catch (error) {
    report(`cannot read agent definition: ${unknownErrorMessage(error)}`);
    return undefined;
  }
}

function parseDefinition(
  filePath: string,
  source: SubAgentDefinitionSource,
  diagnostics: AgentDefinitionDiagnostic[],
  skillResolves?: SubAgentDefinitionPaths["skillResolves"]
): SubAgentDefinition | undefined {
  // Filled once the file names a valid agent: later messages say which agent they are about.
  const named: { agent?: string } = {};
  const report = (message: string) =>
    diagnostics.push({ path: filePath, source, message, ...named });
  const raw = readDefinitionText(filePath, report);
  if (raw === undefined) return undefined;
  const { data: meta, body } = parseFrontmatterDocument(raw);
  const name = scalarText(meta.name);
  const description = scalarText(meta.description);
  const written = body.trim();
  const prompt = written.slice(0, AGENT_PROMPT_MAX_CHARS);
  if (!isValidAgentName(name)) {
    report(`file ignored: invalid or reserved name (${JSON.stringify(name)})`);
    return undefined;
  }
  named.agent = name;
  if (!description || !prompt) {
    report("file ignored: description and instructions are required");
    return undefined;
  }
  if (written.length > AGENT_PROMPT_MAX_CHARS) {
    report(
      `instructions are ${written.length} characters; only the first ${AGENT_PROMPT_MAX_CHARS} are kept`
    );
  }
  const tools = mapDefinitionTools(toolsField(meta.tools, report));
  const disallowed = disallowedField(meta.disallowedTools ?? meta["disallowed-tools"], report);
  // Read-only = every tool is DECLARED read-only (`tool-effects-read-only.ts`):
  // a builtin with no effect row is not harmless by default, and MCP tools
  // can do anything, so either makes the agent a general one.
  const readOnly =
    tools !== undefined &&
    tools.length > 0 &&
    tools.every((tool) => !tool.startsWith("mcp_") && toolCallDeclaredReadOnly(tool, {}));
  const fields = parseAgentFields(meta, report);
  for (const id of skillResolves ? (fields.skills ?? []) : []) {
    if (!skillResolves!(id, source)) report(`skill "${id}" is not installed; it will not load`);
  }
  return {
    name,
    description,
    prompt,
    ...(tools ? { tools } : {}),
    ...(disallowed.length > 0 ? { disallowedTools: disallowed } : {}),
    ...fields,
    agentType: readOnly ? "explore" : "general",
    source,
    path: filePath
  };
}

/** One definition file read on its own, without the catalog's name clash rules; undefined when it holds no valid agent. */
export function readAgentDefinition(
  filePath: string,
  source: SubAgentDefinitionSource
): AgentCatalogEntry | undefined {
  const definition = parseDefinition(filePath, source, []);
  return definition ? { ...definition, readOnly: !isWritableAgentSource(source) } : undefined;
}

export interface AgentCatalogEntry extends SubAgentDefinition {
  /** Imported sources (Claude, plugins) are listed but never written. */
  readOnly: boolean;
}

export interface AgentCatalog {
  agents: AgentCatalogEntry[];
  diagnostics: AgentDefinitionDiagnostic[];
}

export function isWritableAgentSource(source: SubAgentDefinitionSource): boolean {
  return source === "project" || source === "user";
}

/** Every valid definition with its parse diagnostics; first source wins a name clash. */
export function loadAgentCatalog(paths: SubAgentDefinitionPaths): AgentCatalog {
  const byName = new Map<string, SubAgentDefinition>();
  const diagnostics: AgentDefinitionDiagnostic[] = [];
  for (const { dir, source } of definitionDirs(paths)) {
    if (!existsSync(dir)) continue;
    let files: string[];
    try {
      files = listMarkdownTree(dir);
    } catch (error) {
      diagnostics.push({
        path: dir,
        source,
        message: `cannot list agent folder: ${unknownErrorMessage(error)}`
      });
      continue;
    }
    for (const file of files) {
      const filePath = path.join(dir, file);
      if (byName.size >= MAX_DEFINITIONS) {
        diagnostics.push({
          path: filePath,
          source,
          agent: path.basename(file, ".md"),
          message: `file ignored: at most ${MAX_DEFINITIONS} agents are loaded`
        });
        continue;
      }
      const definition = parseDefinition(filePath, source, diagnostics, paths.skillResolves);
      if (!definition) continue;
      const key = definition.name.toLowerCase();
      const winner = byName.get(key);
      if (winner) {
        diagnostics.push({
          path: filePath,
          source,
          agent: definition.name,
          message: `shadowed by ${winner.path} (same name)`
        });
        continue;
      }
      byName.set(key, definition);
    }
  }
  const agents = [...byName.values()].map((definition) => ({
    ...definition,
    readOnly: !isWritableAgentSource(definition.source)
  }));
  return { agents, diagnostics };
}

/** Every valid definition, first source wins on a name clash (case-insensitive). */
export function loadSubAgentDefinitions(paths: SubAgentDefinitionPaths): SubAgentDefinition[] {
  return loadAgentCatalog(paths).agents.map(({ readOnly: _readOnly, ...definition }) => definition);
}

export function findSubAgentDefinition(
  definitions: readonly SubAgentDefinition[],
  name: string | undefined
): SubAgentDefinition | undefined {
  if (!name) return undefined;
  const key = name.trim().toLowerCase();
  return definitions.find((definition) => definition.name.toLowerCase() === key);
}
