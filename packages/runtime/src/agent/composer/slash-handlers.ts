import type { OrchestratorStatus } from "../orchestrator/types.js";
import type { AgentControllerDeps } from "../controller/agent-controller.js";
import { type ParsedComposerAction } from "../composer-command-catalog.js";
import { type AgentStore } from "../store/agent-store.js";
import {
  runUserInitiatedCompaction,
  type UserCompactionHost
} from "../orchestrator/user-compaction.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface SlashCommandHost {
  getSessionOrchestrator(): (UserCompactionHost & { status: OrchestratorStatus }) | null;
  /**
   * An idle conversation with no live orchestrator (cold start, session switch):
   * an orchestrator seeded from the stored messages and kept as the session's
   * history owner, or null when the conversation has none.
   */
  seedColdOrchestrator?(): (UserCompactionHost & { status: OrchestratorStatus }) | null;
}

/** System slash actions. Intent commands (/planner, /review, …) are handled separately. */
export async function handleSlashCommand(
  parsed: ParsedComposerAction,
  deps: Pick<AgentControllerDeps, "skillService" | "hookRunner">,
  store: AgentStore,
  host?: SlashCommandHost
): Promise<boolean> {
  if (parsed.type === "clear") {
    deps.skillService?.clearSessionSkills();
    deps.hookRunner?.starts.noteCleared();
    store.setState((prev) => ({
      ...prev,
      messages: prev.messages.filter((m) => m.role === "system"),
      activeSkills: undefined
    }));
    return true;
  }

  if (parsed.type !== "compact") return false;

  const generating = store.getState().generating;
  const orchestrator =
    host?.getSessionOrchestrator() ??
    (generating ? null : (host?.seedColdOrchestrator?.() ?? null));
  if (!orchestrator) {
    store.applyNotice(generating ? "compaction_busy" : "compaction_no_history", {}, "control");
    return true;
  }

  if (orchestrator.status === "running" || orchestrator.status === "thinking") {
    store.applyNotice("compaction_busy", {}, "control");
    return true;
  }

  try {
    const outcome = await runUserInitiatedCompaction(orchestrator);
    store.applyNotice("compaction_done", { compacted: outcome.compacted }, "control");
  } catch (error) {
    store.applyNotice("compaction_failed", { error: unknownErrorMessage(error) }, "control");
  } finally {
    if (!generating) settleOutOfTurnActivity(store);
  }
  return true;
}

/**
 * `/compact` runs outside any turn, but its bridge call and compaction events
 * mark the session generating the way a turn does; no turn end follows to
 * clear that, so the command that started the work settles it.
 */
function settleOutOfTurnActivity(store: AgentStore): void {
  store.setState((prev) => ({
    ...prev,
    isLoading: false,
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined
  }));
}
