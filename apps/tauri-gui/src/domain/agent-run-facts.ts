/**
 * Facts about runs the runtime puts on the status and listing rows: the latest
 * occurrence that did not run (`didNotRun`) and the settled unattended runs a
 * client may notify about (`recentEnds`). Decoded tolerantly; the verdicts
 * (what counts as not run, who is notified) are the runtime's.
 */

import type { AgentsStatusView, AgentView } from "./agents.js";
import { isRecord } from "./is-record.js";

/** The latest occurrence of an agent that did not run and has no later real run. */
export interface AgentDidNotRunView {
  /** A preflight code or `missed`, `agent_busy`, `lane_busy`, `start_failed`. */
  code: string;
  /** The runtime's sentence for it. */
  text: string;
  /** Epoch ms of the occurrence. */
  at: number;
}

export function readDidNotRun(value: unknown): AgentDidNotRunView | undefined {
  if (!isRecord(value) || typeof value.code !== "string" || value.code === "") return undefined;
  if (typeof value.at !== "number" || !Number.isFinite(value.at)) return undefined;
  return {
    code: value.code,
    at: value.at,
    text: typeof value.text === "string" ? value.text : ""
  };
}

/** A settled unattended run: `notifies` is the runtime's verdict (not quiet, not muted by the notify mode). */
export interface AgentRunEndView {
  sessionId: string;
  agent: string;
  title: string;
  projectId: string;
  status: "completed" | "failed" | "blocked";
  endedAt: number;
  notifies: boolean;
}

export function readRunEnds(value: unknown): AgentRunEndView[] {
  return (Array.isArray(value) ? value : []).flatMap((entry): AgentRunEndView[] => {
    if (!isRecord(entry) || typeof entry.sessionId !== "string" || entry.sessionId === "")
      return [];
    if (typeof entry.endedAt !== "number" || !Number.isFinite(entry.endedAt)) return [];
    const { status } = entry;
    if (status !== "completed" && status !== "failed" && status !== "blocked") return [];
    const agent = typeof entry.agent === "string" ? entry.agent : "";
    return [
      {
        sessionId: entry.sessionId,
        agent,
        title: typeof entry.title === "string" && entry.title !== "" ? entry.title : agent,
        projectId: typeof entry.projectId === "string" ? entry.projectId : "",
        status,
        endedAt: entry.endedAt,
        notifies: entry.notifies === true
      }
    ];
  });
}

/** The row's own fact first (the listing), else the status entry of the same handle and project. */
export function didNotRunOf(
  status: Pick<AgentsStatusView, "agents">,
  agent: Pick<AgentView, "name" | "projectId" | "didNotRun">
): AgentDidNotRunView | undefined {
  if (agent.didNotRun) return agent.didNotRun;
  return status.agents.find(
    (candidate) =>
      candidate.name === agent.name &&
      (candidate.projectId === "" || !agent.projectId || candidate.projectId === agent.projectId)
  )?.didNotRun;
}
