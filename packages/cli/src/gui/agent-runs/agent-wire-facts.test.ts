import { AgentRunLedger } from "./agent-run-ledger.js";
import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { agentRunHub } from "./agent-run-hub.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { runWire } from "./agent-run-wire.js";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

beforeEach(() => vi.mocked(openBackgroundSession).mockReset());

const daily = [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }];
const base = { agent: "morning", projectRoot: "/p", trigger: "schedule" as const };

describe("run wire facts", () => {
  it("says whether a record has a chat, whatever its id looks like", () => {
    const run = { ...base, sessionId: "s1", startedAt: 1, status: "completed" as const };
    expect(runWire(run).hasChat).toBe(true);
    expect(runWire({ ...run, status: "skipped", sessionId: "skipped:/p:morning:1" }).hasChat).toBe(
      false
    );
    expect(runWire({ ...run, status: "blocked", sessionId: "blocked:/p:morning:1" }).hasChat).toBe(
      false
    );
  });
});

describe("agent rows", () => {
  it("carry the latest occurrence that did not run, the script verdict and the notify mode", async () => {
    const h = await harness();
    saveAgent(h, "project", {
      triggers: daily,
      mode: "script",
      script: "echo hi",
      grants: ["Bash(echo hi)"]
    });
    const hub = agentRunHub(h.ctx);
    hub.ledger.recordSkipped({
      projectRoot: h.projectRoot,
      agent: "morning",
      trigger: "schedule",
      scheduledFor: "2026-11-09T08:00:00.000Z",
      reason: "missed:model_unreachable:lan"
    });
    const host = createAgentsHost(h.ctx);
    const row = (await host.listAgents({ projectId: "proj-a" })).agents![0]!;
    expect(row.didNotRun).toEqual({
      code: "model_unreachable",
      subject: "lan",
      at: Date.parse("2026-11-09T08:00:00.000Z")
    });
    expect(row.scriptGranted).toBe(true);
    expect(hub.status().agents[0]).toMatchObject({
      notifyMode: "when_result",
      didNotRun: { code: "model_unreachable", subject: "lan" }
    });
  });

  it("drop the note once a run started after it, and flag an ungranted script", async () => {
    const h = await harness();
    saveAgent(h, "project", {
      triggers: daily,
      mode: "script",
      script: "echo hi",
      grants: ["Read"]
    });
    const hub = agentRunHub(h.ctx);
    hub.ledger.recordSkipped({
      projectRoot: h.projectRoot,
      agent: "morning",
      trigger: "schedule",
      reason: "missed",
      now: 10
    });
    hub.ledger.start({
      ...base,
      projectRoot: h.projectRoot,
      sessionId: "r1",
      startedAt: 20,
      status: "completed",
      endedAt: 30
    });
    const row = (await createAgentsHost(h.ctx).listAgents({ projectId: "proj-a" })).agents![0]!;
    expect(row.didNotRun).toBeUndefined();
    expect(row.scriptGranted).toBe(false);
  });
});

describe("agentsStatus recentEnds", () => {
  it("lists settled unattended runs newest first with the runtime's notification verdict", async () => {
    const h = await harness();
    saveAgent(h, "project", { triggers: daily });
    const hub = agentRunHub(h.ctx);
    const run = (id: string, extra: object) =>
      hub.ledger.start({
        ...base,
        projectRoot: h.projectRoot,
        sessionId: id,
        startedAt: 1,
        status: "completed",
        endedAt: 5,
        notifyMode: "when_result",
        ...extra
      });
    run("quiet", { endedAt: 5, quiet: true });
    run("loud", { endedAt: 9 });
    run("failed", { endedAt: 7, status: "failed" });
    run("mine", { endedAt: 11, trigger: "manual" });
    hub.rescanStatus();
    const ends = hub.status().recentEnds!;
    expect(ends.map((e) => [e.sessionId, e.notifies])).toEqual([
      ["loud", true],
      ["failed", true],
      ["quiet", false]
    ]);
    expect(ends[0]).toMatchObject({ title: "Morning overview", status: "completed" });
  });
});

describe("a handle for a title", () => {
  it("is free among the agents of the project", async () => {
    const h = await harness();
    saveAgent(h, "project", { name: "daily-digest" });
    const host = createAgentsHost(h.ctx);
    expect(await host.suggestAgentName({ title: "Daily Digest", projectId: "proj-a" })).toEqual({
      success: true,
      name: "daily-digest-2"
    });
  });
});

describe("a chat project's agent in a code runtime", () => {
  it("is refused with a code the client routes on, not run in the workspace", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", {});
    const code = { ...h.ctx, isChatMode: false } as typeof h.ctx;
    const started = await startAgentRun(code, { entry, project: project(h), kind: "external" });
    expect(started).toEqual({ status: "refused", code: "wrong_runtime" });
    expect(h.created).toHaveLength(0);
    const out = await createAgentsHost(code).runAgent({ name: "morning", projectId: "proj-a" });
    expect(out).toMatchObject({ success: false, errorCode: "wrong_runtime" });
  });
});

describe("grant use keyed by rule identity", () => {
  it("counts two spellings of one rule as one and still reads rows written under raw text", async () => {
    const dir = await makeTempDir("mokun-grant-id-");
    const ledger = new AgentRunLedger(dir);
    ledger.start({ ...base, sessionId: "s1", startedAt: 1, status: "running" });
    ledger.noteGrantUsed("s1", "Bash(git :*)", 100);
    ledger.noteGrantUsed("s1", "Bash(git:*)", 300);
    expect(ledger.get("s1")?.usedGrants).toEqual(["Bash(git :*)"]);
    expect(ledger.grantLastUsedAt("/p", "morning", ["Bash(git:*)"])).toEqual({
      "Bash(git:*)": 300
    });
    expect(ledger.grantLastUsedAt("/p", "morning", ["Bash(git :*)", "Read"])).toEqual({
      "Bash(git :*)": 300
    });
  });
});
