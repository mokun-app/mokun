// Proofs for two behaviours the Agents page relies on: an agent's own model
// pick is what its run sends with, and "End run" (deny the parked ask, then
// cancel) resolves the ask and leaves the run with a recorded status.
import { AgentController, completePermissionAsk, enqueuePermissionAsk } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { mainPickOf } from "../wire-agent-controller-serving.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { harness, project, saveAgent, type Harness } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
});

/** A real controller around the run chat's store; no model call is ever made. */
function controllerFor(h: Harness, sessionId: string): AgentController {
  const { store } = h.scopes.get(sessionId)!;
  return new AgentController(store, {
    gateway: {} as never,
    selectionStore: {} as never,
    workspaceRoot: h.projectRoot,
    getWorkspaceSummary: () => "",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
}

/** Park an ask the way a tool call does; resolves with the user's verdict. */
function parkAsk(h: Harness, sessionId: string): Promise<unknown> {
  const { store } = h.scopes.get(sessionId)!;
  return new Promise((resolve) => {
    enqueuePermissionAsk(store, {
      entry: {
        toolCallId: "t1",
        toolName: "mcp_linear_list_issues",
        reason: "not granted",
        resolve
      }
    });
    h.activityListeners.forEach((listener) => listener());
  });
}

describe("per-agent model", () => {
  it("sends the instruction with the agent's pick, which is the pick the controller serves", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { model: { provider: "lmstudio", id: "qwen-test" } });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    await vi.waitFor(() => expect(h.sentPicks.get("run-1")).toBeDefined());

    expect(h.sentPicks.get("run-1")).toEqual({ provider: "lmstudio", model: "qwen-test" });
    expect(mainPickOf(h.ctx, h.scopes.get("run-1")!.store)).toEqual({
      provider: "lmstudio",
      model: "qwen-test"
    });
  });

  it("leaves the chat's own pick alone for an agent without a model", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project");
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    await vi.waitFor(() => expect(h.sentPicks.get("run-1")).toBeDefined());
    const fresh = h.scopes.get("run-1")!.store.getState();
    expect(h.sentPicks.get("run-1")).toEqual({
      provider: fresh.activeProvider,
      model: fresh.activeModel
    });
  });
});

describe("End run", () => {
  async function waitingRun() {
    const h = await harness();
    const entry = saveAgent(h, "project", {
      triggers: [{ kind: "schedule", every: "day", at: "08:00" }]
    });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const verdict = parkAsk(h, "run-1");
    const hub = agentRunHub(h.ctx);
    expect(hub.ledger.get("run-1")?.status).toBe("waiting");
    expect(hub.status().waiting).toHaveLength(1);
    return { h, hub, verdict, controller: controllerFor(h, "run-1") };
  }

  it("denying the ask and cancelling resolves it as a denial and records the run cancelled", async () => {
    const { h, hub, verdict, controller } = await waitingRun();
    const { store } = h.scopes.get("run-1")!;

    completePermissionAsk(store, false);
    controller.cancel();
    h.activityListeners.forEach((listener) => listener());

    await expect(verdict).resolves.toMatchObject({ allowed: false });
    expect(store.getState().pendingPermission).toBeUndefined();
    expect(hub.ledger.get("run-1")).toMatchObject({
      status: "cancelled",
      endedAt: expect.any(Number)
    });
    expect(hub.status().waiting).toEqual([]);
    expect(hub.status().unreadCount).toBe(0);
  });

  it("a cancel alone also releases the parked ask", async () => {
    const { h, hub, verdict, controller } = await waitingRun();
    controller.cancel();
    h.activityListeners.forEach((listener) => listener());

    await expect(verdict).resolves.toMatchObject({ allowed: false, code: "cancelled" });
    expect(hub.ledger.get("run-1")?.status).toBe("cancelled");
  });
});
