import { describe, expect, it } from "vitest";
import type { ChatMessage } from "./presentation.js";
import { isUserVisible, readChatMessage } from "./presentation.js";
import {
  buildSubAgentRowModel,
  findSubAgent,
  groupSubAgentMessages,
  readActiveSubAgents,
  readSubAgentRun,
  sameSubAgents,
  subAgentElapsedLabel,
  subAgentStepCountLabel,
  subAgentTokensLabel
} from "./sub-agents.js";
import { subAgentTypeLabel } from "./sub-agent-runs.js";

function msg(id: string, order: number, text: string, role: ChatMessage["role"] = "system") {
  return { id, order, role, text, createdAt: 0, audience: "user" } satisfies ChatMessage;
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

describe("row helpers", () => {
  it("formats run time and step counts", () => {
    expect(subAgentElapsedLabel(0, 42_000)).toBe("42s");
    expect(subAgentElapsedLabel(0, 185_000)).toBe("3m 05s");
    expect(subAgentElapsedLabel(0, 3_720_000)).toBe("1h 02m");
    expect(subAgentElapsedLabel(10, 0)).toBe("0s");
    expect(subAgentStepCountLabel(1)).toBe("1 step");
    expect(subAgentStepCountLabel(9)).toBe("9 steps");
  });

  it("matches roster entries by case-insensitive name", () => {
    const active = readActiveSubAgents([
      { id: "c", name: "Coder-1", type: "general", status: "running" }
    ]);
    expect(findSubAgent("CODER-1", active)?.type).toBe("general");
    expect(findSubAgent("other", active)).toBeUndefined();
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

  it("builds the row model from the record", () => {
    const model = buildSubAgentRowModel(readSubAgentRun(record)!);
    expect(model.title).toBe("Map the architecture");
    expect(model.brief).toBe("Map the architecture and report the main loop.");
    expect(model.agentType).toBe("explore");
    expect(model.activityLine).toBe("Thinking about the loop");
    expect(model.pendingLabel).toBe("Thinking about the loop");
    expect(model.omittedSteps).toBe(3);
    expect(model.tokens).toBe(9_400);
    expect(subAgentTypeLabel(model)).toBe("Explore");
  });

  it("names the agent file a run was started as in place of its built-in kind", () => {
    const run = readSubAgentRun({ ...record, definition: "menu-checker" })!;
    expect(subAgentTypeLabel(buildSubAgentRowModel(run))).toBe("menu-checker");
  });

  it("drops the live lines once the run ended", () => {
    const run = readSubAgentRun({ ...record, status: "completed", endedAt: 9_000 })!;
    const model = buildSubAgentRowModel(run);
    expect(model.activityLine).toBeNull();
    expect(model.pendingLabel).toBeNull();
    expect(model.endedAt).toBe(9_000);
  });

  it("draws a restored run from its start row and hides the consumed control rows", () => {
    const rows = [
      {
        id: "s",
        order: 1,
        role: "system",
        text: "▶ Sub-agent started: Glyph — Map the architecture",
        createdAt: 1,
        subAgentRun: record
      },
      {
        id: "p",
        order: 2,
        role: "system",
        text: "▸ [Glyph]: workspace_read(game.py)",
        createdAt: 2,
        audience: "control"
      },
      {
        id: "e",
        order: 3,
        role: "system",
        text: "✓ Sub-agent completed: Glyph",
        createdAt: 3,
        audience: "control"
      }
    ];
    const visible = rows
      .map((row) => readChatMessage(row))
      .filter((row): row is ChatMessage => row !== null && isUserVisible(row));
    const items = groupSubAgentMessages(visible);
    expect(items.map((item) => (item.kind === "subAgent" ? item.key : item.message.id))).toEqual([
      "sa_s"
    ]);
  });

  it("opens a block only for a system row with a record", () => {
    const run = readSubAgentRun(record)!;
    const items = groupSubAgentMessages([
      { ...msg("s", 1, "Unteragent gestartet: Glyph"), subAgentRun: run },
      msg("x", 2, "Compacted 12 messages."),
      { ...msg("a", 3, "done", "assistant"), subAgentRun: run }
    ]);
    expect(items.map((item) => item.kind)).toEqual(["subAgent", "message", "message"]);
  });
});

describe("subAgentTokensLabel", () => {
  it.each([
    [999, "999 tokens"],
    [12_345, "12.3k tokens"],
    [999_949, "999.9k tokens"],
    [999_950, "1.0M tokens"],
    [2_830_400, "2.8M tokens"]
  ])("writes %i as %s", (tokens, label) => {
    expect(subAgentTokensLabel(tokens)).toBe(label);
  });
});
