/**
 * What an automation's run chat shows about itself: the trigger bubble that
 * stands in for the first user message, the short note of its sidebar row, and
 * the "Make an automation from this chat" pre-fill. Pure over the
 * session's `origin` and the runtime's seed; the run itself is the
 * runtime's (`packages/host/src/gui/agent-runs/`).
 */

import type { AgentPrefill } from "./agent-editor.js";
import type { AgentView, PullRequestOccasion } from "./agents.js";
import { startedText, triggerLabel } from "./agent-triggers.js";
import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

/** `unknown`: an origin this client has no wording for; shown neutrally. */
export type RunTrigger =
  "mention" | "schedule" | "folder" | "pull_request" | "manual" | "test" | "external" | "unknown";

/** `SessionRunOrigin` of the session catalog. */
export interface RunOriginView {
  agent: string;
  trigger: RunTrigger;
  scheduledFor?: string;
  /** ISO time the run started (the session summary carries it). */
  startedAt?: string;
  /** Paths of the new files a folder run was started for. */
  newFiles?: string[];
  /** The pull request a run was started for, and what happened on it. */
  pullRequest?: { number: number; title: string; occasions: readonly PullRequestOccasion[] };
  /** What was typed after `@name`, or what an outside start sent. */
  extraText?: string;
}

export interface RunTriggerView {
  glyph: string;
  /** The bubble text: the schedule, the new files or the `@` text. */
  summary: string;
  /** The emphasized tail ("caught up at 08:12"), if there is one. */
  detail: string | null;
}

/**
 * A scheduled run that starts this long after its slot was woken from sleep.
 * @provenance design The scheduler arms an exact timer and ticks every 30 s,
 * so a regular start is never two minutes late.
 */
const CAUGHT_UP_AFTER_MS = 120_000;
/**
 * New file names named in the bubble before "and N more".
 * @provenance design One bubble line.
 */
const MAX_FILE_NAMES = 3;

/** `buildRunPrompt`'s block: the file paths as a one-line JSON array between the tags. */
const NEW_FILES = /<new_files>\n(.*)\n<\/new_files>/;

