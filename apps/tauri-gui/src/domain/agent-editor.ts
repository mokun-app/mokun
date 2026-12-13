/**
 * The agent editor's pure rules: the `@` handle (validated like the runtime's
 * `NAME_RE`; suggested by the runtime's `suggestAgentName`), the form draft and
 * the `saveAgent` definition it becomes. The runtime re-validates everything;
 * these rules only keep the form honest before the round trip.
 */

import type {
  AgentFolderTrigger,
  AgentModelRef,
  AgentNotifyMode,
  AgentScheduleTrigger,
  AgentTrigger,
  AgentView
} from "./agents.js";

/** `agent-definitions.ts` `NAME_RE`. */
export const AGENT_HANDLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** @provenance contract The runtime's `NAME_RE` allows 64 characters. */
const HANDLE_MAX = 64;
/** The two built-in sub-agent kinds stay reserved. */
const RESERVED_HANDLES: ReadonlySet<string> = new Set(["explore", "general"]);
/**
 * Longest description filled in from the instructions.
 * @provenance design One list-row line.
 */
const DESCRIPTION_MAX = 120;

export type AgentHandleIssue = "empty" | "invalid" | "reserved" | "taken";

/** Why `handle` cannot be saved, or null. `existing` is every handle already in the catalog. */
export function agentHandleIssue(
  handle: string,
  existing: readonly string[]
): AgentHandleIssue | null {
  if (handle.length === 0) return "empty";
  if (!AGENT_HANDLE_PATTERN.test(handle)) return "invalid";
  if (RESERVED_HANDLES.has(handle.toLowerCase())) return "reserved";
  const key = handle.toLowerCase();
  return existing.some((name) => name.toLowerCase() === key) ? "taken" : null;
}

export type AgentWriteScope = "project" | "user";

/** Where a definition file lives: `user` has no home project (callable from every project). */
export interface AgentPlace {
  scope: AgentWriteScope;
  /** The home project; null = none. */
  homeProjectId: string | null;
}

/** The trigger kinds the trigger sheet can start on. */
export type AgentSheetKind = "schedule" | "folder" | "once" | "cron";

export type AgentRunMode = "agent" | "script";

export interface AgentDraft {
  /** True while the agent is new: the runtime's suggested handle follows the title until it is edited. */
  isNew: boolean;
  handle: string;
  handleEdited: boolean;
  title: string;
  description: string;
  prompt: string;
  /** null = the app default model. */
  model: AgentModelRef | null;
  /** null = the app setting. */
  thinking: string | null;
  scope: AgentWriteScope;
  /**
   * The chosen home project, null = none. Chat tab only; the code runtime's agents belong to its
   * workspace. `scope` `user` goes with no home: "Use in every project".
   */
  homeProjectId: string | null;
  /** Where the saved file lives now; null while the agent is not saved. A save that differs moves it. */
  placed: AgentPlace | null;
  triggers: AgentTrigger[];
  grants: string[];
  /** Ids of the installed skills every run loads. */
  skills: string[];
  /** The Ablauf a run replays first (agent mode only); null = none. */
  workflow: string | null;
  /** Written as `notify.mode`; undefined leaves the file's value (or the default). */
  notifyMode: AgentNotifyMode | undefined;
  /** Tool names as the file spells them; the draft is the whole list, so an empty one clears the file's. */
  tools: string[];
  /** `same`: every run is appended to one persistent run chat. */
  session: "new" | "same";
  /** Also save each final answer as a Markdown file in the library. */
  deliverFile: boolean;
  /** `script`: the run executes `script` in the sandbox, with no model. */
  mode: AgentRunMode;
  script: string;
  /** `once` triggers (of `triggers`, by identity) that already fired: shown as done, kept as they are. */
  spent: readonly AgentTrigger[];
}

/** What the Agents page's describe field and trigger chips hand to a new draft. */
export interface AgentPrefill {
  prompt?: string;
  /** A chat's title: the agent's title, and the handle suggested from it. */
  title?: string;
  /** Tools the source chat used. */
  grants?: string[];
  trigger?: AgentTrigger;
  /** Open the trigger sheet on this kind straight away (a folder needs a path). */
  sheet?: AgentSheetKind;
  /** With `sheet`: edit the trigger at this index instead of adding one. */
  sheetIndex?: number;
  /** The project a new agent starts in (the one the page was opened for); absent or null = none. */
  homeProjectId?: string | null;
  /** A template's handle, description and settings. */
  handle?: string;
  description?: string;
  tools?: string[];
  triggers?: AgentTrigger[];
  notifyMode?: AgentNotifyMode;
  session?: "new" | "same";
  deliverFile?: boolean;
  /** Put the cursor in the instructions (a template that needs a text of the user's) or the handle (a draft without one). */
  focus?: "prompt" | "handle";
}

