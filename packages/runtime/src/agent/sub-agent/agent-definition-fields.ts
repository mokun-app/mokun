/**
 * The trigger-era frontmatter of an agent definition (`title`, `model`, `thinking`,
 * `triggers`, `grants`, `skills`, `notify`, `paused`, `session`, `deliver`). Each field is validated entry by entry: a bad
 * entry is dropped with a message, never the whole file.
 */

import { BROWSER_WORKFLOW_NAME_MAX_CHARS } from "../../tools/browser-pane/browser-pane-workflows.js";
import { isRecord } from "../../utils/unknown-record.js";
import { parsePullRequestTrigger, type PullRequestTrigger } from "./pull-request-trigger.js";
import { isNotifyMode, type NotifyMode } from "./quiet-run.js";
import { parseScheduleTrigger, type ScheduleTrigger } from "./schedule.js";
import { truncate } from "../../utils/text-utils.js";

export type { PullRequestTrigger } from "./pull-request-trigger.js";
export type { ScheduleTrigger } from "./schedule.js";

export interface FolderTrigger {
  kind: "folder";
  path: string;
  pattern?: string;
  recursive?: boolean;
}

export type AgentTrigger = ScheduleTrigger | FolderTrigger | PullRequestTrigger;

export interface AgentModelRef {
  provider: string;
  id: string;
}

export interface AgentNotify {
  mode?: NotifyMode;
  /** Legacy mirror of `mode` for readers of `notify.done`: `always` = true, `never` = false. */
  done?: boolean;
}

export const AGENT_SESSION_MODES = ["new", "same"] as const;
export type AgentSessionMode = (typeof AGENT_SESSION_MODES)[number];

