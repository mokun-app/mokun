import { existsSync } from "node:fs";
import path from "node:path";

import {
  completePermissionAsk,
  createDryRunMiddleware,
  setSessionOrigin,
  type ProviderToolCall
} from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { dryRunOf } from "@mokun/runtime";
import { noteAllowedAsk } from "@mokun/runtime";
import { createAgentsHost } from "./agent-ipc-host.js";
import { agentRunHub } from "@mokun/runtime";
import { harness, saveAgent } from "./agent-runs-test-harness.js";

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

const toolCall = (name: string, args: Record<string, unknown>): ProviderToolCall => ({
  id: `c-${name}`,
  type: "function",
  function: { name, arguments: JSON.stringify(args) }
});

async function dryRun(extra: Parameters<typeof saveAgent>[2] = {}) {
  const h = await harness();
  h.mcpStack.tools = [
    { name: "mcp_linear_list", serverId: "linear", readOnly: true },
    { name: "mcp_linear_create", serverId: "linear" },
    { name: "mcp_linear_drop", serverId: "linear", destructiveHint: true }
  ];
  saveAgent(h, "project", { grants: ["WebSearch"], ...extra });
  const host = createAgentsHost(h.ctx);
  // The preview is simulated while its run goes on.
  const finish = h.holdRuns();
  const out = await host.runAgent({ name: "morning", projectId: "proj-a", dryRun: true });
  if (!out.success || !out.sessionId) throw new Error(`not started: ${out.error}`);
  return { h, host, sessionId: out.sessionId, finish };
}

async function through(
  h: Awaited<ReturnType<typeof dryRun>>["h"],
  sessionId: string,
  call: ProviderToolCall
) {
  const executed = vi.fn(async () => "real");
  const runner = createDryRunMiddleware(() => dryRunOf(h.ctx, sessionId))(executed)!;
  return { result: await runner(call), executed };
}

/** Answers the dry run's question the way the client does: `resolvePermission` on the parked ask. */
async function answerQuestion(
  h: Awaited<ReturnType<typeof dryRun>>["h"],
  sessionId: string,
  allowed: boolean
) {
  const store = h.scopes.get(sessionId)!.store;
  await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
  const ask = store.getState().pendingPermission!;
  completePermissionAsk(store, allowed);
  return ask;
}

