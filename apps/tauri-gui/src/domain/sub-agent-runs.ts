/**
 * Every sub-agent of a session as one list: the run records on the transcript's
 * start notices, the live roster for what has not reached the transcript, (the final report rides the run record). The inspector's
 * Agents tab, the chat Overview and the desk pet's cups all read this one
 * projection; the transcript row uses `buildSubAgentRowModel` directly.
 */

import { readCachedChatMessage, type ChatMessage } from "./presentation.js";
import { isRecord } from "./is-record.js";
import {
  buildSubAgentRowModel,
  findSubAgent,
  subAgentGoalPreview,
  type SubAgentBlockStatus,
  type SubAgentRowModel,
  type SubAgentView
} from "./sub-agents.js";
import { uiText } from "../i18n/ui-text.js";

export interface SubAgentRun {
  agentId: string;
  name: string;
  icon: string | undefined;
  model: SubAgentRowModel;
  roster: SubAgentView | undefined;
  /** Order of the notice (or tool row) that started the run; sorts the list. */
  order: number;
}

export function isSubAgentRunning(run: { model: { status: SubAgentBlockStatus } }): boolean {
  return run.model.status === "running";
}

/** The agent file it runs as, else the built-in kind. Swift twin: `SubAgentRunDisplay.typeLabel`. */
export function subAgentTypeLabel(
  model: Pick<SubAgentRowModel, "agentType" | "definition">
): string | null {
  if (model.definition) return model.definition;
  if (!model.agentType) return null;
  return model.agentType === "explore"
    ? uiText("chat.subAgent.explore")
    : uiText("chat.subAgent.general");
}

function rosterStatus(agent: SubAgentView): SubAgentBlockStatus {
  if (agent.status === "completed") return "completed";
  if (agent.status === "error") return "failed";
  return "running";
}

function rosterOnlyModel(agent: SubAgentView, now: number): SubAgentRowModel {
  const status = rosterStatus(agent);
  const running = status === "running";
  return {
    agentId: agent.id,
    icon: agent.icon,
    report: null,
    title: subAgentGoalPreview(agent.goal) || agent.name,
    brief: agent.goal,
    agentType: agent.type,
    status,
    activityLine: running
      ? subAgentGoalPreview(agent.currentAction ?? "") || uiText("subAgents.starting")
      : null,
    rail: [],
    omittedSteps: 0,
    pendingLabel: null,
    startedAt: now,
    endedAt: running ? null : now,
    tokens: null
  };
}

/** The messages that carry a run record, in wire order; other rows are never parsed. */
export function readRunStarts(messages: unknown): ChatMessage[] {
  const starts: ChatMessage[] = [];
  if (!Array.isArray(messages)) return starts;
  for (const raw of messages) {
    if (!isRecord(raw) || raw.subAgentRun === undefined) continue;
    const row = readCachedChatMessage(raw);
    if (row?.subAgentRun) starts.push(row);
  }
  return starts;
}

/**
 * A run that names its spawning tool call is drawn by that call's rail row
 * only; records without it (older sessions) keep the standalone transcript row.
 */
export function isRunAnchoredInRail(record: { spawnToolCallId?: string } | undefined): boolean {
  return Boolean(record?.spawnToolCallId);
}

/**
 * The run record a rail `agent` row shows: the latest one spawned by one of the
 * row's tool calls, else the latest of that agent (a record can lag its spawn
 * step by a moment, and an older record may lack the call id).
 */
export function resolveRailRun(
  starts: readonly ChatMessage[],
  toolCallIds: readonly string[],
  agentId: string | undefined
): ChatMessage | undefined {
  const calls = new Set(toolCallIds);
  let byAgent: ChatMessage | undefined;
  let byCall: ChatMessage | undefined;
  for (const start of starts) {
    const record = start.subAgentRun;
    if (!record) continue;
    if (record.spawnToolCallId && calls.has(record.spawnToolCallId)) byCall = start;
    if (agentId !== undefined && record.agentId === agentId) byAgent = start;
  }
  return byCall ?? byAgent;
}

/**
 * Runs in start order, one per agent (a resumed agent shows its latest run).
 * `messages` is the raw wire list; only rows that carry a run record are parsed.
 */
export function collectSubAgentRuns(
  messages: unknown,
  roster: ReadonlyArray<SubAgentView>,
  now: number
): SubAgentRun[] {
  const starts = readRunStarts(messages);
  const byAgent = new Map<string, SubAgentRun>();
  for (const start of starts) {
    const record = start.subAgentRun;
    if (!record) continue;
    const agent =
      roster.find((entry) => entry.id === record.agentId) ?? findSubAgent(record.name, [...roster]);
    const model = buildSubAgentRowModel(record, agent);
    byAgent.set(record.agentId, {
      agentId: record.agentId,
      name: record.name,
      icon: model.icon,
      model,
      roster: agent,
      order: start.order
    });
  }

  const known = new Set(byAgent.keys());
  const names = new Set([...byAgent.values()].map((run) => run.name.trim().toLowerCase()));
  roster.forEach((agent, index) => {
    if (known.has(agent.id) || names.has(agent.name.trim().toLowerCase())) return;
    byAgent.set(agent.id, {
      agentId: agent.id,
      name: agent.name,
      icon: agent.icon,
      model: rosterOnlyModel(agent, now),
      roster: agent,
      order: Number.MAX_SAFE_INTEGER - roster.length + index
    });
  });

  return [...byAgent.values()].sort((a, b) => a.order - b.order);
}
