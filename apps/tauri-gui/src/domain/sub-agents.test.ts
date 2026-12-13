import { describe, expect, it } from "vitest";
import type { ChatMessage } from "./presentation.js";
import {
  buildSubAgentRowModel,
  findSubAgent,
  groupSubAgentMessages,
  liveActionForSubAgent,
  parseSubAgentContent,
  parseSubAgentLifecycleNotice,
  parseSubAgentRailStep,
  readActiveSubAgents,
  readSubAgentRun,
  sameSubAgents,
  subAgentBlockStatus,
  subAgentElapsedLabel,
  subAgentGoalPreview,
  subAgentLiveActionLabel,
  subAgentRunStartName,
  subAgentStepCountLabel,
  type SubAgentBlock
} from "./sub-agents.js";

function msg(id: string, order: number, text: string, role: ChatMessage["role"] = "system") {
  return { id, order, role, text, createdAt: 0, audience: "user" } satisfies ChatMessage;
}

function blocks(messages: ChatMessage[]): SubAgentBlock[] {
  return groupSubAgentMessages(messages).filter(
    (item): item is SubAgentBlock => item.kind === "subAgent"
  );
}

describe("readActiveSubAgents", () => {
  it("decodes the runtime SubAgentInfo shape and drops malformed rows", () => {
    const agents = readActiveSubAgents([
      {
        id: "c1",
        name: "coder-1",
        type: "general",
        status: "running",
        goal: "Fix auth",
        currentAction: "workspace_read(src/auth.ts)"
      },
      { id: "p1", name: "explore-1", type: "explore", status: "pending", goal: "Map auth" },
      { id: "", name: "x", type: "general", status: "running", goal: "" },
      // Unknown / legacy kinds decode as the full-tool worker.
      { id: "l1", name: "legacy", type: "coder", status: "completed", goal: "" },
      { id: "z", name: "z", type: "general", status: "exploded", goal: "" },
      "garbage"
    ]);
    expect(agents).toEqual([
      {
        id: "c1",
        name: "coder-1",
        type: "general",
        status: "running",
        goal: "Fix auth",
        currentAction: "workspace_read(src/auth.ts)"
      },
      { id: "p1", name: "explore-1", type: "explore", status: "pending", goal: "Map auth" },
      { id: "l1", name: "legacy", type: "general", status: "completed", goal: "" }
    ]);
    expect(readActiveSubAgents(undefined)).toEqual([]);
    expect(readActiveSubAgents({})).toEqual([]);
  });

  it("compares by content for stable references", () => {
    const a = readActiveSubAgents([{ id: "c", name: "n", type: "general", status: "running" }]);
    const b = readActiveSubAgents([{ id: "c", name: "n", type: "general", status: "running" }]);
    expect(sameSubAgents(a, b)).toBe(true);
    expect(sameSubAgents(a, [])).toBe(false);
  });
});

describe("parseSubAgentLifecycleNotice", () => {
  it("parses the bridge start notice with goal", () => {
    expect(parseSubAgentLifecycleNotice("▶ Sub-agent started: coder-1 — Fix the login")).toEqual({
      kind: "started",
      name: "coder-1",
      goal: "Fix the login"
    });
  });

  it("parses end notices and legacy bracket starts", () => {
    expect(parseSubAgentLifecycleNotice("✓ Sub-agent completed: coder-1")).toEqual({
      kind: "completed",
      name: "coder-1"
    });
    expect(parseSubAgentLifecycleNotice("✗ Sub-agent failed: coder-1")?.kind).toBe("failed");
    expect(parseSubAgentLifecycleNotice("⚠ Sub-agent interrupted: coder-1")?.kind).toBe(
      "interrupted"
    );
    expect(parseSubAgentLifecycleNotice("▶ Sub-agent [Scout]")).toEqual({
      kind: "started",
      name: "Scout"
    });
  });

  it("rejects unrelated or empty notices", () => {
    expect(parseSubAgentLifecycleNotice("Session restored")).toBeNull();
    expect(parseSubAgentLifecycleNotice("▶ Sub-agent started:   ")).toBeNull();
  });
});

describe("rail parsing", () => {
  it("parses progress rows and shortens file arguments", () => {
    expect(parseSubAgentContent("▸ [coder-1]: workspace_create(src/a/b.ts)")).toEqual({
      name: "coder-1",
      content: "workspace_create(src/a/b.ts)"
    });
    expect(parseSubAgentContent("▸ [coder-1] no colon")).toBeNull();
    expect(parseSubAgentRailStep("▸ [coder-1]: workspace_create(src/a/b.ts)")).toEqual({
      label: "workspace_create b.ts",
      toolName: "workspace_create"
    });
    expect(parseSubAgentRailStep("▸ [coder-1]: Reading the codebase")).toEqual({
      label: "Reading the codebase"
    });
  });

  it("caps goal previews", () => {
    expect(subAgentGoalPreview("a\n  b")).toBe("a b");
    expect(subAgentGoalPreview("x".repeat(120), 10)).toBe(`${"x".repeat(10)}…`);
  });
});

