import { PermissionPolicyEngine } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { setSessionPermissionGrants } from "../permission-settings-wiring.js";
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

async function unattendedRun() {
  const h = await harness();
  const entry = saveAgent(h, "project", {
    grants: ["Bash(git status)", "WebSearch"],
    triggers: [{ kind: "schedule", every: "day", at: "08:00" }]
  });
  const out = await startAgentRun(h.ctx, {
    entry,
    project: project(h),
    kind: "schedule",
    scheduledFor: "2026-11-07T08:00:00.000Z"
  });
  if (out.status !== "started") throw new Error(`not started: ${JSON.stringify(out)}`);
  return { h, sessionId: out.sessionId };
}

describe("grant use", () => {
  it("records the grants that allowed a run's calls and reports when each was last used", async () => {
    const { h, sessionId } = await unattendedRun();
    const engine = h.ctx.permissionPolicy as PermissionPolicyEngine;
    const view = engine.forProject(project(h).root, sessionId);
    const call = (command: string) =>
      view.evaluate({
        tool: "shell_exec",
        risk: "medium",
        workspaceRoot: h.projectRoot,
        facts: { toolName: "shell_exec", command }
      });

    expect(call("git status").decision).toBe("allow");
    expect(call("git status").decision).toBe("allow");
    expect(call("rm -rf x").decision).not.toBe("allow");

    const ledger = agentRunHub(h.ctx).ledger;
    expect(ledger.get(sessionId)?.usedGrants).toEqual(["Bash(git status)"]);

    const host = createAgentsHost(h.ctx);
    const runs = host.listAgentRuns({ name: "morning", projectId: "proj-a" });
    expect((runs as { runs: Array<{ usedGrants?: string[] }> }).runs[0]!.usedGrants).toEqual([
      "Bash(git status)"
    ]);
    const listed = host.listAgents({ projectId: "proj-a" });
    const summary = (listed as { agents: Array<{ grantLastUsedAt?: Record<string, number> }> })
      .agents[0]!;
    expect(Object.keys(summary.grantLastUsedAt ?? {})).toEqual(["Bash(git status)"]);
  });

  it("does not credit a grant to a chat that is not a run", async () => {
    const { h } = await unattendedRun();
    setSessionPermissionGrants(h.ctx, "plain-chat", ["WebSearch"]);
    const engine = h.ctx.permissionPolicy as PermissionPolicyEngine;
    engine.forProject(project(h).root, "plain-chat").evaluate({
      tool: "web_search",
      risk: "medium",
      workspaceRoot: h.projectRoot,
      facts: { toolName: "web_search" }
    });
    const all = agentRunHub(h.ctx).ledger.all();
    expect(all.every((run) => (run.usedGrants ?? []).length === 0)).toBe(true);
  });
});
