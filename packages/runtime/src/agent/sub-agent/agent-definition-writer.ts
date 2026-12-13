/**
 * Writer for `project` (`<root>/.mokun/agents`) and `user` (`<configDir>/agents`)
 * agent definitions. Imported sources are never written. An update keeps every
 * frontmatter key it does not manage (and the body unless `prompt` is given).
 *
 * Managed field semantics on save: `undefined` leaves the file's value alone,
 * an empty list / empty text / `null` model or thinking removes the key.
 */

import { existsSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";

import { parseFrontmatterDocument } from "../../skills/frontmatter-parser.js";
import { resolvePlainScalar } from "../../skills/yaml-subset.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  isValidAgentName,
  isWritableAgentSource,
  mapDefinitionTools,
  type AgentCatalogEntry,
  readDefinitionText,
  PROJECT_AGENT_DEFINITION_REL_DIRS,
  type SubAgentDefinitionPaths,
  type SubAgentDefinitionSource
} from "./agent-definitions.js";
import type { NotifyMode } from "../agent-runs/quiet-run.js";
import {
  parseAgentFields,
  type AgentDelivery,
  type AgentMode,
  type AgentModelRef,
  type AgentNotify,
  type AgentSessionMode,
  type AgentTrigger
} from "./agent-definition-fields.js";

export class AgentDefinitionWriteError extends Error {}

export interface AgentDefinitionInput {
  name: string;
  description: string;
  /** Instructions (the file body); absent keeps the existing body. */
  prompt?: string;
  title?: string;
  model?: AgentModelRef | null;
  /** Thinking level id; `null` removes the key (the app setting applies). */
  thinking?: string | null;
  /** Tool names exactly as the file spells them. */
  tools?: string[];
  triggers?: AgentTrigger[];
  grants?: string[];
  /** Skill ids the runs load; an empty list removes the key. */
  skills?: string[];
  notify?: AgentNotify | null;
  /** `true` pauses the triggers; `false` / `null` removes the key. */
  paused?: boolean | null;
  /** `new` / `null` removes the key (a chat per run). */
  session?: AgentSessionMode | null;
  deliver?: AgentDelivery[];
  /** `agent` / `null` removes the keys (and `script`). */
  mode?: AgentMode | null;
  script?: string | null;
  /** Ablauf name an `agent` run starts with; `null` removes the key (`script` mode never has one). */
  workflow?: string | null;
}

export type AgentWritePaths = Pick<SubAgentDefinitionPaths, "workspaceRoot" | "configDir">;

function agentsDir(paths: AgentWritePaths, source: SubAgentDefinitionSource): string {
  if (!isWritableAgentSource(source)) {
    throw new AgentDefinitionWriteError(`agents from "${source}" are read-only`);
  }
  if (source === "user") {
    if (!paths.configDir) throw new AgentDefinitionWriteError("no user agent folder configured");
    return path.join(paths.configDir, "agents");
  }
  return path.join(paths.workspaceRoot, PROJECT_AGENT_DEFINITION_REL_DIRS.mokun);
}

function assertName(name: string): void {
  if (!isValidAgentName(name)) {
    throw new AgentDefinitionWriteError(`invalid or reserved agent name: ${JSON.stringify(name)}`);
  }
}

function readParsed(file: string) {
  // Never opens a device or pipe a cloned folder could hold in place of a definition.
  const text = readDefinitionText(file, (message) =>
    noteSuppressedError("agent-definition-writer.read", new Error(message), "probe")
  );
  return text === undefined ? undefined : parseFrontmatterDocument(text);
}

/** The file that defines `name` (frontmatter name wins over the file name). */
function findFile(dir: string, name: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const key = name.toLowerCase();
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    const named = readParsed(path.join(dir, file))?.data.name;
    if (typeof named === "string" && named.trim().toLowerCase() === key) {
      return path.join(dir, file);
    }
  }
  return undefined;
}

function plainOk(value: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(value) && resolvePlainScalar(value) === value;
}

function emitScalar(value: unknown): string {
  if (typeof value === "string") return plainOk(value) ? value : JSON.stringify(value);
  return value === undefined ? "null" : JSON.stringify(value);
}

function emitValue(value: unknown): string {
  if (Array.isArray(value) && value.every((v) => typeof v !== "object" || v === null)) {
    return `[${value.map(emitScalar).join(", ")}]`;
  }
  return typeof value === "object" && value !== null ? JSON.stringify(value) : emitScalar(value);
}

function emitEntry(key: string, value: unknown): string {
  const k = plainOk(key) ? key : JSON.stringify(key);
  if (Array.isArray(value) && value.some((v) => typeof v === "object" && v !== null)) {
    return `${k}:\n${value.map((item) => `  - ${emitValue(item)}`).join("\n")}`;
  }
  return `${k}: ${emitValue(value)}`;
}

export function serializeAgentDefinition(data: Map<string, unknown>, body: string): string {
  const yaml = [...data].map(([key, value]) => emitEntry(key, value)).join("\n");
  return `---\n${yaml}\n---\n${body.endsWith("\n") ? body : `${body}\n`}`;
}