export const AGENT_MODES = ["agent", "script"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

export const AGENT_DELIVERIES = ["file"] as const;
export type AgentDelivery = (typeof AGENT_DELIVERIES)[number];

export interface AgentFields {
  title?: string;
  model?: AgentModelRef;
  /** Thinking level id for the run chat (the ids of the chat picker); absent = the app setting. */
  thinking?: string;
  triggers: AgentTrigger[];
  grants: string[];
  /** Skill ids every run loads as if the user had picked them in chat; absent = none. */
  skills?: string[];
  notify?: AgentNotify;
  /** No schedule or folder start while true; `@`, Run now and test still work. */
  paused?: boolean;
  /** `same` appends every run to one persistent run chat; absent = `new` (a chat per run). */
  session?: AgentSessionMode;
  /** Where the final answer goes besides the run chat. */
  deliver?: AgentDelivery[];
  /** `script`: the run executes `script` in the sandbox, with no model call; absent = `agent`. */
  mode?: AgentMode;
  /** The command a `script` run executes; needs a matching `Bash(...)` grant. */
  script?: string;
  /** Name of an Ablauf (stored browser workflow) every run of an `agent` starts with; absent = none. */
  workflow?: string;
}

/**
 * Limits of a definition. The parser and the request limits (`ipc/agent-param-limits.ts`)
 * read these, so a value a request may carry is a value the file keeps.
 * @provenance cap
 */
export const AGENT_MAX_TRIGGERS = 8;
/**
 * Characters of the instructions a definition keeps; the loader cuts at this and a save refuses more.
 * @provenance cap
 */
export const AGENT_PROMPT_MAX_CHARS = 16_000;
/** @provenance cap */
export const AGENT_MAX_GRANTS = 64;
/** @provenance cap */
export const AGENT_GRANT_MAX_CHARS = 300;
/** @provenance cap */
export const AGENT_MAX_SKILLS = 32;
/** @provenance cap */
export const AGENT_SKILL_MAX_CHARS = 200;
/** @provenance cap */
export const AGENT_TITLE_MAX_CHARS = 120;
/** @provenance cap */
export const AGENT_SCRIPT_MAX_CHARS = 2000;
/** The id shape and length `setChatThinkingMode` accepts. @provenance contract */
export const AGENT_THINKING_MAX_CHARS = 32;

type Report = (message: string) => void;

/**
 * A list entry the loader drops, named so the author can fix it. YAML reads an unquoted
 * `- Bash(git log --format=%h: %s)` as a map; that is the usual cause and is said.
 */
export function describeDroppedEntry(entry: unknown): string {
  if (isRecord(entry)) {
    const key = Object.keys(entry)[0] ?? "";
    return `YAML read the entry as a map (key ${JSON.stringify(key.slice(0, 40))}): put it in quotes when it contains ": "`;
  }
  return typeof entry === "string" ? JSON.stringify(entry.slice(0, 40)) : String(entry);
}

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function parseSchedule(raw: Record<string, unknown>, report: Report): ScheduleTrigger | undefined {
  const parsed = parseScheduleTrigger(raw);
  if (parsed.ok) return parsed.trigger;
  report(`${parsed.diagnostic}; trigger dropped`);
  return undefined;
}

function parseFolder(raw: Record<string, unknown>, report: Report): FolderTrigger | undefined {
  const folder = text(raw.path);
  if (!folder) {
    report('folder trigger dropped: "path" is missing');
    return undefined;
  }
  if (raw.pattern !== undefined && text(raw.pattern) === undefined) {
    report('folder trigger dropped: "pattern" must be text');
    return undefined;
  }
  if (raw.recursive !== undefined && typeof raw.recursive !== "boolean") {
    report('folder trigger dropped: "recursive" must be true or false');
    return undefined;
  }
  const pattern = text(raw.pattern);
  return {
    kind: "folder",
    path: folder,
    ...(pattern ? { pattern } : {}),
    ...(raw.recursive !== undefined ? { recursive: raw.recursive } : {})
  };
}

const PARSERS: ReadonlyMap<
  unknown,
  (raw: Record<string, unknown>, report: Report) => AgentTrigger | undefined
> = new Map<
  AgentTrigger["kind"],
  typeof parseSchedule | typeof parseFolder | typeof parsePullRequestTrigger
>([
  ["schedule", parseSchedule],
  ["folder", parseFolder],
  ["pull_request", parsePullRequestTrigger]
]);

export function parseTriggers(raw: unknown, report: Report): AgentTrigger[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    report('"triggers" must be a list; ignored');
    return [];
  }
  const out: AgentTrigger[] = [];
  for (const entry of raw) {
    if (out.length >= AGENT_MAX_TRIGGERS) {
      report(`more than ${AGENT_MAX_TRIGGERS} triggers; the rest are ignored`);
      break;
    }
    const parse = isRecord(entry) ? PARSERS.get(entry.kind) : undefined;
    if (!isRecord(entry) || !parse) {
      report(`trigger dropped: unknown kind (${String(isRecord(entry) ? entry.kind : undefined)})`);
      continue;
    }
    const parsed = parse(entry, report);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function parseSkills(raw: unknown, report: Report): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    report('"skills" must be a list; ignored');
    return undefined;
  }
  const out = new Set<string>();
  for (const entry of raw) {
    const id = typeof entry === "string" ? entry.trim() : "";
    if (!id || id.length > AGENT_SKILL_MAX_CHARS || out.size >= AGENT_MAX_SKILLS) {
      report(`skill dropped: ${describeDroppedEntry(entry)}`);
      continue;
    }
    out.add(id);
  }
  return out.size > 0 ? [...out] : undefined;
}

export function parseGrants(raw: unknown, report: Report): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    report('"grants" must be a list; ignored');
    return [];
  }
  const out = new Set<string>();
  for (const entry of raw) {
    const rule = typeof entry === "string" ? entry.trim() : "";
    if (!rule || rule.length > AGENT_GRANT_MAX_CHARS || out.size >= AGENT_MAX_GRANTS) {
      report(`grant dropped: ${describeDroppedEntry(entry)}`);
      continue;
    }
    out.add(rule);
  }
  return [...out];
}

export function parseModelRef(raw: unknown, report: Report): AgentModelRef | undefined {
  if (raw === undefined || raw === null) return undefined;
  const provider = isRecord(raw) ? text(raw.provider) : undefined;
  const id = isRecord(raw) ? text(raw.id) : undefined;
  if (!provider || !id) {
    report(
      typeof raw === "string"
        ? '"model" must be a map with provider and id (provider: …, id: …); ignored'
        : '"model" needs provider and id; ignored'
    );
    return undefined;
  }
  return { provider, id };
}

/** A level id as the chat picker spells it; whether the model offers it is decided per run. */
export function parseThinking(raw: unknown, report: Report): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!id || id.length > AGENT_THINKING_MAX_CHARS || !/^[a-z0-9_-]+$/i.test(id)) {
    report('"thinking" must be a level id; ignored');
    return undefined;
  }
  return id;
}

