import { describe, expect, it, vi } from "vitest";
import type { AgentsApi } from "../application/agents-api.js";
import type { AgentWaitingView } from "../domain/agents.js";
import { answerWaiting } from "./agent-waiting-answers.js";

const ok = { ok: true as const, value: undefined };

function api() {
  const answerPermission = vi.fn(async () => ok);
  const cancelRun = vi.fn(async () => ok);
  const addGrant = vi.fn(async () => ok);
  return {
    answerPermission,
    cancelRun,
    addGrant,
    api: { answerPermission, cancelRun, addGrant } as unknown as AgentsApi
  };
}

const dryRunAsk: AgentWaitingView = {
  sessionId: "s1",
  agent: "mail",
  title: "Mail",
  projectId: "",
  toolLabel: "Send mail",
  askId: "t1",
  dryRun: { hint: "destructive" }
};

describe("answerWaiting on a dry run's question", () => {
  it("runs the tool for real with allowed true and no rule", async () => {
    const fake = api();
    expect(await answerWaiting(fake.api, null, dryRunAsk, "once")).toBeNull();
    expect(fake.answerPermission).toHaveBeenCalledWith("s1", true, "t1");
    expect(fake.addGrant).not.toHaveBeenCalled();
  });

  it("skips the tool with allowed false and leaves the run going", async () => {
    const fake = api();
    expect(await answerWaiting(fake.api, null, dryRunAsk, "skip")).toBeNull();
    expect(fake.answerPermission).toHaveBeenCalledWith("s1", false, "t1");
    expect(fake.cancelRun).not.toHaveBeenCalled();
  });
});

describe("answerWaiting fails closed", () => {
  const tool: AgentWaitingView = {
    sessionId: "s2",
    agent: "mail",
    title: "Mail",
    projectId: "p1",
    toolLabel: "Send mail",
    askId: "t2",
    rememberRule: "Bash(ls)"
  };

  it("writes no grant and answers nothing when the agent is not listed", async () => {
    const fake = api();
    const list = vi.fn(async () => ({ ok: true as const, value: { projectId: "p1", agents: [] } }));
    const error = await answerWaiting(
      { ...fake.api, list } as unknown as AgentsApi,
      null,
      tool,
      "always"
    );
    expect(error).toContain("nothing was remembered");
    expect(fake.addGrant).not.toHaveBeenCalled();
    expect(fake.answerPermission).not.toHaveBeenCalled();
  });

  it("refuses an allow without the ask id before it writes a grant", async () => {
    const fake = api();
    const error = await answerWaiting(fake.api, null, { ...tool, askId: "" }, "always");
    expect(error).toContain("cannot be allowed from here");
    expect(fake.addGrant).not.toHaveBeenCalled();
    expect(fake.answerPermission).not.toHaveBeenCalled();
  });
});
