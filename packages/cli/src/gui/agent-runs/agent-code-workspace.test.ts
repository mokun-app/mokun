import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { agentDefinitionDirs } from "./agent-catalog-watch.js";
import { scheduledAgents } from "./agent-catalog.js";
import { harness, saveAgent } from "./agent-runs-test-harness.js";
import { createSchedulerLock, schedulerLockPath } from "./agent-scheduler-lock.js";
import { scanTriggers, composeAgentsStatus } from "./agent-status.js";
import { AgentRunLedger } from "./agent-run-ledger.js";

vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));

const daily = { triggers: [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }] };

const codeCtx = <T extends { ctx: object }>(h: T) => ({ ...h.ctx, isChatMode: false }) as T["ctx"];

function lockFor(file: string, pid: number) {
  return createSchedulerLock(file, { staleMs: 60_000, pid, isAlive: () => true });
}

describe("code workspace schedules", () => {
  it("serves the workspace's own agents, not the app-wide ones, with the workspace as home", async () => {
    const h = await harness();
    saveAgent(h, "project", { ...daily });
    saveAgent(h, "user", { name: "everywhere", ...daily });
    const served = scheduledAgents(codeCtx(h));
    expect(served.map((a) => a.entry.name)).toEqual(["morning"]);
    expect(served[0]!.project).toEqual({ projectId: "", root: h.projectRoot });
    expect(agentDefinitionDirs(codeCtx(h))).toContain(path.join(h.projectRoot, ".mokun", "agents"));
  });

  it("reports keepAlive and the workspace in agentsStatus; chat status names no workspace", async () => {
    const h = await harness();
    const ledger = new AgentRunLedger(h.configDir);
    expect(scanTriggers(codeCtx(h)).keepAlive).toBe(false);
    saveAgent(h, "project", { ...daily });
    const view = scanTriggers(codeCtx(h));
    expect(view.keepAlive).toBe(true);
    const status = composeAgentsStatus(codeCtx(h), ledger, view);
    expect(status).toMatchObject({ keepAlive: true, workspace: h.projectRoot });
    expect(composeAgentsStatus(h.ctx, ledger, view).workspace).toBeUndefined();
  });

  it("starts the run as a session in the workspace (code mode)", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { ...daily });
    const { startAgentRun } = await import("./agent-run-launcher.js");
    await startAgentRun(codeCtx(h), {
      entry,
      project: { projectId: "", root: h.projectRoot },
      kind: "manual"
    });
    expect(h.created[0]?.root).toBe(h.projectRoot);
  });
});

describe("scheduler locks", () => {
  it("lets the chat lock and a code workspace lock both fire", async () => {
    const dir = await makeTempDir("mokun-lock-");
    const chat = schedulerLockPath(dir);
    const code = schedulerLockPath(dir, { mode: "code", workspaceRoot: "/work/a" });
    expect(chat).not.toBe(code);
    expect(lockFor(chat, 1).tryAcquire()).toBe(true);
    expect(lockFor(code, 2).tryAcquire()).toBe(true);
    const other = schedulerLockPath(dir, { mode: "code", workspaceRoot: "/work/b" });
    expect(other).not.toBe(code);
    expect(lockFor(other, 3).tryAcquire()).toBe(true);
  });

  it("keeps one owner per workspace lock", async () => {
    const dir = await makeTempDir("mokun-lock-");
    const file = schedulerLockPath(dir, { mode: "code", workspaceRoot: "/work/a" });
    expect(schedulerLockPath(dir, { mode: "code", workspaceRoot: "/work/a/" })).toBe(file);
    expect(lockFor(file, 1).tryAcquire()).toBe(true);
    expect(lockFor(file, 2).tryAcquire()).toBe(false);
  });
});