describe("groupSubAgentMessages", () => {
  it("folds start, progress and end rows into one block", () => {
    const items = groupSubAgentMessages([
      msg("u", 1, "do it", "user"),
      msg("s", 2, "▶ Sub-agent started: coder-1 — Fix auth"),
      msg("p1", 3, "▸ [coder-1]: workspace_read(src/auth.ts)"),
      msg("a", 4, "Waiting on the helper", "assistant"),
      msg("p2", 5, "▸ [coder-1]: workspace_edit(src/auth.ts)"),
      msg("e", 6, "✓ Sub-agent completed: coder-1"),
      msg("t", 7, "done", "tool")
    ]);
    expect(items.map((item) => (item.kind === "message" ? item.message.id : item.key))).toEqual([
      "u",
      "sa_s",
      "a",
      "t"
    ]);
    const block = items[1] as SubAgentBlock;
    expect(block.content.map((row) => row.id)).toEqual(["p1", "p2"]);
    expect(block.end?.id).toBe("e");
    expect(subAgentBlockStatus(block)).toBe("completed");
  });

  it("keeps parallel agents and reruns apart", () => {
    const result = blocks([
      msg("s1", 1, "▶ Sub-agent started: coder-1 — A"),
      msg("s2", 2, "▶ Sub-agent started: Coder-2 — B"),
      msg("p1", 3, "▸ [coder-1]: workspace_read(a.ts)"),
      msg("p2", 4, "▸ [coder-2]: workspace_read(b.ts)"),
      msg("e1", 5, "✗ Sub-agent failed: coder-1"),
      msg("r1", 6, "▶ Sub-agent started: coder-1 — A again"),
      msg("p3", 7, "▸ [coder-1]: workspace_read(c.ts)")
    ]);
    expect(result.map((block) => [block.key, block.content.map((row) => row.id)])).toEqual([
      ["sa_s1", ["p1"]],
      ["sa_s2", ["p2"]],
      ["sa_r1", ["p3"]]
    ]);
    expect(result.map(subAgentBlockStatus)).toEqual(["failed", "running", "running"]);
  });

  it("leaves orphan progress rows visible when the start is outside the window", () => {
    const items = groupSubAgentMessages([
      msg("p1", 3, "▸ [coder-1]: workspace_read(a.ts)"),
      msg("e1", 4, "✓ Sub-agent completed: coder-1")
    ]);
    expect(items.every((item) => item.kind === "message")).toBe(true);
    expect(items).toHaveLength(2);
  });

  it("never treats assistant prose as a lifecycle notice", () => {
    const items = groupSubAgentMessages([msg("a", 1, "▶ Sub-agent started: me", "assistant")]);
    expect(items[0]?.kind).toBe("message");
  });
});

describe("buildSubAgentRowModel", () => {
  const [running] = blocks([
    msg("s", 1, "▶ Sub-agent started: coder-1 — Fix auth"),
    msg("p", 2, "▸ [coder-1]: workspace_read(src/auth.ts)")
  ]);

  it("prefers the goal and shows a live action that differs from the rail", () => {
    const model = buildSubAgentRowModel(running!, "Editing auth.ts");
    expect(model.title).toBe("Fix auth");
    expect(model.status).toBe("running");
    expect(model.rail.map((step) => step.label)).toEqual(["workspace_read auth.ts"]);
    expect(model.activityLine).toBe("Editing auth.ts");
    expect(model.pendingLabel).toBe("Editing auth.ts");
    expect(model.endedAt).toBeNull();
  });

  it("does not repeat the last step as a raw pending row", () => {
    const model = buildSubAgentRowModel(running!, "workspace_read(src/auth.ts)");
    expect(model.activityLine).toBe("workspace_read auth.ts");
    expect(model.pendingLabel).toBeNull();
  });

  it("falls back to Starting… for a running agent with nothing to show yet", () => {
    const [bare] = blocks([msg("s", 1, "▶ Sub-agent started: coder-1")]);
    const model = buildSubAgentRowModel(bare!);
    expect(model.title).toBe("coder-1");
    expect(model.activityLine).toBe("Starting…");
    expect(model.pendingLabel).toBe("Starting…");
  });

  it("drops live lines once the agent finished", () => {
    const [done] = blocks([
      msg("s", 1, "▶ Sub-agent started: coder-1"),
      msg("e", 2, "✓ Sub-agent completed: coder-1")
    ]);
    const model = buildSubAgentRowModel(done!, "stale action");
    expect(model.status).toBe("completed");
    expect(model.activityLine).toBeNull();
    expect(model.pendingLabel).toBeNull();
    expect(model.endedAt).toBe(0);
  });

  it("humanizes live actions, run time and step counts", () => {
    expect(subAgentLiveActionLabel("workspace_read(battle/game.py)")).toBe(
      "workspace_read game.py"
    );
    expect(subAgentLiveActionLabel("workspace_ls…")).toBe("workspace_ls");
    expect(subAgentLiveActionLabel("workspace_ls(.)")).toBe("workspace_ls");
    expect(subAgentLiveActionLabel("Investigating the route.")).toBe("Investigating the route.");
    expect(subAgentLiveActionLabel("  ")).toBeNull();
    expect(subAgentLiveActionLabel(undefined)).toBeNull();
    expect(subAgentElapsedLabel(0, 42_000)).toBe("42s");
    expect(subAgentElapsedLabel(0, 185_000)).toBe("3m 05s");
    expect(subAgentElapsedLabel(0, 3_720_000)).toBe("1h 02m");
    expect(subAgentElapsedLabel(10, 0)).toBe("0s");
    expect(subAgentStepCountLabel(1)).toBe("1 step");
    expect(subAgentStepCountLabel(9)).toBe("9 steps");
  });

  it("matches live actions by case-insensitive name", () => {
    const active = readActiveSubAgents([
      { id: "c", name: "Coder-1", type: "general", status: "running", currentAction: "x" }
    ]);
    expect(liveActionForSubAgent("coder-1", active)).toBe("x");
    expect(findSubAgent("CODER-1", active)?.type).toBe("general");
    expect(liveActionForSubAgent("other", active)).toBeUndefined();
  });
});

