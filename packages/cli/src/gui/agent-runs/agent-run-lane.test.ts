import { AgentStore, resolveModelServingSlots } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { generatingChatCount } from "./agent-run-lane.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { harness, project, saveAgent, type Harness } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true })),
  getProviderConnectionInfo: vi.fn((settings: { provider?: string }) => ({
    baseUrl:
      settings.provider === "hosted" ? "https://llm.example.org/v1" : "http://127.0.0.1:8080/v1",
    apiKey: ""
  })),
  resolveModelServingSlots: vi.fn()
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

const single = { locality: "local", slots: 1 } as const;

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(resolveModelServingSlots).mockReset();
  vi.mocked(resolveModelServingSlots).mockResolvedValue(single);
});

const daily = [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }];

async function twoAgents(h: Harness, model?: { provider: string; id: string }) {
  const extra = { triggers: daily, ...(model ? { model } : {}) };
  const alpha = saveAgent(h, "project", { name: "alpha", ...extra });
  const beta = saveAgent(h, "project", { name: "beta", ...extra });
  const start = (entry: typeof alpha, kind: "schedule" | "folder" | "mention" = "schedule") =>
    startAgentRun(h.ctx, { entry, project: project(h), kind });
  return { alpha, beta, start };
}

describe("start lane of a model endpoint", () => {
  it("lets two agents due together on one single-slot endpoint run one after the other", async () => {
    const h = await harness();
    const { alpha, beta, start } = await twoAgents(h);
    const first = await start(alpha);
    const second = await start(beta);
    expect(first.status).toBe("started");
    expect(second).toMatchObject({ status: "deferred", reason: "lane_busy" });
    // The due occurrence is the record: the launcher leaves nothing behind.
    expect(agentRunHub(h.ctx).ledger.runsOf(h.projectRoot, "beta")).toEqual([]);

    agentRunHub(h.ctx).ledger.update("run-1", { status: "completed", endedAt: 5 });
    expect((await start(beta)).status).toBe("started");
  });

  it("serializes two starts racing through the preflight, first come first served", async () => {
    const h = await harness();
    const { alpha, beta, start } = await twoAgents(h);
    const [a, b] = await Promise.all([start(alpha), start(beta, "folder")]);
    expect([a.status, b.status]).toEqual(["started", "deferred"]);
  });

  it("defers while a chat on that endpoint generates and starts once it stopped", async () => {
    const h = await harness();
    const { alpha, start } = await twoAgents(h);
    const store = new AgentStore({ sessionId: "chat-1" });
    store.setState((prev) => ({ ...prev, generating: true, activeProvider: "local" }));
    h.scopes.set("chat-1", { store, sendComposer: vi.fn(), enqueued: [] });

    expect(await start(alpha)).toMatchObject({ status: "deferred", reason: "lane_busy" });
    expect(generatingChatCount(h.ctx, agentRunHub(h.ctx).ledger)).toBe(1);
    store.setState((prev) => ({ ...prev, generating: false }));
    expect(generatingChatCount(h.ctx, agentRunHub(h.ctx).ledger)).toBe(0);
    expect((await start(alpha)).status).toBe("started");
  });

  it("never gates a remote or multi-slot endpoint", async () => {
    const h = await harness();
    vi.mocked(resolveModelServingSlots).mockResolvedValue({ locality: "remote", slots: null });
    const hosted = await twoAgents(h, { provider: "hosted", id: "m" });
    expect((await hosted.start(hosted.alpha)).status).toBe("started");
    expect((await hosted.start(hosted.beta)).status).toBe("started");

    vi.mocked(resolveModelServingSlots).mockResolvedValue({ locality: "local", slots: 4 });
    const wide = saveAgent(h, "project", { name: "gamma", triggers: daily });
    expect(
      (await startAgentRun(h.ctx, { entry: wide, project: project(h), kind: "schedule" })).status
    ).toBe("started");
  });

  it("does not hold back an agent on another endpoint", async () => {
    const h = await harness();
    const { alpha, start } = await twoAgents(h);
    await start(alpha);
    const other = saveAgent(h, "project", {
      name: "delta",
      triggers: daily,
      model: { provider: "hosted", id: "m" }
    });
    expect((await start(other)).status).toBe("started");
  });

  it("never defers a start the user makes, nor a script", async () => {
    const h = await harness();
    const { alpha, beta, start } = await twoAgents(h);
    await start(alpha);
    expect((await start(beta, "mention")).status).toBe("started");
    const script = saveAgent(h, "project", {
      name: "gamma",
      mode: "script",
      script: "echo hi",
      grants: ["Bash(echo hi)"],
      triggers: daily
    });
    vi.mocked(resolveModelServingSlots).mockClear();
    expect((await start(script)).status).toBe("started");
    expect(resolveModelServingSlots).not.toHaveBeenCalled();
  });
});
