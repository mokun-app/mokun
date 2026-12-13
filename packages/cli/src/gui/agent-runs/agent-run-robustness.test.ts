import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { AgentCatalogWatch } from "./agent-catalog-watch.js";
import { dryRunOf, endDryRun, setDryRun } from "./agent-dry-run-state.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";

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

const daily = [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }];

describe("agentsStatus waiting entries", () => {
  it("carry the pending ask's toolCallId as askId", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: daily });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const hub = agentRunHub(h.ctx);
    const { store } = h.scopes.get("run-1")!;
    store.setState((prev) => ({
      ...prev,
      pendingPermission: {
        toolCallId: "call-7",
        toolName: "web_fetch",
        reason: "needs the network"
      } as never
    }));
    hub.ledger.update("run-1", { status: "waiting" });
    hub.rescanStatus();
    expect(hub.status().waiting).toMatchObject([{ sessionId: "run-1", askId: "call-7" }]);
  });
});

describe("run settling", () => {
  it("settles a run whose chat is gone on the sweep", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: daily });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const hub = agentRunHub(h.ctx);
    const scope = h.scopes.get("run-1")!;
    (h.ctx.sessionHost as unknown as { get: (id: string) => unknown }).get = (id) =>
      id === "run-1" && !h.gone.has(id) ? { sessionId: id, store: scope.store } : undefined;
    await hub.sweepOrphans();
    expect(hub.ledger.get("run-1")?.status).toBe("running");
    h.gone.add("run-1");
    await hub.sweepOrphans();
    expect(hub.ledger.get("run-1")).toMatchObject({ status: "cancelled", error: "chat_deleted" });
  });
});

describe("persistent run chats", () => {
  it("a run waiting behind a busy turn is tracked by its own queue item", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", triggers: daily });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const scope = h.scopes.get("run-1")!;
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    const again = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(again).toMatchObject({ status: "started", sessionId: "run-1" });
    expect(scope.enqueued).toHaveLength(1);
    expect(agentRunHub(h.ctx).ledger.get("run-1")?.queuedItemId).toEqual(expect.any(String));
  });

  it("drops the settle listener when the queued item is removed", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", triggers: daily });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const scope = h.scopes.get("run-1")!;
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(scope.settledListeners?.count).toBe(1);
    scope.itemPhase = "gone";
    scope.store.setState((prev) => ({ ...prev, composerQueue: [] }));
    expect(scope.settledListeners?.count).toBe(0);
  });

  it("a user-started run clears the grants an earlier unattended run left on the chat", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", {
      session: "same",
      grants: ["Read"],
      triggers: daily
    });
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    expect(set.mock.calls.at(-1)?.[1]).toHaveLength(1);
    h.scopes.get("run-1")!.store.setState((prev) => ({ ...prev, generating: false }));
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(set.mock.calls.at(-1)).toEqual(["run-1", []]);
  });
});

describe("a start that queues behind a running turn", () => {
  it("leaves the turn in front its powers and takes its own when its turn begins", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", grants: ["Read"], triggers: daily });
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const scope = h.scopes.get("run-1")!;
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    const before = set.mock.calls.length;

    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(set.mock.calls).toHaveLength(before);
    expect(scope.beginListeners).toHaveLength(1);

    const itemId = agentRunHub(h.ctx).ledger.get("run-1")!.queuedItemId!;
    scope.beginListeners![0]!(itemId);
    expect(set.mock.calls.at(-1)).toEqual(["run-1", []]);
    expect(scope.beginListeners).toHaveLength(0);
  });

  it("an unattended start behind a user's turn gets its grants only at its turn", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", grants: ["Read"], triggers: daily });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const scope = h.scopes.get("run-1")!;
    // The run is over; the user keeps chatting in its chat.
    agentRunHub(h.ctx).ledger.update("run-1", { status: "completed", endedAt: 2 });
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    // The first run's own wrap-up (it clears its powers) lands before the start under test.
    await new Promise((resolve) => setTimeout(resolve, 0));
    set.mockClear();

    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    expect(set).not.toHaveBeenCalled();
    scope.beginListeners![0]!(agentRunHub(h.ctx).ledger.get("run-1")!.queuedItemId!);
    expect(set.mock.calls.at(-1)?.[1]).toHaveLength(1);
  });
});

describe("small owners", () => {
  it("a new agent folder (new chat project) counts as a catalog change", () => {
    let dirs = ["/a/.mokun/agents"];
    const watch = new AgentCatalogWatch({
      dirs: () => dirs,
      onChange: () => {},
      feedFor: () => ({ onSettled: () => () => {} })
    });
    expect(watch.sync()).toBe(true);
    expect(watch.sync()).toBe(false);
    dirs = [...dirs, "/b/.mokun/agents"];
    expect(watch.sync()).toBe(true);
  });

  it("ends a dry run's state explicitly", () => {
    const ctx = {};
    setDryRun(ctx, "s", {} as never);
    expect(dryRunOf(ctx, "s")).toBeDefined();
    endDryRun(ctx, "s");
    expect(dryRunOf(ctx, "s")).toBeUndefined();
  });
});