function filesInPrompt(text: string): string[] {
  const block = NEW_FILES.exec(text)?.[1];
  if (!block) return [];
  try {
    const paths: unknown = JSON.parse(block);
    return Array.isArray(paths) ? paths.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Base names of the files a folder run was started for: the origin's list, or for
 * a chat stored without one the block in the run's first message.
 */
export function newFilesOf(origin: RunOriginView, text: string): string[] {
  return (origin.newFiles ?? filesInPrompt(text))
    .map((path) => path.split(/[\\/]/).pop() ?? "")
    .filter((name) => name.length > 0);
}

/**
 * The typed input of an `@` or outside start: the origin's text, or for a chat
 * stored without one the message without the instruction and the file block.
 */
function extraTextOf(origin: RunOriginView, text: string, agent: AgentView | undefined): string {
  if (origin.extraText) return origin.extraText;
  const withoutFiles = text.replace(NEW_FILES, "").trim();
  const instruction = agent?.prompt.trim() ?? "";
  if (instruction.length === 0 || !withoutFiles.startsWith(instruction)) return "";
  return withoutFiles.slice(instruction.length).trim();
}

function newFilesSummary(names: readonly string[]): string {
  if (names.length === 0) return uiText("agents.run.folder");
  const shown = new Intl.ListFormat(formatLocale, { style: "long", type: "conjunction" }).format(
    names.slice(0, MAX_FILE_NAMES)
  );
  const more = names.length - MAX_FILE_NAMES;
  return uiText("agents.run.newFiles", {
    count: Math.min(names.length, MAX_FILE_NAMES),
    names: more > 0 ? uiText("agents.run.andMore", { names: shown, count: more }) : shown
  });
}

/** When a schedule run started late (woken from sleep), the instant it started; else null. */
function caughtUpAt(origin: RunOriginView, startedAt: number): number | null {
  const slot = origin.scheduledFor ? Date.parse(origin.scheduledFor) : Number.NaN;
  const started = origin.startedAt ? Date.parse(origin.startedAt) : Number.NaN;
  const at = Number.isFinite(started) ? started : startedAt;
  return Number.isFinite(slot) && at - slot >= CAUGHT_UP_AFTER_MS ? at : null;
}

function scheduleDetail(origin: RunOriginView, startedAt: number): string | null {
  const at = caughtUpAt(origin, startedAt);
  return at === null ? null : uiText("agents.run.caughtUp", { time: startedText(at) });
}

function occasionsText(occasions: readonly PullRequestOccasion[]): string | null {
  const words = occasions.map((occasion) => uiText(`agents.trigger.occasion.${occasion}`));
  return words.length === 0 ? null : words.join(" · ");
}

/**
 * The trigger bubble of a run chat. `message` is the chat's first user message
 * (the run's prompt and `createdAt` its start); `agent` is the catalog entry
 * when it is still known.
 */
export function runTriggerView(
  origin: RunOriginView,
  message: { text: string; createdAt: number },
  agent: AgentView | undefined
): RunTriggerView {
  switch (origin.trigger) {
    case "schedule": {
      const index = agent?.triggers.findIndex((trigger) => trigger.kind === "schedule") ?? -1;
      const schedule = index >= 0 ? agent?.triggers[index] : undefined;
      return {
        glyph: "clock",
        summary: schedule
          ? triggerLabel(schedule, agent?.triggerSummaries?.[index])
          : uiText("agents.run.scheduled"),
        detail: scheduleDetail(origin, message.createdAt)
      };
    }
    case "folder":
      return {
        glyph: "folder",
        summary: newFilesSummary(newFilesOf(origin, message.text)),
        detail: null
      };
    case "pull_request":
      return {
        glyph: "git-pull-request",
        summary: origin.pullRequest
          ? `#${origin.pullRequest.number} ${origin.pullRequest.title}`
          : uiText("agents.run.row.pull_request"),
        detail: occasionsText(origin.pullRequest?.occasions ?? [])
      };
    case "mention": {
      const extra = extraTextOf(origin, message.text, agent);
      return {
        glyph: "chat-circle",
        summary: extra ? `@${origin.agent} ${extra}` : `@${origin.agent}`,
        detail: null
      };
    }
    case "test":
      return { glyph: "play", summary: uiText("agents.run.test"), detail: null };
    case "manual":
      return { glyph: "play", summary: uiText("agents.run.manual"), detail: null };
    case "external": {
      const extra = extraTextOf(origin, message.text, agent);
      return {
        glyph: "link",
        summary: extra
          ? uiText("agents.run.externalWith", { text: extra })
          : uiText("agents.run.external"),
        detail: null
      };
    }
    case "unknown":
      return { glyph: "robot", summary: `@${origin.agent}`, detail: null };
  }
}

export interface RunRowStatus {
  text: string;
  /** Failed and paused runs are tinted. */
  tone: "normal" | "danger";
}

/** The note after a run chat's title in the sidebar: what needs you, else how it started. */
export function runRowStatus(origin: RunOriginView, activity: string | null): RunRowStatus {
  if (activity === "error") return { text: uiText("agents.run.row.failed"), tone: "danger" };
  if (activity === "needsApproval" || activity === "needsInput") {
    return { text: uiText("agents.run.row.paused"), tone: "danger" };
  }
  if (activity === "running") return { text: uiText("agents.run.row.running"), tone: "normal" };
  if (origin.trigger === "schedule") {
    const at = caughtUpAt(origin, Number.NaN);
    if (at !== null) {
      return { text: uiText("agents.run.row.caughtUp", { time: startedText(at) }), tone: "normal" };
    }
  }
  return {
    text: uiText(
      origin.trigger === "unknown" ? "agents.run.row.label" : `agents.run.row.${origin.trigger}`
    ),
    tone: "normal"
  };
}

/**
 * "Make an automation from this chat" from the runtime's seed (`getChatAgentSeed`):
 * the chat's true first user message becomes the instruction, the tools it used
 * the grants, its title the agent's. Null when the chat has no user message yet.
 */
export function agentPrefillFromSeed(
  seed: { firstUserMessage?: string; toolNames: readonly string[] },
  chatTitle: string | null
): AgentPrefill | null {
  const prompt = seed.firstUserMessage?.trim() ?? "";
  if (prompt.length === 0) return null;
  const title = chatTitle?.trim();
  return { prompt, grants: [...new Set(seed.toolNames)], ...(title ? { title } : {}) };
}

/**
 * The run chat an `agent_started` notice points at: the display-only row the
 * runtime saves into the chat an agent was started from. Its text is the
 * runtime's, in the UI language; the session id is the link target.
 */
export function agentStartedTarget(message: {
  role: string;
  noticeKind?: unknown;
  noticeArgs?: unknown;
}): { sessionId: string; title: string } | null {
  if (message.role !== "system" || message.noticeKind !== "agent_started") return null;
  const args = message.noticeArgs;
  if (typeof args !== "object" || args === null) return null;
  const { sessionId, title } = args as { sessionId?: unknown; title?: unknown };
  if (typeof sessionId !== "string" || sessionId.length === 0) return null;
  return { sessionId, title: typeof title === "string" ? title : "" };
}