describe("dry run of an agent", () => {
  it("runs reads, simulates builtin writes, asks about MCP tools, and lists what it would do and needs", async () => {
    const { h, host, sessionId } = await dryRun();
    const read = await through(h, sessionId, toolCall("web_search", { query: "news" }));
    expect(read.executed).toHaveBeenCalled();
    const del = await through(h, sessionId, toolCall("workspace_delete", { path: "tmp/old.md" }));
    const unknown = await through(h, sessionId, toolCall("future_tool", {}));
    for (const out of [del, unknown]) {
      expect(out.executed).not.toHaveBeenCalled();
      expect(out.result).toMatch(/^\[dry run\]/);
    }
    expect(h.scopes.get(sessionId)!.store.getState().pendingPermission).toBeUndefined();

    const created = through(h, sessionId, toolCall("mcp_linear_create", { name: "x" }));
    const ran = await answerQuestion(h, sessionId, true);
    expect((await created).executed).toHaveBeenCalledTimes(1);
    const dropped = through(h, sessionId, toolCall("mcp_linear_drop", { name: "y" }));
    await answerQuestion(h, sessionId, false);
    const skipped = await dropped;
    expect(skipped.executed).not.toHaveBeenCalled();
    expect(skipped.result).toMatch(/^\[dry run\] mcp_linear_drop was not run/);
    expect(ran).toMatchObject({ toolName: "mcp_linear_create", forced: true });
    expect(ran.dryRun).toEqual({ argsSummary: "x" });
    expect(ran.rememberRule).toBeUndefined();

    const listed = await host.listAgentRuns({ name: "morning", projectId: "proj-a" });
    const run = listed.runs![0]!;
    expect(run.dryRun).toBe(true);
    expect(run.wouldDo!.map((w) => [w.tool, w.access, w.rule])).toEqual([
      ["workspace_delete", "delete", `Delete(/${h.projectRoot}/tmp/old.md)`],
      ["future_tool", "write", "future_tool"],
      ["mcp_linear_drop", undefined, "mcp__linear__drop"]
    ]);
    // The search is covered by the agent's own grant. The tool the person ran is proposed as a
    // named rule; the one they skipped is only listed.
    expect(run.neededGrants).toEqual([
      `Delete(/${h.projectRoot}/tmp/old.md)`,
      "future_tool",
      "mcp__linear__create"
    ]);
  });

  it("asks once per MCP tool, carries the server's claim and shows as waiting with no remember offer", async () => {
    const { h, sessionId } = await dryRun();
    const first = through(h, sessionId, toolCall("mcp_linear_drop", { name: "Old" }));
    const store = h.scopes.get(sessionId)!.store;
    await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
    h.activityListeners.forEach((listener) => listener());
    const status = agentRunHub(h.ctx).status();
    expect(status.waiting[0]).toMatchObject({
      sessionId,
      toolName: "mcp_linear_drop",
      askId: "c-mcp_linear_drop",
      dryRun: { hint: "destructive", argsSummary: "Old" }
    });
    expect(status.waiting[0]!.rememberRule).toBeUndefined();
    completePermissionAsk(store, true);
    await first;
    const again = await through(h, sessionId, toolCall("mcp_linear_drop", { name: "Other" }));
    expect(again.executed).toHaveBeenCalledTimes(1);
    expect(store.getState().pendingPermission).toBeUndefined();
  });

  it("asks even for a tool the user always allowed elsewhere, and cancelling answers nothing", async () => {
    const { h, sessionId } = await dryRun();
    (h.ctx.settings as { allowedTools?: string[] }).allowedTools = ["mcp_linear_create"];
    const call = through(h, sessionId, toolCall("mcp_linear_create", { name: "x" }));
    const store = h.scopes.get(sessionId)!.store;
    await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
    completePermissionAsk(store, { allowed: false, code: "cancelled" });
    const out = await call;
    expect(out.executed).not.toHaveBeenCalled();
    expect(out.result).toBe("[permission denied: run cancelled]");
    expect(agentRunHub(h.ctx).ledger.get(sessionId)!.wouldDo ?? []).toEqual([]);
  });

  it("does not let an answer outlive the dry run", async () => {
    const first = await dryRun();
    const call = through(first.h, first.sessionId, toolCall("mcp_linear_create", { name: "x" }));
    await answerQuestion(first.h, first.sessionId, true);
    await call;
    const second = await dryRun();
    const next = through(second.h, second.sessionId, toolCall("mcp_linear_create", { name: "x" }));
    await answerQuestion(second.h, second.sessionId, false);
    expect((await next).executed).not.toHaveBeenCalled();
  });

  it("is a preview in a fresh chat: a test start, never the persistent chat", async () => {
    const { h, sessionId } = await dryRun({ session: "same" });
    const ledgerRun = agentRunHub(h.ctx).ledger.get(sessionId);
    expect(ledgerRun).toMatchObject({ trigger: "test", dryRun: true });
    expect(agentRunHub(h.ctx).ledger.sameChatOf(h.projectRoot, "morning")).toBeUndefined();
  });

  it("stores the preview on the chat's origin, a real test run not", async () => {
    const { sessionId, finish } = await dryRun();
    finish();
    await vi.waitFor(() =>
      expect(setSessionOrigin).toHaveBeenCalledWith(
        sessionId,
        expect.objectContaining({ agent: "morning", trigger: "test", dryRun: true })
      )
    );
  });

  it("refuses to dry-run a script agent, which would run for real", async () => {
    const h = await harness();
    saveAgent(h, "project", {
      mode: "script",
      script: "echo hi",
      grants: ["Bash(echo hi)"]
    });
    const out = await createAgentsHost(h.ctx).runAgent({
      name: "morning",
      projectId: "proj-a",
      dryRun: true
    });
    expect(out.success).toBe(false);
  });

  it("does not touch another chat or a normal run", async () => {
    const { h, sessionId } = await dryRun();
    expect(dryRunOf(h.ctx, sessionId)).toBeDefined();
    expect(dryRunOf(h.ctx, "some-other-chat")).toBeUndefined();
    const normal = await through(h, "some-other-chat", toolCall("workspace_delete", { path: "a" }));
    expect(normal.executed).toHaveBeenCalledTimes(1);
  });
});

describe("end of a dry run", () => {
  it("is when its run settles: the chat goes on as a real one", async () => {
    const { h, sessionId, finish } = await dryRun();
    expect(dryRunOf(h.ctx, sessionId)).toBeDefined();
    finish();
    await vi.waitFor(() => expect(dryRunOf(h.ctx, sessionId)).toBeUndefined());
  });

  it("is not the agent's last run, and a test is not either", async () => {
    const { host } = await dryRun();
    const row = (await host.listAgents({ projectId: "proj-a" })).agents![0]!;
    expect(row.lastRun).toBeUndefined();
    await host.runAgent({ name: "morning", projectId: "proj-a", test: true });
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.lastRun).toBeUndefined();
    await host.runAgent({ name: "morning", projectId: "proj-a" });
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.lastRun).toBeDefined();
  });
});

