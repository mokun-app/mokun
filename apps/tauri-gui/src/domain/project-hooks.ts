/**
 * The hooks of a project (runtime `getProjectHooks`): its own file, what Claude Code's settings declare
 * beside it, and whether the user approved exactly that. The runtime owns consent and execution.
 */

import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

const PROJECT_HOOKS_TRUST_STATES = ["inactive", "untrusted", "changed", "trusted"] as const;
export type ProjectHooksTrustState = (typeof PROJECT_HOOKS_TRUST_STATES)[number];

export interface ProjectHooksTrust {
  state: ProjectHooksTrustState;
  /** Hash of the config the user would approve (`trustImportedHooks` echoes it). */
  hooksHash?: string;
}

/** Claude Code hooks, imported read-only and translated to Mokun tool names. */
export interface ImportedProjectHooks {
  sources: string[];
  json: string;
  trust?: ProjectHooksTrust;
  /** Declared hooks Mokun has no equivalent for, by name; they do not run after the approval either. */
  skipped: string[];
}

export interface ProjectHooksPayload {
  path: string;
  json: string;
  /** Hooks only run once the user saved exactly this file here. */
  trust?: ProjectHooksTrust;
  /** Absent when no Claude settings file declares hooks (and on older runtimes). */
  imported?: ImportedProjectHooks;
}

function readTrust(value: unknown): ProjectHooksTrust | undefined {
  if (!isRecord(value)) return undefined;
  const state = PROJECT_HOOKS_TRUST_STATES.find((known) => known === value.state);
  if (!state) return undefined;
  return typeof value.hooksHash === "string" && value.hooksHash.length > 0
    ? { state, hooksHash: value.hooksHash }
    : { state };
}

/** "PreToolUse (Task)", or the event alone when that is what is not supported. */
function readSkipped(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.event !== "string") return [];
    return [typeof entry.what === "string" ? `${entry.event} (${entry.what})` : entry.event];
  });
}

/** A malformed block reads as absent. */
function readImported(value: unknown): ImportedProjectHooks | undefined {
  if (!isRecord(value)) return undefined;
  const trust = readTrust(value.trust);
  return {
    sources: Array.isArray(value.sources)
      ? value.sources.filter((source): source is string => typeof source === "string")
      : [],
    json: typeof value.json === "string" ? value.json : "",
    skipped: readSkipped(value.skipped),
    ...(trust ? { trust } : {})
  };
}

export function readProjectHooksPayload(result: unknown): ProjectHooksPayload {
  const record = isRecord(result) ? result : {};
  const trust = readTrust(record.trust);
  const imported = readImported(record.imported);
  return {
    path: typeof record.path === "string" ? record.path : "",
    json: typeof record.json === "string" ? record.json : "",
    ...(trust ? { trust } : {}),
    ...(imported ? { imported } : {})
  };
}

/** Why the project's own hooks do not run; null when nothing needs the user. */
export function projectHooksTrustNote(payload: ProjectHooksPayload): string | null {
  switch (payload.trust?.state) {
    case "untrusted":
      return uiText("settings.hooks.noteUntrusted");
    case "changed":
      return uiText("settings.hooks.noteChanged");
    default:
      return null;
  }
}

/** The same for the imported ones. */
export function importedHooksTrustNote(imported: ImportedProjectHooks): string | null {
  switch (imported.trust?.state) {
    case "untrusted":
      return uiText("settings.importedHooks.noteUntrusted");
    case "changed":
      return uiText("settings.importedHooks.noteChanged");
    default:
      return null;
  }
}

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
type Moment = (typeof MOMENTS)[number];

/** When a hook of `event` runs, in words; the event's own name when Mokun does not know it. */
export function hookMoment(event: string): string {
  const known = MOMENTS.find((moment) => moment === event);
  return known ? uiText(`shellSecurity.hooks.moment.${known}`) : event;
}

/** One command of a hooks file, with the moment it runs. */
export interface ProjectHookEntry {
  moment: string;
  command: string;
}

function parsedEvents(json: string): Record<string, unknown> {
  try {
    const config: unknown = JSON.parse(json);
    if (!isRecord(config) || config.enabled === false) return {};
    return isRecord(config.hooks) ? config.hooks : {};
  } catch {
    // A half-written file lists nothing; saving it names the error.
    return {};
  }
}

function commandsOf(groups: unknown): string[] {
  return (Array.isArray(groups) ? groups : [])
    .flatMap((group: unknown) => (isRecord(group) && Array.isArray(group.hooks) ? group.hooks : []))
    .flatMap((hook: unknown) =>
      isRecord(hook) && typeof hook.command === "string" ? [hook.command] : []
    );
}

/** The commands of a hooks file; none for one that is switched off or does not parse. */
export function projectHookEntries(json: string): ProjectHookEntry[] {
  const events = parsedEvents(json);
  const known = MOMENTS.filter((moment) => moment in events);
  const others = Object.keys(events)
    .filter((event) => !MOMENTS.includes(event as Moment))
    .sort();
  return [...known, ...others].flatMap((event) =>
    commandsOf(events[event]).map((command) => ({ moment: hookMoment(event), command }))
  );
}

/** The commands of the project's own file; "inactive" is a file without any, sent as a template to fill in. */
export function ownHookEntries(payload: ProjectHooksPayload | null): ProjectHookEntry[] {
  if (!payload || payload.trust?.state === "inactive") return [];
  return projectHookEntries(payload.json);
}