describe("run record (runtime StoreMessage.subAgentRun)", () => {
  const record = {
    agentId: "Glyph",
    name: "Glyph",
    agentType: "explore",
    title: "Map the architecture",
    brief: "Map the architecture and report the main loop.",
    status: "running",
    startedAt: 1_000,
    activity: "Thinking about the loop",
    steps: [
      {
        id: "c1",
        toolName: "workspace_read",
        title: "Read game.py",
        icon: "read",
        phase: "completed",
        startedAt: 2_000
      },
      {
        id: "c2",
        toolName: "workspace_search",
        title: "Grepped",
        subtitle: "battle",
        icon: "search",
        phase: "failed",
        startedAt: 3_000
      },
      { title: "malformed" }
    ],
    omittedSteps: 3,
    usage: { promptTokens: 9_000, completionTokens: 400 }
  };

  it("decodes the record and drops malformed steps", () => {
    const run = readSubAgentRun(record);
    expect(run?.steps.map((step) => [step.label, step.phase, step.icon])).toEqual([
      ["Read game.py", "completed", "read"],
      ["Grepped", "failed", "search"]
    ]);
    expect(run?.usage).toEqual({ promptTokens: 9_000, completionTokens: 400 });
    expect(readSubAgentRun({ ...record, status: "bogus" })).toBeNull();
  });

  it("builds the row model from the record, not from progress rows", () => {
    const start = {
      ...msg("s", 1, "▶ Sub-agent started: Glyph — Map the architecture"),
      subAgentRun: readSubAgentRun(record)!
    };
    const [block] = blocks([start]);
    const model = buildSubAgentRowModel(block!, "stale roster action");
    expect(model.title).toBe("Map the architecture");
    expect(model.brief).toBe("Map the architecture and report the main loop.");
    expect(model.agentType).toBe("explore");
    expect(model.activityLine).toBe("Thinking about the loop");
    expect(model.pendingLabel).toBe("Thinking about the loop");
    expect(model.omittedSteps).toBe(3);
    expect(model.tokens).toBe(9_400);
  });

  it("opens a block from the record whatever the start line says", () => {
    // The start line is runtime display text (it may change or be localized).
    const start = {
      ...msg("s", 1, "Unteragent gestartet: Glyph"),
      subAgentRun: readSubAgentRun(record)!
    };
    const rerun = {
      ...msg("r", 3, "Unteragent gestartet: Glyph"),
      subAgentRun: readSubAgentRun(record)!
    };
    const items = groupSubAgentMessages([start, msg("x", 2, "Compacted 12 messages."), rerun]);
    expect(
      items.map((item) => (item.kind === "subAgent" ? `sa:${item.name}` : item.message.id))
    ).toEqual(["sa:Glyph", "x", "sa:Glyph"]);
    expect(subAgentRunStartName(start)).toBe("Glyph");
    expect(subAgentRunStartName(msg("x", 2, "Compacted 12 messages."))).toBeNull();
    expect(subAgentRunStartName({ ...start, role: "assistant" })).toBeNull();
  });
});

describe("buildSubAgentRowModel with a run record", () => {
  it("keeps the record's steps, icon and agent id", () => {
    const start: ChatMessage = {
      id: "s",
      order: 1,
      role: "system",
      text: "",
      createdAt: 1,
      audience: "user",
      subAgentRun: readSubAgentRun({
        agentId: "a1",
        name: "Latte",
        icon: "latte",
        status: "running",
        startedAt: 1_000,
        steps: [{ id: "x", title: "Read auth.ts", phase: "completed", startedAt: 1_500 }]
      })!
    };
    const model = buildSubAgentRowModel({
      kind: "subAgent",
      key: "sa_s",
      name: "Latte",
      start,
      content: [],
      end: null
    });
    expect(model.rail.map((step) => step.label)).toEqual(["Read auth.ts"]);
    expect(model.icon).toBe("latte");
    expect(model.agentId).toBe("a1");
  });
});
