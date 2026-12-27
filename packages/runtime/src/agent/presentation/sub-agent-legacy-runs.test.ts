import { describe, expect, it } from "vitest";

import type { StoreMessage } from "../../contracts/store-message.js";
import { restoreSessionMessages } from "../../sessions/session-restore.js";
import { toFullProviderHistoryMessages, toProviderHistoryMessages } from "../history-utils.js";
import { MAX_SUB_AGENT_RUN_STEPS } from "./sub-agent-run.js";
import { backfillLegacySubAgentRuns, isLegacySubAgentRow } from "./sub-agent-legacy-runs.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";

type Row = Partial<StoreMessage> & Pick<StoreMessage, "role" | "text">;

function rows(...entries: (string | Row)[]): StoreMessage[] {
  return entries.map((entry, i) => ({
    id: `m${i}`,
    order: i + 1,
    createdAt: 1_000 + i,
    ...(typeof entry === "string" ? { role: "system" as const, text: entry } : entry)
  }));
}

const runsOf = (messages: readonly StoreMessage[]) =>
  messages.flatMap((message) => (message.subAgentRun ? [message.subAgentRun] : []));
const hidden = (messages: readonly StoreMessage[]) =>
  messages.filter((message) => message.audience === "control").map((message) => message.id);

describe("stored sub-agent lines", () => {
  it("builds one record per agent from interleaved lines", () => {
    const out = backfillLegacySubAgentRuns(
      rows(
        "▶ Sub-agent started: Otter — chart the harbour",
        "▶ Sub-agent started: Heron — count the piers",
        "▸ [Otter]: workspace_read(docs/harbour.md)",
        "▸ [heron]: web_search(pier inventory)",
        "▸ [Otter]: workspace_search…",
        "✗ Sub-agent failed: Heron",
        "✓ Sub-agent completed: Otter"
      )
    );
    const [otter, heron] = runsOf(out);
    expect(otter).toMatchObject({
      agentId: "legacy_m0",
      name: "Otter",
      title: "chart the harbour",
      brief: "chart the harbour",
      status: "completed",
      startedAt: 1_000,
      endedAt: 1_006
    });
    // The notices never said which kind of agent ran.
    expect(otter).not.toHaveProperty("agentType");
    expect(otter!.icon).toBeTruthy();
    expect(otter!.activity).toBeUndefined();
    expect(otter!.steps.map((step) => [step.id, step.toolName, step.phase])).toEqual([
      ["m2", "workspace_read", "completed"],
      ["m4", "workspace_search", "completed"]
    ]);
    expect(otter!.steps[0]!.subtitle).toContain("harbour.md");
    expect(otter!.steps[0]!.icon).toBe("read");
    expect(heron).toMatchObject({ status: "failed", endedAt: 1_005 });
    expect(heron!.steps.map((step) => step.id)).toEqual(["m3"]);
    expect(hidden(out)).toEqual(["m2", "m3", "m4", "m5", "m6"]);
    expect(out).toHaveLength(7);
  });

  it("closes a run without an end line as interrupted, at its last line", () => {
    const [run] = runsOf(
      backfillLegacySubAgentRuns(
        rows("▶ Sub-agent started: Wren", "▸ [Wren]: glob_file_search(**/*.csv)")
      )
    );
    expect(run).toMatchObject({ status: "interrupted", title: "", brief: "", endedAt: 1_001 });
  });

  it("opens a new run for a later start of the same name", () => {
    const out = backfillLegacySubAgentRuns(
      rows(
        "▶ Sub-agent started: Wren — first pass",
        "▸ [Wren]: workspace_read(a.txt)",
        "▶ Sub-agent started: Wren — second pass",
        "▸ [Wren]: workspace_read(b.txt)",
        "⚠ Sub-agent interrupted: Wren"
      )
    );
    expect(runsOf(out).map((run) => [run.agentId, run.status, run.steps.map((s) => s.id)])).toEqual(
      [
        ["legacy_m0", "interrupted", ["m1"]],
        ["legacy_m2", "interrupted", ["m3"]]
      ]
    );
  });

  it.each([
    ["▶ Sub-agent [Lark]", "▸ [Lark]: run_analysis(t.csv)", "✓ Sub-agent completed: [Lark]"],
    ["▶ Sub-agent Lark", "▸ [Lark]: run_analysis", "✓ Sub-agent completed: Lark"],
    ["▶ Sub-agent started: [Lark]", "▸ [Lark]: run_analysis…", "✓ Sub-agent completed: [Lark]"]
  ])("reads the name spelling of %s", (start, step, end) => {
    const out = backfillLegacySubAgentRuns(rows(start, step, end));
    expect(runsOf(out)[0]).toMatchObject({ name: "Lark", status: "completed" });
    expect(runsOf(out)[0]!.steps).toHaveLength(1);
    expect(hidden(out)).toEqual(["m1", "m2"]);
  });

  it("keeps the newest steps past the cap and counts the rest", () => {
    const steps = Array.from(
      { length: MAX_SUB_AGENT_RUN_STEPS + 3 },
      (_, i) => `▸ [Lark]: workspace_read(f${i}.txt)`
    );
    const [run] = runsOf(backfillLegacySubAgentRuns(rows("▶ Sub-agent started: Lark", ...steps)));
    expect(run!.steps).toHaveLength(MAX_SUB_AGENT_RUN_STEPS);
    expect(run!.omittedSteps).toBe(3);
    expect(run!.steps[0]!.id).toBe("m4");
  });

  it("leaves prose and lines that only almost match readable and untouched", () => {
    const messages = rows(
      "▶ Sub-agent started: Lark",
      "▸ [Lark]: the second table looks older",
      "▸ [Lark]: workspace_read(a.txt) and more",
      "▸ Lark: workspace_read(a.txt)",
      "▸ [Lark] workspace_read(a.txt)",
      "▸ [Finch]: workspace_read(a.txt)",
      "✓ Sub-agent completed: Finch",
      "▶ Sub-agents are busy",
      "Sub-agent started: Finch",
      { role: "assistant", text: "▶ Sub-agent started: Finch" }
    );
    const out = backfillLegacySubAgentRuns(messages);
    expect(runsOf(out)).toHaveLength(1);
    expect(runsOf(out)[0]!.steps).toEqual([]);
    out.slice(1).forEach((message, i) => expect(message).toBe(messages[i + 1]));
  });

  it("never touches a stored run record and ends a same-named legacy run there", () => {
    const record = {
      agentId: "agent-4",
      name: "Lark",
      agentType: "explore" as const,
      title: "t",
      brief: "b",
      status: "completed" as const,
      startedAt: 1,
      steps: []
    };
    const messages = rows(
      "▶ Sub-agent started: Lark",
      { role: "system", text: "▶ Sub-agent started: Lark", subAgentRun: record },
      "▸ [Lark]: workspace_read(a.txt)",
      "✓ Sub-agent completed: Lark"
    );
    const out = backfillLegacySubAgentRuns(messages);
    expect(out[1]).toBe(messages[1]);
    expect(runsOf(out)[0]!.steps).toEqual([]);
    expect(hidden(out)).toEqual([]);
  });

  it("asks a paged read for the whole transcript only for lines that shape a run", () => {
    const [start, step, prose] = rows(
      "▶ Sub-agent started: Lark",
      "▸ [Lark]: run_analysis",
      "▸ [Lark]: half way there"
    );
    expect([start!, step!, prose!].map(isLegacySubAgentRow)).toEqual([true, true, false]);
    expect(isLegacySubAgentRow({ ...step!, audience: "control" })).toBe(false);
  });
});