describe("dry run of an unsaved definition", () => {
  const draft = {
    name: "ignored",
    description: "A draft",
    prompt: "Check the tickets.",
    grants: ["Bash(git status)"]
  };

  it("runs the draft with no file written, no trust asked and no grants applied", async () => {
    const h = await harness();
    h.holdRuns();
    const host = createAgentsHost(h.ctx);
    const grants = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    const out = await host.runAgent({
      name: "sketch",
      projectId: "proj-a",
      dryRun: true,
      definition: draft
    });
    expect(out.success).toBe(true);
    expect(existsSync(path.join(h.projectRoot, ".mokun", "agents", "sketch.md"))).toBe(false);
    expect(grants.mock.calls.every(([, rules]) => rules.length === 0)).toBe(true);
    expect(dryRunOf(h.ctx, out.sessionId!)).toBeDefined();
    expect(agentRunHub(h.ctx).ledger.get(out.sessionId!)).toMatchObject({
      agent: "sketch",
      trigger: "test",
      dryRun: true
    });
  });

  it("is refused for a real run, for a script and for a definition that does not validate", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    const base = { name: "sketch", projectId: "proj-a", definition: draft };
    await expect(host.runAgent({ ...base })).rejects.toThrow("dry run");
    await expect(host.runAgent({ ...base, test: true })).rejects.toThrow("dry run");
    expect(
      (
        await host.runAgent({
          ...base,
          dryRun: true,
          definition: { ...draft, mode: "script", script: "echo hi" }
        })
      ).success
    ).toBe(false);
    await expect(
      host.runAgent({ ...base, dryRun: true, definition: { ...draft, description: " " } })
    ).rejects.toThrow("description");
  });
});

describe("grant suggestions on the agent", () => {
  async function agentRun() {
    const h = await harness();
    saveAgent(h, "project", { grants: [] });
    const host = createAgentsHost(h.ctx);
    const out = await host.runAgent({ name: "morning", projectId: "proj-a" });
    if (!out.success || !out.sessionId) throw new Error("not started");
    const suggestions = () =>
      (
        host.listAgents({ projectId: "proj-a" }) as {
          agents: Array<{ grantSuggestions?: Array<{ rule: string }> }>;
        }
      ).agents[0]!.grantSuggestions;
    return { h, sessionId: out.sessionId, suggestions };
  }

  it("appear only after the third distinct allowed read, and never for writes", async () => {
    const { h, sessionId, suggestions } = await agentRun();
    const allow = (name: string, args: Record<string, unknown>) =>
      noteAllowedAsk(h.ctx, sessionId, toolCall(name, args).function);

    allow("web_fetch", { url: "https://a.org/x" });
    allow("web_fetch", { url: "https://a.org/y" });
    allow("web_fetch", { url: "https://b.org" });
    expect(suggestions()).toBeUndefined();
    allow("web_fetch", { url: "https://c.org" });
    expect(suggestions()?.map((s) => s.rule)).toEqual([
      "WebFetch(domain:a.org)",
      "WebFetch(domain:b.org)",
      "WebFetch(domain:c.org)"
    ]);

    for (const n of [1, 2, 3, 4]) allow("workspace_delete", { path: `/in/${n}.md` });
    for (const n of [1, 2, 3, 4]) {
      allow("workspace_replace", { path: `/out/${n}.md`, old_text: "a", new_text: "b" });
    }
    expect(suggestions()?.map((s) => s.rule)).toEqual([
      "WebFetch(domain:a.org)",
      "WebFetch(domain:b.org)",
      "WebFetch(domain:c.org)"
    ]);

    for (const n of [1, 2, 3]) allow("workspace_read", { path: `/in/${n}.md` });
    expect(suggestions()?.map((s) => s.rule)).toEqual([
      ...["WebFetch(domain:a.org)", "WebFetch(domain:b.org)", "WebFetch(domain:c.org)"],
      "Read(//in/**)"
    ]);
  });

  it("ignores allowed calls of a chat that is not an agent run", async () => {
    const { h } = await agentRun();
    for (const n of [1, 2, 3]) {
      noteAllowedAsk(
        h.ctx,
        "plain-chat",
        toolCall("web_fetch", { url: `https://${n}.org` }).function
      );
    }
    expect(agentRunHub(h.ctx).ledger.allowedReadsOf(h.projectRoot, "morning")).toEqual({});
  });
});

describe("listAgents trigger summaries", () => {
  it("words each trigger in the asked language, keeping the trigger's own fields", async () => {
    const h = await harness();
    saveAgent(h, "project", {
      triggers: [
        { kind: "schedule", every: "cron", cron: "0 7 * * 1-5" },
        { kind: "folder", path: "~/Downloads", pattern: "*.pdf" }
      ]
    });
    const host = createAgentsHost(h.ctx);
    const english = await host.listAgents({ projectId: "proj-a" });
    expect(english.agents![0]!.triggers.map((t) => t.summary)).toEqual([
      "Weekdays at 07:00",
      "New *.pdf in Downloads"
    ]);
    expect(english.agents![0]!.triggers[0]).toMatchObject({ every: "cron", cron: "0 7 * * 1-5" });
    const german = await host.listAgents({ projectId: "proj-a", locale: "de" });
    expect(german.agents![0]!.triggers[0]!.summary).toBe("Werktags um 07:00");
  });
});