export function blankAgentDraft(scope: AgentWriteScope, prefill: AgentPrefill = {}): AgentDraft {
  return {
    isNew: true,
    handle: prefill.handle ?? "",
    handleEdited: prefill.handle !== undefined,
    title: prefill.title ?? "",
    description: prefill.description ?? "",
    prompt: prefill.prompt ?? "",
    model: null,
    thinking: null,
    scope,
    homeProjectId: prefill.homeProjectId ?? null,
    placed: null,
    triggers: prefill.triggers ?? (prefill.trigger ? [prefill.trigger] : []),
    grants: prefill.grants ?? [],
    skills: [],
    workflow: null,
    notifyMode: prefill.notifyMode,
    tools: prefill.tools ?? [],
    session: prefill.session ?? "new",
    deliverFile: prefill.deliverFile === true,
    mode: "agent",
    script: "",
    spent: []
  };
}

/** An existing agent as a draft; a read-only one becomes the copy "Copy to Mokun" saves. */
export function draftFromAgent(agent: AgentView, scope: AgentWriteScope): AgentDraft {
  return {
    isNew: agent.readOnly,
    handle: agent.name,
    handleEdited: true,
    title: agent.title === agent.name ? "" : agent.title,
    description: agent.description,
    prompt: agent.prompt,
    model: agent.model ?? null,
    thinking: agent.thinking ?? null,
    scope,
    homeProjectId: agent.homeProjectId ?? null,
    // A read-only import is saved as a new copy: nothing to move.
    placed: agent.readOnly ? null : { scope, homeProjectId: agent.homeProjectId ?? null },
    triggers: agent.triggers,
    grants: agent.grants,
    skills: agent.skills ?? [],
    workflow: agent.workflow ?? null,
    notifyMode: agent.notifyWritten,
    tools: agent.tools,
    session: agent.session === "same" ? "same" : "new",
    deliverFile: agent.deliver?.includes("file") === true,
    mode: agent.mode === "script" ? "script" : "agent",
    script: agent.script ?? "",
    spent: (agent.doneTriggers ?? []).flatMap((index) => {
      const trigger = agent.triggers[index];
      return trigger ? [trigger] : [];
    })
  };
}

/** What a save of `draft` makes of its place. */
export function placeOf(draft: Pick<AgentDraft, "scope" | "homeProjectId">): AgentPlace {
  return { scope: draft.scope, homeProjectId: draft.scope === "user" ? null : draft.homeProjectId };
}

/** Whether saving `draft` moves its file (a saved agent whose home or reach changed). */
export function movesFile(draft: Pick<AgentDraft, "scope" | "homeProjectId" | "placed">): boolean {
  if (!draft.placed) return false;
  const next = placeOf(draft);
  return next.scope !== draft.placed.scope || next.homeProjectId !== draft.placed.homeProjectId;
}

/** The first line of the instructions, cut to a short description. */
export function descriptionFromPrompt(prompt: string): string {
  const first =
    prompt
      .split(/\r?\n/)
      .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
      .find((line) => line.length > 0) ?? "";
  const letters = Array.from(first);
  return letters.length <= DESCRIPTION_MAX
    ? first
    : `${letters.slice(0, DESCRIPTION_MAX - 1).join("")}…`;
}

/** The description the definition carries: the typed one, else the instructions' first line. */
export function effectiveDescription(draft: AgentDraft): string {
  const typed = draft.description.trim() || descriptionFromPrompt(draft.prompt);
  return typed || (draft.mode === "script" ? draft.script.trim() : "");
}

export type AgentDraftIssue = "handle" | "prompt" | "script" | "description";

export interface AgentDraftCheck {
  handle: AgentHandleIssue | null;
  /** First blocking problem for the save button; null = ready. */
  blocking: AgentDraftIssue | null;
}

export function checkAgentDraft(draft: AgentDraft, existing: readonly string[]): AgentDraftCheck {
  // An existing agent keeps its handle: only a new one can collide.
  const handle = agentHandleIssue(draft.handle, draft.isNew ? existing : []);
  const blocking: AgentDraftIssue | null = handle
    ? "handle"
    : draft.mode === "script"
      ? draft.script.trim().length === 0
        ? "script"
        : null
      : draft.prompt.trim().length === 0
        ? "prompt"
        : effectiveDescription(draft).length === 0
          ? "description"
          : null;
  return { handle, blocking };
}

/** What the hint beside Save names: the field the user has to fix first. */
export type AgentSaveHint = "title" | "handle" | "prompt" | "script";

/** The hint for a draft that cannot be saved yet; null when it can. */
export function saveHintOf(draft: AgentDraft, check: AgentDraftCheck): AgentSaveHint | null {
  switch (check.blocking) {
    case null:
      return null;
    case "handle":
      return draft.title.trim() === "" && draft.handle === "" ? "title" : "handle";
    case "script":
      return "script";
    case "prompt":
    case "description":
      return "prompt";
  }
}

