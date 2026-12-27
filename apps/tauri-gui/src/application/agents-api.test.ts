import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { createAgentsApi } from "./agents-api.js";

const ok = (result: unknown): ExecuteOutcome => ({ kind: "ok", id: "1", result });

function setup(answer: ExecuteOutcome) {
  const execute = vi.fn((_method: string, _params?: unknown, _options?: unknown) =>
    Promise.resolve(answer)
  );
  return { execute, api: createAgentsApi(execute) };
}

describe("agents api", () => {
  it("lists a project's agents, or the served one without an id", async () => {
    const { api, execute } = setup(ok({ success: true, projectId: "p", agents: [{ name: "a" }] }));
    const listed = await api.list(null);
    expect(execute).toHaveBeenCalledWith("listAgents", { locale: "en" });
    expect(listed.ok && listed.value.agents.map((agent) => agent.name)).toEqual(["a"]);
    await api.list("p1");
    expect(execute).toHaveBeenLastCalledWith("listAgents", { projectId: "p1", locale: "en" });
  });

  it("reports a failed route as what failed plus the reason it gave", async () => {
    const failed = await setup(ok({ success: false, error: "No such project" })).api.list(null);
    expect(failed).toEqual({
      ok: false,
      error: "The automations could not be loaded. No such project"
    });
    const lost = await setup({ kind: "transportError", id: "1", message: "offline" }).api.status();
    expect(lost).toEqual({ ok: false, error: "The automations could not be loaded. offline" });
    // A machine string is no reason to show.
    const machine = await setup(ok({ success: false, error: "stale_ask" })).api.setAllPaused(true);
    expect(machine).toEqual({ ok: false, error: "The pause could not be changed." });
    const malformed = await setup(ok({ success: true })).api.list(null);
    expect(malformed.ok).toBe(false);
  });

  it("saves, deletes and runs with the route's params", async () => {
    const { api, execute } = setup(ok({ success: true, sessionId: "s9" }));
    const definition = {
      name: "a",
      description: "d",
      prompt: "p",
      model: null,
      thinking: null,
      grants: [],
      skills: [],
      session: "new" as const,
      deliver: [],
      mode: "agent" as const,
      script: null
    };
    await api.save({ scope: "user", projectId: "p1", definition });
    expect(execute).toHaveBeenLastCalledWith("saveAgent", {
      scope: "user",
      projectId: "p1",
      definition
    });
    await api.remove({ scope: "project", projectId: null, name: "a" });
    expect(execute).toHaveBeenLastCalledWith("deleteAgent", { scope: "project", name: "a" });
    const run = await api.run({ name: "a", projectId: "p1", test: true });
    expect(execute).toHaveBeenLastCalledWith("runAgent", {
      name: "a",
      projectId: "p1",
      test: true
    });
    expect(run).toEqual({ ok: true, value: "s9" });
    await api.run({ name: "a", extraText: "hi" });
    expect(execute).toHaveBeenLastCalledWith("runAgent", { name: "a", extraText: "hi" });
    await api.run({
      name: "a",
      extraText: "hi",
      attachments: ["att1"],
      fromSessionId: "chat1",
      external: true
    });
    expect(execute).toHaveBeenLastCalledWith("runAgent", {
      name: "a",
      extraText: "hi",
      external: true,
      attachments: ["att1"],
      fromSessionId: "chat1"
    });
    await api.run({ name: "a", attachments: [] });
    expect(execute).toHaveBeenLastCalledWith("runAgent", { name: "a" });
  });

  it("sends the preconditions of a save, and hands back why a save was refused", async () => {
    const definition = {
      name: "a",
      description: "d",
      prompt: "p",
      model: null,
      thinking: null,
      grants: [],
      skills: [],
      session: "new" as const,
      deliver: [],
      mode: "agent" as const,
      script: null
    };
    const { api, execute } = setup(ok({ success: true }));
    await api.save({ scope: "user", projectId: undefined, definition, create: true });
    expect(execute).toHaveBeenLastCalledWith("saveAgent", {
      scope: "user",
      definition,
      create: true
    });
    await api.save({ scope: "user", projectId: undefined, definition, expectedDigest: "d1" });
    expect(execute).toHaveBeenLastCalledWith("saveAgent", {
      scope: "user",
      definition,
      expectedDigest: "d1"
    });
    // null is a home of its own (no project); a string names the project; undefined is the one on screen.
    await api.save({ scope: "project", projectId: null, definition });
    expect(execute).toHaveBeenLastCalledWith("saveAgent", {
      scope: "project",
      projectId: null,
      definition
    });
    await api.save({ scope: "project", projectId: "p2", definition });
    expect(execute).toHaveBeenLastCalledWith("saveAgent", {
      scope: "project",
      projectId: "p2",
      definition
    });
    for (const code of ["agent_changed", "agent_exists"] as const) {
      const refused = await setup(
        ok({ success: false, error: "The file changed since you opened it.", errorCode: code })
      ).api.save({ scope: "user", projectId: null, definition });
      expect(refused).toMatchObject({ ok: false, errorCode: code });
    }
    const plain = await setup(
      ok({ success: false, error: "disk full", errorCode: "mystery" })
    ).api.save({
      scope: "user",
      projectId: null,
      definition
    });
    expect(plain).not.toHaveProperty("errorCode");
    const gone = await setup(
      ok({ success: false, error: "Project is archived", errorCode: "project_archived" })
    ).api.save({ scope: "project", projectId: "p9", definition });
    expect(gone).toMatchObject({
      ok: false,
      errorCode: "project_archived",
      error: "That project is archived. Restore it first."
    });
  });

  it("moves an automation between homes, and words a refusal by its code", async () => {
    const { api, execute } = setup(ok({ success: true, trust: "trusted" }));
    const moved = await api.move({
      name: "a",
      from: { scope: "project", projectId: "p1" },
      to: { scope: "user", projectId: null }
    });
    expect(execute).toHaveBeenLastCalledWith("moveAgent", {
      name: "a",
      from: { scope: "project", projectId: "p1" },
      to: { scope: "user", projectId: null }
    });
    expect(moved).toEqual({ ok: true, value: { trust: "trusted" } });
    const running = await setup(
      ok({ success: false, error: "A run is live", errorCode: "agent_running" })
    ).api.move({
      name: "a",
      from: { scope: "project", projectId: "p1" },
      to: { scope: "project", projectId: "p2" }
    });
    expect(running).toMatchObject({
      ok: false,
      errorCode: "agent_running",
      error: "This automation is running or waiting for you. Move it when the run is over."
    });
  });

  it("lists every project's automations in one call", async () => {
    const { api, execute } = setup(ok({ success: true, agents: [] }));
    const listed = await api.listAll();
    expect(execute).toHaveBeenLastCalledWith("listAgents", { allProjects: true, locale: "en" });
    expect(listed).toMatchObject({ ok: true, value: { all: true, agents: [] } });
  });

  it("dry-runs an unsaved form: the definition and scope travel with dryRun, never without it", async () => {
    const { api, execute } = setup(ok({ success: true, sessionId: "dry9" }));
    const definition = {
      name: "a",
      description: "d",
      prompt: "p",
      model: null,
      thinking: null,
      grants: [],
      skills: [],
      session: "new" as const,
      deliver: [],
      mode: "agent" as const,
      script: null
    };
    await api.run({
      name: "a",
      projectId: "p1",
      dryRun: true,
      draft: { definition, scope: "user" }
    });
    expect(execute).toHaveBeenLastCalledWith("runAgent", {
      name: "a",
      projectId: "p1",
      test: true,
      dryRun: true,
      definition,
      scope: "user"
    });
    await api.run({ name: "a", draft: { definition, scope: "user" } });
    expect(execute).toHaveBeenLastCalledWith("runAgent", { name: "a" });
  });

  it("hands back wrong_runtime from a refused run", async () => {
    const refused = await setup(
      ok({ success: false, error: "belongs to the chat runtime", errorCode: "wrong_runtime" })
    ).api.run({ name: "a", projectId: "p1" });
    expect(refused).toMatchObject({ ok: false, errorCode: "wrong_runtime" });
  });

  it("asks the runtime about a handle, and says so when the route cannot answer", async () => {
    const { api, execute } = setup(
      ok({ success: true, name: "morning-2", valid: false, reason: "Taken." })
    );
    expect(await api.suggestName("Morning", null, "morning")).toEqual({
      ok: true,
      value: { name: "morning-2", valid: false, reason: "Taken." }
    });
    expect(execute).toHaveBeenLastCalledWith("suggestAgentName", {
      title: "Morning",
      projectId: null,
      handle: "morning"
    });
    await api.suggestName("Morning", undefined);
    expect(execute).toHaveBeenLastCalledWith("suggestAgentName", { title: "Morning" });
    const missing = await setup({
      kind: "transportError",
      id: "1",
      message: "unknown method"
    }).api.suggestName("Morning", null);
    expect(missing.ok).toBe(false);
    expect((await setup(ok({ success: true })).api.suggestName("Morning", null)).ok).toBe(false);
  });

  it("hands a refused grant change the runtime's sentence as it is", async () => {
    const refusal = "Erlaube jeden Befehl einzeln.";
    const { api } = setup(ok({ success: false, code: "command_chain", error: refusal }));
    expect(await api.editGrants([], { kind: "command", text: "a && b", add: true })).toEqual({
      ok: false,
      error: refusal
    });
  });

  it("adds a grant and asks the model server's slots", async () => {
    const { api, execute } = setup(ok({ success: true, locality: "local", slots: 1 }));
    await api.addGrant({ name: "a", scope: "project", projectId: "p", rule: "shell(ls)" });
    expect(execute).toHaveBeenLastCalledWith("addAgentGrant", {
      name: "a",
      scope: "project",
      projectId: "p",
      rule: "shell(ls)"
    });
    const serving = await api.servingSlots({ provider: "lmstudio", id: "qwen" });
    expect(execute).toHaveBeenLastCalledWith("getModelServingSlots", {
      provider: "lmstudio",
      model: "qwen"
    });
    expect(serving).toEqual({
      ok: true,
      value: { locality: "local", slots: 1, warn: false, gated: false }
    });
  });

  it("asks a model's thinking levels and reads the ids the chat picker uses", async () => {
    const { api, execute } = setup(
      ok({
        controllable: true,
        defaultLevelId: "auto",
        levels: [{ id: "auto", label: "Auto" }, { id: "high", label: "High" }, { id: 7 }]
      })
    );
    const answer = await api.thinkingLevels({ provider: "lmstudio", id: "qwen" });
    expect(execute).toHaveBeenLastCalledWith("getThinkingVariants", {
      modelId: "qwen",
      provider: "lmstudio"
    });
    expect(answer).toEqual({
      ok: true,
      value: {
        levels: [
          { id: "auto", label: "Auto" },
          { id: "high", label: "High" }
        ],
        defaultLevelId: "auto"
      }
    });
    const fixed = await setup(ok({ controllable: false, levels: [] })).api.thinkingLevels({
      provider: "p",
      id: "m"
    });
    expect(fixed).toEqual({ ok: true, value: { levels: [], defaultLevelId: "" } });
  });

  it("answers and ends a run through the run's own chat", async () => {
    const { api, execute } = setup(ok({ success: true }));
    await api.answerPermission("s1", true, "call-1");
    expect(execute).toHaveBeenLastCalledWith(
      "resolvePermission",
      { allowed: true, toolCallId: "call-1" },
      { sessionId: "s1" }
    );
    await api.cancelRun("s1");
    expect(execute).toHaveBeenLastCalledWith("cancel", undefined, { sessionId: "s1" });
  });

  it("refuses an allow without an ask id and an answer the run did not apply", async () => {
    const sent = setup(ok({ success: true }));
    expect((await sent.api.answerPermission("s1", true)).ok).toBe(false);
    expect(sent.execute).not.toHaveBeenCalled();
    const gone = await setup(ok({})).api.answerPermission("s1", false, "c");
    expect(gone).toEqual({ ok: false, error: "The run no longer waits for an answer." });
    const stale = await setup(ok({ success: false, reason: "stale_ask" })).api.answerPermission(
      "s1",
      true,
      "old"
    );
    expect(stale.ok).toBe(false);
  });

  it("echoes the ask it answers and words a stale one", async () => {
    const { api, execute } = setup(ok({ success: true }));
    await api.answerPermission("s1", false, "call-7");
    expect(execute).toHaveBeenLastCalledWith(
      "resolvePermission",
      { allowed: false, toolCallId: "call-7" },
      { sessionId: "s1" }
    );
    const stale = await setup(ok({ success: false, error: "stale_ask" })).api.answerPermission(
      "s1",
      true,
      "old"
    );
    expect(stale).toEqual({
      ok: false,
      error: "That question has already moved on. Look at the run again."
    });
  });

  it("records trust with the digest that was shown", async () => {
    const { api, execute } = setup(ok({ success: true, trust: "trusted" }));
    expect(await api.trust({ name: "a", projectId: "p", digest: "d" })).toEqual({
      ok: true,
      value: null
    });
    expect(execute).toHaveBeenLastCalledWith("trustAgentDefinition", {
      name: "a",
      projectId: "p",
      digest: "d"
    });
    const refused = await setup(ok({ success: false, error: "The file changed" })).api.trust({
      name: "a",
      projectId: null,
      digest: "old"
    });
    expect(refused).toEqual({
      ok: false,
      error: "The automation could not be trusted. The file changed"
    });
  });

  it("words a refused run from the blocked problems, never from their codes", async () => {
    const refused = await setup(
      ok({
        success: false,
        error: "blocked: model_unreachable:gpt-x; folder_missing:/in",
        blocked: {
          problems: [
            { code: "model_unreachable", subject: "gpt-x", text: "gpt-x cannot be reached." },
            { code: "folder_missing", subject: "/in", text: "No folder /in." }
          ]
        }
      })
    ).api.run({ name: "digest" });
    expect(refused).toEqual({
      ok: false,
      error: "The run could not be started. gpt-x cannot be reached. No folder /in.",
      problems: [
        { code: "model_unreachable", subject: "gpt-x", text: "gpt-x cannot be reached." },
        { code: "folder_missing", subject: "/in", text: "No folder /in." }
      ]
    });
    expect(JSON.stringify(refused)).not.toContain("blocked:");
  });

  it("words a busy agent and a legacy refusal without problems", async () => {
    const busy = await setup(
      ok({
        success: false,
        error: "The agent is busy",
        blocked: {
          problems: [{ code: "agent_busy", subject: "digest", text: "digest is running." }]
        }
      })
    ).api.run({ name: "digest" });
    expect(busy).toMatchObject({
      ok: false,
      error: "The run could not be started. digest is running."
    });
    const legacy = await setup(
      ok({ success: false, error: "blocked: needs_trust:digest" })
    ).api.run({ name: "digest" });
    expect(legacy).toEqual({ ok: false, error: "The run could not be started." });
  });
});