describe("migrating a chat with stored sub-agent lines", () => {
  const chat = () =>
    rows(
      { role: "user", text: "send a helper to the harbour" },
      {
        role: "assistant",
        text: "",
        toolCalls: [
          {
            id: "c1",
            type: "function",
            function: { name: "spawn_subagent", arguments: '{"prompt":"chart the harbour"}' }
          }
        ]
      },
      "▶ Sub-agent started: Otter — chart the harbour",
      "▸ [Otter]: workspace_read(docs/harbour.md)",
      "✓ Sub-agent completed: Otter",
      { role: "tool", text: "done", toolName: "spawn_subagent", toolCallId: "c1" },
      { role: "assistant", text: "Charted." },
      { role: "user", text: "thanks" }
    );

  it("links the record to its spawn step and is a no-op the second time", () => {
    const first = migrateTurnPresentations(chat());
    expect(first.changed).toBe(true);
    expect(runsOf(first.messages)[0]!.spawnToolCallId).toBe("c1");
    expect(first.messages[5]!.presentation?.subAgentId).toBe("legacy_m2");
    expect(migrateTurnPresentations(first.messages).changed).toBe(false);
    const reloaded = restoreSessionMessages(JSON.parse(JSON.stringify(first.messages)));
    expect(migrateTurnPresentations(reloaded).changed).toBe(false);
  });

  it("keeps what the model reads, including for the rows set to control", () => {
    const before = chat();
    const after = migrateTurnPresentations(before).messages;
    expect(hidden(after)).toEqual(["m3", "m4"]);
    for (const project of [
      toFullProviderHistoryMessages,
      (state: Parameters<typeof toFullProviderHistoryMessages>[0]) =>
        toProviderHistoryMessages(state, 10)
    ]) {
      expect(project({ messages: after } as never)).toEqual(project({ messages: before } as never));
    }
  });
});
