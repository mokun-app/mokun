/**
 * What a sub-agent call hands the main agent: the call result shapes, the
 * report text of a finished run and the roster listing.
 */

import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import type { SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import type { SubAgentModelPick } from "../sub-agent/sub-agent-model-pick.js";
import type {
  SubAgentParentBrief,
  SubAgentRunResult,
  SubAgentStoppedPass
} from "../sub-agent/types.js";
import { REPORT_BODY_CHARS } from "./sub-agent-results.js";
import { subAgentOutcome, type SubAgentResultOutcome } from "./sub-agent-partial.js";

/** Parent-side facts a spawn or resume runs under (built per parent turn). */
export interface SubAgentCallContext {
  parentHistorySummary?: string | undefined;
  /** The parent submit's signal: a user stop cancels foreground and background runs. */
  abortSignal?: AbortSignal | undefined;
  parentFilesModifiedThisSession?: ReadonlyMap<string, string> | undefined;
  parentFileWriteGenerations?: ReadonlyMap<string, number> | undefined;
  parentBrief?: SubAgentParentBrief | undefined;
  /** The parent's `spawn_subagent` / `subagent_task` call this run belongs to; the handler sets it. */
  toolCallId?: string | undefined;
  /** What the user wrote in the parent conversation: the evidence for naming a sub-agent model. */
  userTexts?: readonly string[] | undefined;
}

/** A sub-agent call's result, with the writes it actually made. */
export interface SubAgentCallResult {
  output: string;
  /** True when `output` is a run report (booked + compacted by the spawn turn). */
  isReport: boolean;
  /** Set with `isReport`: how the run, or the worst of several, ended. */
  outcome?: SubAgentResultOutcome;
  filesWritten: string[];
  /** Write targets the run only previewed (dry run). */
  filesPreviewed?: string[];
  /** Nothing from outside the project came in while its runs worked: the report is the project's. */
  projectOnly?: boolean;
}

/** One finished run the main agent has not seen yet (background completion). */
export interface SubAgentBackgroundReport {
  agentId: string;
  name: string;
  report: string;
  outcome: SubAgentResultOutcome;
  filesWritten: string[];
  projectOnly: boolean;
}

/**
 * Characters of a run report the main agent reads.
 * @provenance cap
 */
const SUBAGENT_REPORT_CAP = 20_000;

export function plain(output: string): SubAgentCallResult {
  return { output, isReport: false, filesWritten: [] };
}

function capReport(text: string, cap: number): string {
  if (latinEquivalentLength(text) <= cap) return text;
  const cutIndex = latinEquivalentCutIndex(text, cap);
  return `${text.slice(0, cutIndex)}\n…[${Math.ceil((text.length - cutIndex) / 1024)} KB truncated]`;
}

/**
 * The work of the passes a later one replaced, each ending on what stopped it.
 * Together they take at most half of what parent history keeps of a report, so
 * the latest pass is still there.
 */
function stoppedPassReports(passes: readonly SubAgentStoppedPass[] = []): string[] {
  const share = Math.floor(REPORT_BODY_CHARS / 2 / Math.max(1, passes.length));
  return passes.map(({ output, marker }) => {
    if (!marker) return capReport(output, share);
    const work = output.split(marker).join("").trim();
    return [capReport(work, share), marker].filter(Boolean).join("\n");
  });
}

/** What a run was asked for as `agent_type`: its named agent file, else the built-in kind. */
export function requestedAgentType(session: SubAgentSession): string {
  return session.config.definition?.name ?? session.state.type;
}

/** The names a `SubagentStop` matcher may give the run: Claude Code calls the built-in kinds differently. */
export function agentTypeNames(session: SubAgentSession): string[] {
  if (session.config.definition) return [session.config.definition.name];
  return session.state.type === "explore" ? ["explore", "Explore"] : ["general", "general-purpose"];
}

/** The report the main agent reads; its header states the outcome. */
export function formatRunReport(
  session: SubAgentSession,
  result: SubAgentRunResult,
  pick?: SubAgentModelPick,
  queuedBehind?: number
): { text: string; outcome: SubAgentResultOutcome } {
  const { id, name } = session.state;
  const latest =
    result.completedNaturally && result.finalMessage ? result.finalMessage : result.output;
  const body = [...stoppedPassReports(result.stoppedPasses), latest]
    .filter(Boolean)
    .join("\n\n---\n\n");
  const outcome = subAgentOutcome(result);
  const header =
    outcome === "failed"
      ? `[sub-agent ${name} failed]`
      : outcome === "partial"
        ? `[sub-agent ${name} returned partial or interrupted result - verify before relying on it; subagent_task action="message" with agent_id "${id}" continues it with its context]`
        : `[sub-agent ${name} completed]`;
  const capped = capReport(body, SUBAGENT_REPORT_CAP);
  const written =
    result.filesWritten.length > 0 ? `\nFiles written: ${result.filesWritten.join(", ")}` : "";
  return {
    text: `${header} id: ${id}, type: ${requestedAgentType(session)}${servedOnText(pick)}${queuedText(queuedBehind)}${written}\n\n${capped || "(no report text)"}`,
    outcome
  };
}

/**
 * Where a run served when it was not the chat's model: the main agent reports
 * it to the user and must not guess the provider from the model id alone.
 */
export function servedOnText(pick: SubAgentModelPick | undefined): string {
  if (!pick) return "";
  const where =
    pick.onChatProvider === undefined
      ? ""
      : pick.onChatProvider
        ? ", the chat's own provider"
        : ", not the chat's provider";
  return `, model: ${pick.model} (${pick.providerLabel ?? pick.provider}${where})`;
}

/** A run that waited for its endpoint's lane says so: its wall time includes the wait. */
export function queuedText(queuedBehind: number | undefined): string {
  if (!queuedBehind) return "";
  return `, started after ${queuedBehind} earlier sub-agent run${queuedBehind === 1 ? "" : "s"} on the same endpoint finished`;
}

export function unknownAgentMessage(idOrName: string): string {
  return (
    `[error] No sub-agent "${idOrName}" in this session (sub-agents do not survive an app restart). ` +
    `Call subagent_task with action="list" to see the known agents.`
  );
}

/** The `list` action's text: one line per known agent. */
export function formatRoster(
  entries: ReadonlyArray<{
    session: SubAgentSession;
    running: Promise<SubAgentCallResult> | null;
    background: boolean;
  }>
): string {
  if (entries.length === 0) return "No sub-agents in this session.";
  return entries
    .map(({ session, running, background }) => {
      const { id, name, goal } = session.state;
      const status = running !== null ? (background ? "running (background)" : "running") : "idle";
      return `- ${name} (${id}) · ${requestedAgentType(session)} · ${status} — ${goal.replace(/\s+/g, " ").slice(0, 100)}`;
    })
    .join("\n");
}