/** Managed value → how the key lands in the map (`false` = remove). */
function managedValue(value: unknown): unknown {
  if (value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return value;
}

function applyManaged(data: Map<string, unknown>, input: AgentDefinitionInput): void {
  const set = (key: string, value: unknown) => {
    if (value === undefined) return;
    const next = managedValue(value);
    if (next === false) data.delete(key);
    else data.set(key, next);
  };
  data.set("name", input.name);
  set("title", input.title);
  data.set("description", input.description);
  set("model", input.model);
  set("thinking", input.thinking);
  set("tools", input.tools);
  set("triggers", input.triggers);
  set("grants", input.grants);
  set("skills", input.skills);
  // Only `mode` is written; the legacy `done` mirror is derived on read.
  set(
    "notify",
    input.notify && (input.notify.mode ? { mode: input.notify.mode } : modeOfDone(input.notify))
  );
  set("paused", input.paused === false ? null : input.paused);
  set("session", input.session === "new" ? null : input.session);
  set("deliver", input.deliver);
  set("mode", input.mode === "agent" ? null : input.mode);
  set("script", input.mode === "agent" || input.mode === null ? null : input.script);
  set("workflow", input.mode === "script" ? null : input.workflow);
}

function modeOfDone(notify: AgentNotify): { mode: NotifyMode } | null {
  if (notify.done === undefined) return null;
  return { mode: notify.done ? "always" : "never" };
}

function validateInput(input: AgentDefinitionInput): void {
  assertName(input.name);
  if (!input.description.trim()) throw new AgentDefinitionWriteError("description is required");
  const problems: string[] = [];
  const fields = parseAgentFields(
    {
      model: input.model,
      thinking: input.thinking,
      triggers: input.triggers,
      grants: input.grants,
      skills: input.skills,
      notify: input.notify,
      paused: input.paused,
      session: input.session,
      deliver: input.deliver,
      mode: input.mode,
      script: input.script,
      workflow: input.workflow
    },
    (message) => problems.push(message)
  );
  const dropped =
    problems.length > 0 ||
    (input.thinking && fields.thinking === undefined) ||
    fields.triggers.length !== (input.triggers?.length ?? 0) ||
    fields.grants.length !== new Set(input.grants).size ||
    (fields.skills?.length ?? 0) !== new Set(input.skills).size ||
    (fields.deliver?.length ?? 0) !== new Set(input.deliver).size ||
    (input.mode === "script" && fields.mode !== "script");
  if (dropped) {
    throw new AgentDefinitionWriteError(`invalid agent fields: ${problems.join("; ") || "grants"}`);
  }
}

/**
 * The catalog entry a definition input describes, checked as a save checks it
 * and written nowhere: what a dry run of an unsaved draft runs.
 */
export function inlineAgentEntry(
  source: SubAgentDefinitionSource,
  input: AgentDefinitionInput
): AgentCatalogEntry {
  if (!isWritableAgentSource(source)) {
    throw new AgentDefinitionWriteError(`agents from "${source}" are read-only`);
  }
  validateInput(input);
  const prompt = input.prompt?.trim() ?? "";
  if (!prompt) throw new AgentDefinitionWriteError("instructions are required");
  const fields = parseAgentFields({ ...input }, () => {});
  const tools = mapDefinitionTools(input.tools);
  return {
    name: input.name,
    description: input.description.trim(),
    prompt,
    ...(tools ? { tools } : {}),
    ...fields,
    agentType: "general",
    source,
    path: "",
    readOnly: false
  };
}

/** The file that defines `name` in the folder of `source`, if any. */
export function findAgentDefinitionFile(
  paths: AgentWritePaths,
  source: SubAgentDefinitionSource,
  name: string
): string | undefined {
  assertName(name);
  return findFile(agentsDir(paths, source), name);
}

/** Create or update the definition; returns the file written. */
export function saveAgentDefinition(
  paths: AgentWritePaths,
  source: SubAgentDefinitionSource,
  input: AgentDefinitionInput
): { path: string } {
  const dir = agentsDir(paths, source);
  validateInput(input);
  const existing = findFile(dir, input.name);
  const parsed = existing ? readParsed(existing) : undefined;
  const target = existing ?? path.join(dir, `${input.name}.md`);
  if (!existing && existsSync(target)) {
    throw new AgentDefinitionWriteError(`${target} already holds a different definition`);
  }
  const data = new Map<string, unknown>(Object.entries(parsed?.data ?? {}));
  applyManaged(data, { ...input, description: input.description.trim() });
  const body = input.prompt ?? parsed?.body ?? "";
  if (!body.trim()) throw new AgentDefinitionWriteError("instructions are required");
  writeFileAtomic(target, serializeAgentDefinition(data, body.trim()));
  return { path: target };
}

/** Delete the definition's file; false when none exists. */
export function deleteAgentDefinition(
  paths: AgentWritePaths,
  source: SubAgentDefinitionSource,
  name: string
): boolean {
  const dir = agentsDir(paths, source);
  assertName(name);
  const file = findFile(dir, name);
  if (!file) return false;
  unlinkSync(file);
  return true;
}

export type AgentMoveEnd = { paths: AgentWritePaths; source: SubAgentDefinitionSource };

/**
 * Move a definition file to another folder, byte for byte (keys the writer
 * does not manage travel with it). The copy lands before the original goes, so
 * a failure never leaves the agent in neither place.
 */
export function moveAgentDefinition(
  from: AgentMoveEnd,
  to: AgentMoveEnd,
  name: string
): { status: "moved"; path: string } | { status: "missing" | "exists" } {
  assertName(name);
  const source = findFile(agentsDir(from.paths, from.source), name);
  if (!source) return { status: "missing" };
  const targetDir = agentsDir(to.paths, to.source);
  const target = path.join(targetDir, `${name}.md`);
  if (findFile(targetDir, name) || existsSync(target)) return { status: "exists" };
  const text = readDefinitionText(source, () => {});
  if (text === undefined) return { status: "missing" };
  writeFileAtomic(target, text);
  unlinkSync(source);
  return { status: "moved", path: target };
}