/** `AgentDefinitionInput` of `saveAgent`. Hidden triggers (code mode) are left as the file has them. */
export interface AgentDefinitionWire {
  name: string;
  description: string;
  prompt: string;
  title?: string;
  model: AgentModelRef | null;
  /** null removes the key (the app setting applies). */
  thinking: string | null;
  /** Known triggers as the file spells them; an opaque entry is written back exactly as it was read. */
  triggers?: unknown[];
  grants: string[];
  /** An empty list removes the key. */
  skills: string[];
  /** The Ablauf a run replays first; null removes the key (script mode always sends null). */
  workflow?: string | null;
  notify?: { mode: AgentNotifyMode };
  /** The tool limit; an empty list removes the key, which lifts the limit. */
  tools?: string[];
  /** `new` removes the key. */
  session: "new" | "same";
  /** An empty list removes the key. */
  deliver: Array<"file">;
  /** `agent` removes the mode and `script` keys. */
  mode: AgentRunMode;
  script: string | null;
}

/** A trigger entry as the file spells it: `cron` has no `at`, an opaque one is its original entry. */
export function triggerForFile(trigger: AgentTrigger): unknown {
  if (trigger.kind === "opaque") return trigger.raw;
  if (trigger.kind !== "schedule" || trigger.every !== "cron") return trigger;
  const { at: _at, ...rest } = trigger;
  void _at;
  return rest;
}

export function draftToDefinition(
  draft: AgentDraft,
  options: { triggersHidden: boolean }
): AgentDefinitionWire {
  const title = draft.title.trim();
  return {
    name: draft.handle,
    description: effectiveDescription(draft),
    prompt: draft.prompt.trim(),
    ...(title ? { title } : {}),
    model: draft.model,
    thinking: draft.thinking,
    ...(options.triggersHidden ? {} : { triggers: draft.triggers.map(triggerForFile) }),
    grants: draft.grants,
    skills: draft.skills,
    workflow: draft.mode === "agent" ? draft.workflow : null,
    ...(draft.notifyMode === undefined ? {} : { notify: { mode: draft.notifyMode } }),
    tools: draft.tools,
    session: draft.session,
    deliver: draft.deliverFile ? ["file"] : [],
    mode: draft.mode,
    script: draft.mode === "script" ? draft.script.trim() : null
  };
}

/** The model a run uses: the agent's own pick, else the app default (null when neither is known). */
export function effectiveModel(
  pick: AgentModelRef | null,
  appDefault: AgentModelRef | null
): AgentModelRef | null {
  return pick ?? appDefault;
}

export function isFolderTrigger(trigger: AgentTrigger): trigger is AgentFolderTrigger {
  return trigger.kind === "folder";
}

export function isScheduleTrigger(trigger: AgentTrigger): trigger is AgentScheduleTrigger {
  return trigger.kind === "schedule";
}

/**
 * The mode the notify control shows: the pick, else the saved agent's effective one (the
 * runtime's `notifyMode`), else "default" for an agent that was never saved: the runtime picks
 * the mode when it is saved.
 */
export function shownNotifyMode(
  draft: Pick<AgentDraft, "notifyMode">,
  saved: AgentNotifyMode | undefined
): AgentNotifyMode | "default" {
  return draft.notifyMode ?? saved ?? "default";
}

/** The grant that lets an unattended script run `command`: exactly that command. */
export function scriptGrantFor(command: string): string {
  return `Bash(${command.trim()})`;
}

/** What the script control says about `Bash(<command>)`: the runtime's verdict is about the saved agent only. */
export type ScriptGrantState = "allowed" | "notAllowed" | "checkedOnSave";

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/**
 * The script's grant state for the form. `scriptGranted` speaks about the SAVED script under the
 * SAVED grants: while either has unsaved edits (or the agent was never saved, or the runtime sent
 * no verdict) the state is neutral, never a verdict computed here.
 */
export function scriptGrantState(
  draft: Pick<AgentDraft, "mode" | "script" | "grants">,
  saved: Pick<AgentView, "mode" | "script" | "grants" | "scriptGranted"> | null
): ScriptGrantState {
  if (!saved || saved.mode !== "script" || saved.scriptGranted === undefined)
    return "checkedOnSave";
  if (draft.mode !== "script" || draft.script.trim() !== (saved.script ?? "").trim()) {
    return "checkedOnSave";
  }
  if (!sameList(draft.grants, saved.grants)) return "checkedOnSave";
  return saved.scriptGranted ? "allowed" : "notAllowed";
}

/** `handle`, or `handle-2`, `handle-3`… until it is not in `existing` (compared without case). */
export function uniqueAgentHandle(handle: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  if (!taken.has(handle.toLowerCase())) return handle;
  for (let n = 2; ; n += 1) {
    const candidate = `${handle.slice(0, HANDLE_MAX - String(n).length - 1)}-${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
