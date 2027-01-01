/**
 * Sub-agent lifecycle and progress for `AgentEventBridge`. The handler emits
 * them with the agent's id, type and brief, so the roster and the transcript
 * never re-derive an agent from tool-call arguments.
 *
 * Each run is ONE transcript message: the start notice, carrying the run
 * record (`StoreMessage.subAgentRun`, `presentation/sub-agent-run.ts`) that
 * progress events update in place. The end notice stays a plain line for
 * clients that do not read the record. A resumed agent (the main agent
 * messaged it) opens a fresh run.
 */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type {
  ChildAddedAgentEvent,
  ChildFinishedAgentEvent,
  ChildProgressAgentEvent
} from "../events.js";
import { subAgentIconKey } from "../presentation/name-generator.js";
import { childDraftCallId } from "../design-page-draft.js";
import { closeSubAgentChat, openSubAgentChat, runningSubAgentChat } from "./sub-agent-chat.js";
import {
  applySubAgentProgress,
  createSubAgentRun,
  finishSubAgentRun
} from "../presentation/sub-agent-run.js";
import type {
  StepDesignDraft,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";

/** Head of the one transcript line that opens a sub-agent run. */
export const SUB_AGENT_STARTED_PREFIX = "▶ Sub-agent started:";

export function handleChildAddedEvent(
  bridge: AgentEventBridge,
  addedEvent: ChildAddedAgentEvent
): void {
  const name = addedEvent.childName || addedEvent.childId;
  const goal = addedEvent.goal?.replace(/\s+/g, " ").trim() ?? "";
  const agentType = addedEvent.agentType ?? "general";
  bridge.store.addSubAgent({
    id: addedEvent.childId,
    name,
    type: agentType,
    goal: goal || "(goal unavailable)",
    icon: subAgentIconKey(name),
    status: "running"
  });
  const brief = addedEvent.brief?.trim() || goal;
  openSubAgentChat(bridge, addedEvent.childId, brief);
  const goalSuffix = goal ? ` — ${goal.slice(0, 160)}` : "";
  bridge.store.applySubAgentRunNotice(
    `${SUB_AGENT_STARTED_PREFIX} ${name}${goalSuffix}`,
    createSubAgentRun({
      agentId: addedEvent.childId,
      name,
      agentType,
      ...(addedEvent.definition ? { definition: addedEvent.definition } : {}),
      title: goal,
      brief,
      ...(addedEvent.resumed ? { resumed: true } : {}),
      ...(addedEvent.spawnToolCallId ? { spawnToolCallId: addedEvent.spawnToolCallId } : {}),
      now: Date.now()
    })
  );
  if (addedEvent.spawnToolCallId) {
    bridge.linkSubAgentStep(addedEvent.spawnToolCallId, addedEvent.childId);
  }
}

/**
 * A child's streaming write feeds the session's one draft holder under its own
 * call id; the holder's answer rides the child's step. The holder throttles, so
 * most chunks end here without touching the store.
 */
function childDraftOf(
  bridge: AgentEventBridge,
  childId: string,
  progress: ChildProgressAgentEvent["progress"]
): StepDesignDraft | undefined {
  if (progress.kind !== "tool_streaming") return undefined;
  return bridge.designDraft?.observe(
    childDraftCallId(childId, progress.toolCallId),
    progress.toolName,
    progress.argumentsJson,
    progress.cwd
  );
}

export function handleChildProgressEvent(
  bridge: AgentEventBridge,
  progressEvent: ChildProgressAgentEvent
): void {
  const { childId, progress } = progressEvent;
  runningSubAgentChat(bridge.store, childId)?.apply(progress);
  const designDraft = childDraftOf(bridge, childId, progress);
  if (progress.kind === "tool_streaming" && !designDraft) return;
  const now = Date.now();
  let changed: SubAgentRunPresentation | undefined;
  bridge.store.updateSubAgentRun(childId, (run) => {
    const next = applySubAgentProgress(run, progress, now, designDraft);
    if (next !== run) changed = next;
    return next;
  });
  // What only the agent's own chat shows, such as streamed text, leaves the parent's state alone.
  if (!changed) return;
  if (changed.activity !== undefined) {
    bridge.store.updateSubAgentCurrentAction(childId, changed.activity);
  }
  if (bridge.designDraft) bridge.carryChildDrafts(childId, changed);
}

export function handleChildFinishedEvent(
  bridge: AgentEventBridge,
  finishedEvent: ChildFinishedAgentEvent
): void {
  // The agent stays on the roster: it can be resumed by a message.
  bridge.store.updateSubAgentStatus(
    finishedEvent.childId,
    finishedEvent.outcome === "failed" ? "error" : "completed"
  );
  bridge.store.updateSubAgentCurrentAction(finishedEvent.childId, undefined);
  const status =
    finishedEvent.outcome === "failed"
      ? "failed"
      : finishedEvent.outcome === "partial"
        ? "interrupted"
        : "completed";
  bridge.store.updateSubAgentRun(
    finishedEvent.childId,
    (run) => finishSubAgentRun(run, status, Date.now(), finishedEvent.report),
    closeSubAgentChat(bridge.store, finishedEvent.childId, status === "completed")
  );
  if (bridge.designDraft) bridge.carryChildDrafts(finishedEvent.childId, undefined);
  // No "✓ Sub-agent completed" line: the run record above carries the
  // status, and no client reads that text.
}
