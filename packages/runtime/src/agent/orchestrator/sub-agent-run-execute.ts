/**
 * One sub-agent run from its place in the endpoint's lane to its result: wait
 * for a slot, drive the session, release the slot.
 */

import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import { endpointDecodeWidth, servingEndpointKey } from "../../provider/serving-slots.js";
import { runSubAgentSession } from "../sub-agent/sub-agent-executor.js";
import { cancelMarker } from "../sub-agent/sub-agent-user-stop.js";
import type { SubAgentMergeTarget } from "../sub-agent/sub-agent-worktree-merge.js";
import type { SubAgentEventHandler, SubAgentRunResult } from "../sub-agent/types.js";
import type { ProjectHookRunner } from "../hooks/project-hooks.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { driveSubAgentRun, SubAgentRunFailure } from "./sub-agent-run-drive.js";
import type { SubAgentEntry } from "./sub-agent-run-lifecycle.js";
import { RunSlots } from "./sub-agent-run-slots.js";

/**
 * Sub-agent runs a hosted endpoint is sent at once; a local server is lowered
 * to the slots it reports (`endpointDecodeWidth`).
 * @provenance design
 */
export const HOSTED_SUB_AGENT_WIDTH = 4;

/** One lane per serving endpoint (`""` when the gateway names none): runs on different servers never wait on each other. */
export type RunLanes = Map<string, RunSlots>;

/** What a run reads from the orchestrator that owns it. */
export interface SubAgentRunHost {
  lanes: RunLanes;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  workspaceRoot: string;
  sessionKey: string;
  hookRunner: Pick<ProjectHookRunner, "preToolUse" | "discard" | "run"> | undefined;
  worktreeMerge: SubAgentMergeTarget | undefined;
}

/** The slot's release; null when the run was cancelled while it waited (no slot is held then). */
async function acquireRunSlot(
  lanes: RunLanes,
  gateway: ProviderGateway | OpenAICompatibleGateway,
  entry: SubAgentEntry,
  signal: AbortSignal
): Promise<(() => void) | null> {
  const url = gateway.getEndpointUrl?.() ?? "";
  const key = url ? servingEndpointKey(url) : "";
  let lane = lanes.get(key);
  if (!lane) {
    lane = new RunSlots();
    lanes.set(key, lane);
  }
  const slots = lane;
  const limit = await endpointDecodeWidth(HOSTED_SUB_AGENT_WIDTH, gateway);
  const ahead = slots.runsAhead(limit);
  if (ahead > 0) entry.queuedBehind = ahead;
  else delete entry.queuedBehind;
  return (await slots.acquire(limit, signal)) ? () => slots.release() : null;
}

/** Wait for a slot, drive the session to its result, release the slot. */
export async function executeSubAgentRun(
  host: SubAgentRunHost,
  entry: SubAgentEntry,
  signal: AbortSignal,
  onProgress: SubAgentEventHandler,
  detachParentAbort: () => void
): Promise<{ result: SubAgentRunResult; written: Set<string> }> {
  const { state } = entry.session;
  let releaseSlot: (() => void) | null = null;
  try {
    releaseSlot = await acquireRunSlot(host.lanes, host.gateway, entry, signal);
    if (!releaseSlot) {
      return {
        result: {
          output: `${cancelMarker(signal)} before it started`,
          finalMessage: "",
          completedNaturally: false,
          stoppedBy: "cancelled",
          filesWritten: []
        },
        written: new Set<string>()
      };
    }
    return await driveSubAgentRun({
      session: entry.session,
      run: () => runSubAgentSession(entry.session, onProgress),
      onProgress,
      worker: { id: state.id, name: state.name },
      abortSignal: signal,
      runSignal: entry.runSignal,
      workspaceRoot: host.workspaceRoot,
      sessionKey: host.sessionKey,
      hookRunner: host.hookRunner,
      // A writing agent works in its own worktree; explore agents never write.
      worktreeMerge: state.type === "general" ? host.worktreeMerge : undefined
    });
  } catch (error) {
    // The session loop maps provider failures itself; this is the last
    // line so a background run can never reject unobserved.
    const msg = unknownErrorMessage(error);
    const merged = error instanceof SubAgentRunFailure ? error : undefined;
    const mergeNote = merged?.mergeNote ? `\n${merged.mergeNote}` : "";
    return {
      result: {
        output: `<error>\nSubagent ${state.name} failed: ${msg}\n</error>${mergeNote}`,
        finalMessage: "",
        completedNaturally: false,
        stoppedBy: "error",
        filesWritten: merged?.applied ?? []
      },
      written: new Set<string>(merged?.applied)
    };
  } finally {
    releaseSlot?.();
    detachParentAbort();
  }
}
