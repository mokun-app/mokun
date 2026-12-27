import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { importLearningUnderway, sharedImportSession } from "../../import/import-preview.js";
import { agentRunHub, type RunHubHost } from "./agent-run-hub.js";
import { laneBook } from "./agent-run-lane.js";
import { agentRunWorkUnderway } from "./agent-run-work.js";

function host(open: Set<string>) {
  const configDir = makeTempDirSync("mokun-run-work-");
  return {
    configDir,
    workspaceRoot: configDir,
    isChatMode: false,
    settings: {},
    permissionPolicy: { setSessionGrantObserver: () => {} },
    sessionHost: {
      get: (id: string) =>
        open.has(id) ? { store: { getState: () => ({ messages: [] }) } } : undefined,
      liveScopes: () => [],
      onActivityChange: () => () => {}
    }
  } as unknown as RunHubHost;
}

const run = (sessionId: string, pid = process.pid) => ({
  sessionId,
  agent: "nightly-digest",
  projectRoot: "/demo/garden",
  trigger: "schedule" as const,
  startedAt: Date.now(),
  status: "running" as const,
  pid,
  notifyMode: "always" as const
});

describe("agentRunWorkUnderway", () => {
  it("counts a start before its chat exists", () => {
    const ctx = host(new Set());
    expect(agentRunWorkUnderway(ctx)).toBe(false);
    laneBook(ctx).reserve("garden/nightly-digest", undefined);
    expect(agentRunWorkUnderway(ctx)).toBe(true);
    laneBook(ctx).release("garden/nightly-digest");
    expect(agentRunWorkUnderway(ctx)).toBe(false);
  });

  it("counts a run of this process whose chat is open, until it settles", () => {
    const open = new Set(["run-1"]);
    const ctx = host(open);
    const { ledger } = agentRunHub(ctx);
    ledger.start(run("run-1"));
    expect(agentRunWorkUnderway(ctx)).toBe(true);
    ledger.update("run-1", { status: "waiting" });
    expect(agentRunWorkUnderway(ctx)).toBe(false);
    ledger.update("run-1", { status: "running", queuedItemId: "item-1" });
    expect(agentRunWorkUnderway(ctx)).toBe(false);
    ledger.update("run-1", { status: "completed", queuedItemId: undefined, endedAt: Date.now() });
    expect(agentRunWorkUnderway(ctx)).toBe(false);
  });

  it("leaves another process's run and a run without a chat alone", () => {
    const ctx = host(new Set(["elsewhere"]));
    const { ledger } = agentRunHub(ctx);
    ledger.start(run("elsewhere", process.ppid));
    ledger.start(run("gone"));
    expect(agentRunWorkUnderway(ctx)).toBe(false);
  });
});

describe("importLearningUnderway", () => {
  it("is what the runtime's import session says about its learning pass", () => {
    expect(importLearningUnderway()).toBe(false);
    const status = vi
      .spyOn(sharedImportSession().learning, "status")
      .mockReturnValue({ batchId: "b", done: 0, total: 1 });
    expect(importLearningUnderway()).toBe(true);
    status.mockRestore();
  });
});
