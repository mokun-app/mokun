/**
 * Restore-time run record for sub-agents stored as plain system lines: the
 * start line, `▸ [name]:` progress lines and the end line. The lines are the
 * runtime's own fixed format, matched by literal prefix; everything after a
 * prefix is data. Consumed progress and end lines become `audience: "control"`
 * (the record shows them), and no line is deleted or reworded.
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import type {
  SubAgentRunPresentation,
  SubAgentRunStatus
} from "../../contracts/presentation-types.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { truncateWithin } from "../../utils/text-utils.js";
import { ACTIVITY_MAX_CHARS } from "./live-step-fields.js";
import { applySubAgentProgress, createSubAgentRun, finishSubAgentRun } from "./sub-agent-run.js";

type EndStatus = Exclude<SubAgentRunStatus, "running">;
type LifecycleKind = "started" | EndStatus;

type LegacyLine =
  | { kind: "started"; name: string; goal: string }
  | { kind: "ended"; name: string; status: EndStatus }
  | { kind: "tool"; name: string; toolName: string; detail?: string }
  | { kind: "prose"; name?: undefined };

/** Order matters: the bare `▶ Sub-agent ` head is the fallback of the `started:` one. */
const LIFECYCLE_PREFIXES: ReadonlyArray<readonly [string, LifecycleKind]> = [
  ["▶ Sub-agent started:", "started"],
  ["✓ Sub-agent completed:", "completed"],
  ["✗ Sub-agent failed:", "failed"],
  ["⚠ Sub-agent interrupted:", "interrupted"],
  ["▶ Sub-agent ", "started"]
];

/**
 * `tool`, `tool…` or `tool(detail)`; a tool name is lower snake case with at least one
 * underscore, the detail runs from the first `(` to the closing one at the end.
 */
const TOOL_CALL = /^([a-z][a-z0-9]+(?:_[a-z0-9]+)+)(?:…|\(([\s\S]*)\))?$/;

/** `[name]…`, `name — goal` or `name`. */
function namedSubject(body: string): { name: string; goal: string } {
  const close = body.startsWith("[") ? body.indexOf("]") : -1;
  if (close > 0) return { name: body.slice(1, close).trim(), goal: "" };
  const [name = "", ...goal] = body.split(" — ");
  return { name: name.trim(), goal: goal.join(" — ").trim() };
}

function lifecycleLine(text: string): LegacyLine | null {
  const trimmed = text.trim();
  const match = LIFECYCLE_PREFIXES.find(([prefix]) => trimmed.startsWith(prefix));
  if (!match) return null;
  const [prefix, kind] = match;
  const { name, goal } = namedSubject(trimmed.slice(prefix.length).trim());
  if (!name) return null;
  return kind === "started" ? { kind, name, goal } : { kind: "ended", name, status: kind };
}

/** The call a progress line names; anything else is the agent's prose. */
function toolCall(content: string): { toolName: string; detail?: string } | null {
  const match = TOOL_CALL.exec(content);
  if (!match) return null;
  const toolName = match[1]!;
  const detail = match[2]?.trim();
  return detail ? { toolName, detail } : { toolName };
}

function progressLine(text: string): LegacyLine | null {
  if (!text.startsWith("▸ [")) return null;
  const close = text.indexOf("]");
  if (close <= 3 || !text.slice(close + 1).startsWith(": ")) return null;
  const call = toolCall(text.slice(close + 3).trim());
  return call ? { kind: "tool", name: text.slice(3, close), ...call } : { kind: "prose" };
}

/** The legacy line a stored row is, unless it already has a record or is consumed. */
function legacyLine(message: StoreMessage): LegacyLine | null {
  if (message.role !== "system" || message.subAgentRun || message.audience === "control") {
    return null;
  }
  return progressLine(message.text) ?? lifecycleLine(message.text);
}

/** Whether a paged read holding this row needs the whole transcript to build its run. */
export function isLegacySubAgentRow(message: StoreMessage): boolean {
  const line = legacyLine(message);
  return line !== null && line.kind !== "prose";
}