/** `{ mode }`; the older `{ done }` still reads (true = always, false = never). */
export function parseNotify(raw: unknown, report: Report): AgentNotify | undefined {
  if (raw === undefined || raw === null) return undefined;
  const mode = isRecord(raw) ? raw.mode : undefined;
  const done = isRecord(raw) ? raw.done : undefined;
  if (
    !isRecord(raw) ||
    (mode !== undefined && !isNotifyMode(mode)) ||
    (done !== undefined && typeof done !== "boolean")
  ) {
    report(
      isNotifyMode(raw)
        ? `"notify" must be a map: write "notify: { mode: ${raw} }"; ignored`
        : '"notify" must be { mode: always|when_result|never }; ignored'
    );
    return undefined;
  }
  const resolved: NotifyMode | undefined =
    mode ?? (done === undefined ? undefined : done ? "always" : "never");
  if (!resolved) return {};
  return { mode: resolved, ...(resolved === "when_result" ? {} : { done: resolved === "always" }) };
}

export function parsePaused(raw: unknown, report: Report): boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "boolean") {
    report('"paused" must be true or false; ignored');
    return undefined;
  }
  return raw;
}

export function parseSessionMode(raw: unknown, report: Report): AgentSessionMode | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!AGENT_SESSION_MODES.includes(raw as AgentSessionMode)) {
    report('"session" must be new or same; ignored');
    return undefined;
  }
  return raw as AgentSessionMode;
}

export function parseDeliver(raw: unknown, report: Report): AgentDelivery[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const list = Array.isArray(raw) ? raw : [raw];
  const out: AgentDelivery[] = [];
  for (const entry of list) {
    if (AGENT_DELIVERIES.includes(entry as AgentDelivery)) {
      if (!out.includes(entry as AgentDelivery)) out.push(entry as AgentDelivery);
    } else {
      report(`delivery dropped: unknown target (${JSON.stringify(entry)})`);
    }
  }
  return out.length > 0 ? out : undefined;
}

/** `mode: script` needs a `script`; a script without the mode is ignored. */
export function parseScriptMode(
  meta: { mode?: unknown; script?: unknown },
  report: Report
): { mode?: AgentMode; script?: string } {
  const mode = meta.mode;
  if (mode !== undefined && mode !== null && !AGENT_MODES.includes(mode as AgentMode)) {
    report('"mode" must be agent or script; ignored');
    return {};
  }
  if (mode !== "script") {
    if (meta.script !== undefined && meta.script !== null) {
      report('"script" is ignored without mode: script');
    }
    return {};
  }
  const script = text(meta.script);
  if (!script || script.length > AGENT_SCRIPT_MAX_CHARS) {
    report('mode "script" needs a "script" of at most 2000 characters; mode ignored');
    return {};
  }
  return { mode: "script", script };
}

/** The Ablauf an agent run starts with: a name of the workflow store, ignored in `script` mode (no model replays it). */
export function parseWorkflowStep(
  meta: { mode?: unknown; workflow?: unknown },
  report: Report
): string | undefined {
  if (meta.workflow === undefined || meta.workflow === null) return undefined;
  if (meta.mode === "script") {
    report('"workflow" is ignored with mode: script');
    return undefined;
  }
  const name = text(meta.workflow);
  if (!name || name.length > BROWSER_WORKFLOW_NAME_MAX_CHARS) {
    report(
      `"workflow" must be a name of at most ${BROWSER_WORKFLOW_NAME_MAX_CHARS} characters; ignored`
    );
    return undefined;
  }
  return name;
}

export function parseAgentFields(meta: Record<string, unknown>, report: Report): AgentFields {
  const rawTitle = text(meta.title);
  const title = rawTitle === undefined ? undefined : truncate(rawTitle, AGENT_TITLE_MAX_CHARS, "");
  const model = parseModelRef(meta.model, report);
  const thinking = parseThinking(meta.thinking, report);
  const notify = parseNotify(meta.notify, report);
  const paused = parsePaused(meta.paused, report);
  const session = parseSessionMode(meta.session, report);
  const deliver = parseDeliver(meta.deliver, report);
  const skills = parseSkills(meta.skills, report);
  const script = parseScriptMode(meta, report);
  const workflow = parseWorkflowStep(meta, report);
  return {
    ...(title ? { title } : {}),
    ...(model ? { model } : {}),
    ...(thinking ? { thinking } : {}),
    triggers: parseTriggers(meta.triggers, report),
    grants: parseGrants(meta.grants, report),
    ...(skills ? { skills } : {}),
    ...(notify ? { notify } : {}),
    ...(paused ? { paused } : {}),
    ...(session ? { session } : {}),
    ...(deliver ? { deliver } : {}),
    ...script,
    ...(workflow ? { workflow } : {})
  };
}
