/**
 * The hooks of a project by who declares them (runtime `getProjectHooks`), with their approval and
 * their switches. The runtime owns consent, switches and execution.
 */

import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

/** One command, with the moment it runs. */
export interface ProjectHook {
  /** Names the hook's switch. */
  id: string;
  event: string;
  /** The tools it runs for; absent for all of them, or for an event without tools. */
  matcher?: string;
  command: string;
  on: boolean;
}

/** The hooks one file or plugin declares. */
export interface ProjectHookSource {
  id: string;
  /** `managed`, `user`, `project`, `claude`, `plugin` or `setup`. */
  kind: string;
  path: string;
  /** Plugins only. */
  name?: string;
  state: "untrusted" | "changed" | "trusted";
  /** What allowing exactly these hooks sends back; absent when nothing waits for the user. */
  hash?: string;
  hooks: ProjectHook[];
}

export interface ProjectHooksPayload {
  /** `.mokun/hooks.json` and its text, for the JSON editor. */
  path: string;
  json: string;
  /** The project's main switch. */
  enabled: boolean;
  sources: ProjectHookSource[];
  /** Declared hooks Mokun has no equivalent for, by name; they never run. */
  skipped: string[];
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** "PreToolUse (Task)", or the event alone when that is what is not supported. */
function readSkipped(entry: unknown): string[] {
  if (!isRecord(entry) || typeof entry.event !== "string") return [];
  return [typeof entry.what === "string" ? `${entry.event} (${entry.what})` : entry.event];
}

function readHook(value: unknown): ProjectHook[] {
  if (!isRecord(value) || typeof value.id !== "string") return [];
  const { id, event, matcher, command, on } = value;
  return [
    {
      id,
      event: text(event),
      command: text(command),
      on: on !== false,
      ...(typeof matcher === "string" ? { matcher } : {})
    }
  ];
}

function readSource(value: unknown): ProjectHookSource[] {
  if (!isRecord(value) || typeof value.id !== "string") return [];
  const { id, kind, path, name, state, hash, hooks } = value;
  return [
    {
      id,
      kind: text(kind),
      path: text(path),
      // A state this client does not know is no approval.
      state: state === "trusted" || state === "changed" ? state : "untrusted",
      hooks: list(hooks).flatMap(readHook),
      ...(typeof name === "string" ? { name } : {}),
      ...(typeof hash === "string" ? { hash } : {})
    }
  ];
}

export const readHookSources = (value: unknown): ProjectHookSource[] =>
  list(value).flatMap(readSource);

export function readProjectHooksPayload(result: unknown): ProjectHooksPayload {
  const record = isRecord(result) ? result : {};
  return {
    path: text(record.path),
    json: text(record.json),
    enabled: record.enabled !== false,
    sources: readHookSources(record.sources),
    skipped: list(record.skipped).flatMap(readSkipped)
  };
}

/** Who declares a group of hooks. */
export function hookSourceTitle({ kind, name }: ProjectHookSource): string {
  switch (kind) {
    case "managed":
    case "user":
    case "project":
    case "setup":
      return uiText(`shellSecurity.hooks.${kind}`);
    case "claude":
      return "Claude Code";
    default:
      return name ?? kind;
  }
}

/** Why the hooks of a source do not run; null when they do. */
export function hookSourceNote({ state }: ProjectHookSource): string | null {
  return state === "trusted" ? null : uiText(`shellSecurity.hooks.${state}`);
}

/** The organization's hooks run whatever the user switches. */
export const canSwitchHooks = ({ kind }: ProjectHookSource): boolean => kind !== "managed";

/** The moments of the agent's work a hook can run at, in the order the work reaches them. */
const MOMENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PostToolBatch",
  "PreCompact",
  "Notification",
  "SubagentStop",
  "Stop",
  "SessionEnd"
] as const;

/** When a hook of `event` runs, in words; the event's own name when Mokun does not know it. */
export function hookMoment(event: string): string {
  const known = MOMENTS.find((moment) => moment === event);
  return known ? uiText(`shellSecurity.hooks.moment.${known}`) : event;
}