/** The arguments JSON the tool's presentation reads the line's one detail from. */
function argumentsFor(toolName: string, detail: string | undefined): string {
  if (!detail) return "{}";
  const parameters = BUILTIN_TOOLS.find((tool) => tool.function.name === toolName)?.function
    .parameters as
    { required?: string[]; properties?: Record<string, { type?: unknown }> } | undefined;
  const first = parameters?.required?.[0];
  const key = first && parameters?.properties?.[first]?.type === "string" ? first : "path";
  return JSON.stringify({ [key]: detail });
}

interface OpenRun {
  start: { index: number; message: StoreMessage };
  name: string;
  goal: string;
  steps: { row: StoreMessage; toolName: string; detail?: string }[];
}

function runRecord(
  open: OpenRun,
  status: EndStatus,
  endedAt: number | undefined
): SubAgentRunPresentation {
  const goal = truncateWithin(open.goal, ACTIVITY_MAX_CHARS);
  const startedAt = open.start.message.createdAt;
  let run = createSubAgentRun({
    agentId: `legacy_${open.start.message.id}`,
    name: open.name,
    agentType: "general",
    title: goal,
    brief: goal,
    now: startedAt
  });
  for (const { row, toolName, detail } of open.steps) {
    const call = { toolCallId: row.id, toolName, argumentsJson: argumentsFor(toolName, detail) };
    run = applySubAgentProgress(run, { kind: "tool_started", ...call }, row.createdAt);
    run = applySubAgentProgress(
      run,
      { kind: "tool_finished", ...call, failed: false },
      row.createdAt
    );
  }
  const lastSeen = open.steps.at(-1)?.row.createdAt ?? startedAt;
  return finishSubAgentRun(run, status, endedAt ?? lastSeen);
}

interface Claims {
  open: Map<string, OpenRun>;
  records: Map<number, SubAgentRunPresentation>;
  consumed: Set<number>;
}

/** Close the run of `key` with its end line, or as interrupted when it has none. */
function closeRun(claims: Claims, key: string, end?: { status: EndStatus; at: number }): void {
  const run = claims.open.get(key);
  if (!run) return;
  claims.open.delete(key);
  claims.records.set(run.start.index, runRecord(run, end?.status ?? "interrupted", end?.at));
}

const runKey = (name: string): string => name.trim().toLowerCase();

/** A row belongs to the open run of its name: after its start, before its first end line. */
function claimRow(claims: Claims, message: StoreMessage, index: number): void {
  if (message.role === "system" && message.subAgentRun) {
    closeRun(claims, runKey(message.subAgentRun.name));
    return;
  }
  const line = legacyLine(message);
  if (!line || line.kind === "prose") return;
  const key = runKey(line.name);
  if (line.kind === "started") {
    closeRun(claims, key);
    claims.open.set(key, {
      start: { index, message },
      name: line.name,
      goal: line.goal,
      steps: []
    });
    return;
  }
  const run = claims.open.get(key);
  if (!run) return;
  claims.consumed.add(index);
  if (line.kind === "tool") {
    run.steps.push({
      row: message,
      toolName: line.toolName,
      ...(line.detail ? { detail: line.detail } : {})
    });
  } else {
    closeRun(claims, key, { status: line.status, at: message.createdAt });
  }
}

/** Put a run record on every legacy start line; rows with a record are never touched. */
export function backfillLegacySubAgentRuns(messages: StoreMessage[]): StoreMessage[] {
  const claims: Claims = { open: new Map(), records: new Map(), consumed: new Set() };
  messages.forEach((message, index) => claimRow(claims, message, index));
  for (const key of [...claims.open.keys()]) closeRun(claims, key);
  if (claims.records.size === 0) return messages;
  return messages.map((message, index) => {
    const record = claims.records.get(index);
    if (record) return { ...message, subAgentRun: record };
    return claims.consumed.has(index) ? { ...message, audience: "control" as const } : message;
  });
}
