import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "../controller/agent-controller.js";
import { handleSlashCommand, type SlashCommandHost } from "./slash-handlers.js";
import { runUserInitiatedCompaction } from "../orchestrator/user-compaction.js";

vi.mock("../orchestrator/user-compaction.js", () => ({
  runUserInitiatedCompaction: vi.fn()
}));

const compaction = vi.mocked(runUserInitiatedCompaction);

function hostWithIdleOrchestrator(): SlashCommandHost {
  const orchestrator = { status: "idle" } as unknown as ReturnType<
    SlashCommandHost["getSessionOrchestrator"]
  >;
  return { getSessionOrchestrator: () => orchestrator };
}

/** What the event bridge does while a compaction's bridge call runs. */
function markBusyLikeTheBridge(store: AgentStore): void {
  store.setCompactingActivity(true);
  store.setState((prev) => ({ ...prev, generating: true, generationPhase: "working" }));
  store.setCompactingActivity(false);
}

const compact = (store: AgentStore) =>
  handleSlashCommand(
    { type: "compact" },
    {} as AgentControllerDeps,
    store,
    hostWithIdleOrchestrator()
  );

afterEach(() => {
  compaction.mockReset();
});

describe("/compact outside a turn", () => {
  it("leaves the session idle once the compaction is done", async () => {
    const store = new AgentStore({ sessionId: "s1", messages: [] });
    compaction.mockImplementation(async () => {
      markBusyLikeTheBridge(store);
      return { compacted: true } as Awaited<ReturnType<typeof runUserInitiatedCompaction>>;
    });

    await compact(store);

    expect(store.getState().generating).toBe(false);
    expect(store.getState().generationPhase).toBe("idle");
    expect(store.getState().isLoading).toBe(false);
  });

  it("leaves the session idle when the compaction fails", async () => {
    const store = new AgentStore({ sessionId: "s2", messages: [] });
    compaction.mockImplementation(async () => {
      markBusyLikeTheBridge(store);
      throw new Error("provider unavailable");
    });

    await compact(store);

    expect(store.getState().generating).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toContain("provider unavailable");
  });

  it("does not end a generating state it did not start", async () => {
    const store = new AgentStore({ sessionId: "s3", messages: [], generating: true });
    compaction.mockResolvedValue({ compacted: false } as Awaited<
      ReturnType<typeof runUserInitiatedCompaction>
    >);

    await compact(store);

    expect(store.getState().generating).toBe(true);
  });
});
