import { describe, expect, it } from "vitest";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import {
  computeHistoryOptimizationReplacements,
  isActiveWriteWindow,
  largeResultCharLimit,
  leadingToolOwner,
  mergeHistoryOptimizationReplacements,
  reseatDroppedSkillBodies,
  resolveOptimizationCheckpoint
} from "./history-aging-policy.js";
import { wrapSkillBody } from "../../../skills/skill-history.js";
import { FILE_WRITE_TOOLS } from "../../../tools/tool-effects.js";

function toolCall(id: string, name: string, args: Record<string, unknown>) {
  return { id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } };
}

function makeReadHistory(
  reads: { path: string; content: string; callId: string }[]
): ProviderMessage[] {
  const messages: ProviderMessage[] = [
    { role: "user", content: "Build a game" },
    { role: "assistant", content: "Sure, let me read the files." }
  ];
  for (const r of reads) {
    messages.push({
      role: "assistant",
      content: "",
      tool_calls: [toolCall(r.callId, "workspace_read", { path: r.path })]
    });
    messages.push({
      role: "tool",
      tool_call_id: r.callId,
      content: r.content
    });
    messages.push({ role: "assistant", content: `I read ${r.path}.` });
  }
  return messages;
}

describe("File-Read forward dedup (3-09)", () => {
  it("stubs the NEWER read when content is unchanged (forward dedup)", () => {
    const content = "x".repeat(600);
    const messages = makeReadHistory([
      { path: "src/main.ts", content, callId: "c1" },
      { path: "src/main.ts", content, callId: "c2" }
    ]);
    const replacements = computeHistoryOptimizationReplacements(messages);

    // The first read (index 3, tool result of c1) must be KEPT.
    expect(replacements.has(3)).toBe(false);
    // The second read (index 6, tool result of c2) must be STUBBED.
    expect(replacements.has(6)).toBe(true);
    expect(replacements.get(6)).toContain("unchanged");
    expect(replacements.get(6)).toContain("workspace_read it again"); // 1-indexed: index 3 + 1 = 4
  });

  it("stubs the OLDER read when content changed (file was edited)", () => {
    const messages = makeReadHistory([
      { path: "src/main.ts", content: "a".repeat(600), callId: "c1" },
      { path: "src/main.ts", content: "b".repeat(600), callId: "c2" }
    ]);
    const replacements = computeHistoryOptimizationReplacements(messages);

    // Old read (index 3) stubbed — file changed, latest version matters.
    expect(replacements.has(3)).toBe(true);
    expect(replacements.get(3)).toContain("modified");
    // New read (index 6) kept.
    expect(replacements.has(6)).toBe(false);
  });

  it("does not stub reads shorter than 500 chars", () => {
    const content = "short";
    const messages = makeReadHistory([
      { path: "src/tiny.ts", content, callId: "c1" },
      { path: "src/tiny.ts", content, callId: "c2" }
    ]);
    const replacements = computeHistoryOptimizationReplacements(messages);
    expect(replacements.size).toBe(0);
  });

  it("handles three reads: unchanged → unchanged chains forward", () => {
    const content = "y".repeat(700);
    const messages = makeReadHistory([
      { path: "f.ts", content, callId: "c1" },
      { path: "f.ts", content, callId: "c2" },
      { path: "f.ts", content, callId: "c3" }
    ]);
    const replacements = computeHistoryOptimizationReplacements(messages);

    // First read kept, second and third stubbed pointing to first.
    expect(replacements.has(3)).toBe(false);
    expect(replacements.has(6)).toBe(true);
    expect(replacements.has(9)).toBe(true);
    expect(replacements.get(6)).toContain("workspace_read it again");
    expect(replacements.get(9)).toContain("workspace_read it again");
  });

  it("handles changed then unchanged: old stubbed, middle kept, third stubs to middle", () => {
    const v1 = "v1-content-" + "x".repeat(600);
    const v2 = "v2-content-" + "x".repeat(600);
    const messages = makeReadHistory([
      { path: "f.ts", content: v1, callId: "c1" },
      { path: "f.ts", content: v2, callId: "c2" },
      { path: "f.ts", content: v2, callId: "c3" }
    ]);
    const replacements = computeHistoryOptimizationReplacements(messages);

    // v1→v2 change: old (index 3) stubbed, v2 at index 6 kept.
    expect(replacements.has(3)).toBe(true);
    expect(replacements.get(3)).toContain("modified");
    // v2→v2 unchanged: third (index 9) stubbed pointing to index 6.
    expect(replacements.has(6)).toBe(false);
    expect(replacements.has(9)).toBe(true);
    expect(replacements.get(9)).toContain("workspace_read it again"); // index 6 + 1
  });
});

describe("3-08 Positions-Gate (tail-only rewrites)", () => {
  function makeTwoReadsWithFiller(opts: {
    fillerCount: number;
    path: string;
    content1: string;
    content2: string;
    callId1: string;
    callId2: string;
  }): ProviderMessage[] {
    const messages: ProviderMessage[] = [
      { role: "user", content: "Build a game" },
      { role: "assistant", content: "Sure, let me read the files." },
      // read 1
      {
        role: "assistant",
        content: "",
        tool_calls: [toolCall(opts.callId1, "workspace_read", { path: opts.path })]
      },
      { role: "tool", tool_call_id: opts.callId1, content: opts.content1 },
      { role: "assistant", content: `I read ${opts.path}.` }
    ];

    for (let i = 0; i < opts.fillerCount; i++) {
      messages.push({ role: "system", content: `filler ${i}` });
    }

    // read 2
    messages.push(
      {
        role: "assistant",
        content: "",
        tool_calls: [toolCall(opts.callId2, "workspace_read", { path: opts.path })]
      },
      { role: "tool", tool_call_id: opts.callId2, content: opts.content2 },
      { role: "assistant", content: `I read ${opts.path}.` }
    );

    return messages;
  }

  it("blocks stubbing the OLD read when content changed and old index is outside the tail window", () => {
    const c1 = "a".repeat(600);
    const c2 = "b".repeat(600);
    const fillerCount = 60; // makes history length >= 50 so the gate is active

    const messages = makeTwoReadsWithFiller({
      fillerCount,
      path: "src/main.ts",
      content1: c1,
      content2: c2,
      callId1: "c1",
      callId2: "c2"
    });

    // For this helper, indices are stable:
    // index 3 = tool result of the OLD read; index 6 + fillerCount = tool result of the NEW read.
    const oldIdx = 3;
    const newIdx = 6 + fillerCount;

    const replacements = computeHistoryOptimizationReplacements(messages);
    expect(replacements.has(oldIdx)).toBe(false);
    expect(replacements.has(newIdx)).toBe(false);
    expect(replacements.size).toBe(0);
  });

  it("allows stubbing the NEW read when content is unchanged and new index is inside the tail window", () => {
    const content = "x".repeat(600);
    const fillerCount = 60;

    const messages = makeTwoReadsWithFiller({
      fillerCount,
      path: "src/main.ts",
      content1: content,
      content2: content,
      callId1: "c1",
      callId2: "c2"
    });

    const newIdx = 6 + fillerCount;

    const replacements = computeHistoryOptimizationReplacements(messages);
    expect(replacements.size).toBe(1);
    expect(replacements.has(newIdx)).toBe(true);
    expect(replacements.get(newIdx)).toContain("unchanged");
  });
});

describe("File-Read dedup keys on the window, not the path", () => {
  function twoWindowsOneTurn(args2: Record<string, unknown>): ProviderMessage[] {
    return [
      { role: "user", content: "Review big.ts" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          toolCall("w1", "workspace_read", { path: "big.ts", offset: 1 }),
          toolCall("w2", "workspace_read", { path: "big.ts", ...args2 })
        ]
      },
      { role: "tool", tool_call_id: "w1", content: "a".repeat(600) },
      { role: "tool", tool_call_id: "w2", content: "b".repeat(600) },
      { role: "assistant", content: "Read both." }
    ];
  }

  it("keeps both windows of one file read in the same turn", () => {
    const replacements = computeHistoryOptimizationReplacements(twoWindowsOneTurn({ offset: 801 }));
    expect(replacements.size).toBe(0);
  });

  it("keeps a document page and another page of the same file apart", () => {
    const replacements = computeHistoryOptimizationReplacements(
      twoWindowsOneTurn({ path: "Report.pdf#p=4" })
    );
    expect(replacements.size).toBe(0);
  });

  it("still stubs the older read when the same window is re-read after a change", () => {
    const replacements = computeHistoryOptimizationReplacements(twoWindowsOneTurn({ offset: 1 }));
    expect(replacements.get(2)).toContain("Older version of big.ts pruned");
    expect(replacements.has(3)).toBe(false);
  });
});

describe("resolveOptimizationCheckpoint KV safety", () => {
  it("keeps prior stubs when a later recompute would drop them (no un-prune)", () => {
    const content = "x".repeat(600);
    const messages = makeReadHistory([
      { path: "src/main.ts", content, callId: "c1" },
      { path: "src/main.ts", content, callId: "c2" }
    ]);

    const first = resolveOptimizationCheckpoint(messages, null, 1, 8);
    expect(first.replacements.has(6)).toBe(true);
    expect(messages[6]?.content).toContain("unchanged");

    // Simulate position-gate / recompute that no longer emits the mid-history stub.
    const merged = mergeHistoryOptimizationReplacements({
      previous: first.replacements,
      fresh: new Map(),
      servedPrefixLength: first.servedPrefixLength
    });
    expect(merged.has(6)).toBe(true);

    const later = resolveOptimizationCheckpoint(
      messages,
      {
        ...first,
        // Force epoch recompute with an empty fresh map path via turnCount rewind trick:
        // use a checkpoint whose replacements still have the stub; epoch elapsed.
        turnCount: 0,
        replacements: new Map(first.replacements)
      },
      1,
      1
    );
    expect(later.replacements.has(6)).toBe(true);
  });

  it("stubs a new duplicate on first assemble, then never rewrites that index again", () => {
    const content = "y".repeat(700);
    const base = makeReadHistory([{ path: "f.ts", content, callId: "c1" }]);
    const first = resolveOptimizationCheckpoint(base, null, 1, 8);
    expect(first.replacements.size).toBe(0);
    expect(first.servedPrefixLength).toBe(base.length);

    const withDup = makeReadHistory([
      { path: "f.ts", content, callId: "c1" },
      { path: "f.ts", content, callId: "c2" }
    ]);
    // Restore full content at index 3 (first read) — copy from fresh history.
    const second = resolveOptimizationCheckpoint(withDup, first, 1, 8);
    expect(second.replacements.has(6)).toBe(true);
    expect(second.replacements.has(3)).toBe(false);
    expect(withDup[6]?.content).toContain("unchanged");

    // Later epoch must not clear the stub even if fresh compute omits it.
    const thirdHistory = withDup.map((m) => ({ ...m }));
    // Put full content back at 6 to prove resolve re-applies the checkpoint stub.
    thirdHistory[6] = { ...thirdHistory[6]!, content };
    const third = resolveOptimizationCheckpoint(thirdHistory, { ...second, turnCount: 0 }, 1, 1);
    expect(third.replacements.has(6)).toBe(true);
    expect(thirdHistory[6]?.content).toContain("unchanged");
  });

  it("refuses to newly stub an index that was already served as full content", () => {
    const content = "z".repeat(700);
    const withDup = makeReadHistory([
      { path: "f.ts", content, callId: "c1" },
      { path: "f.ts", content, callId: "c2" }
    ]);

    // First assemble without running dedup stubs (empty replacements), freeze prefix.
    const servedFull: ReturnType<typeof resolveOptimizationCheckpoint> = {
      structureVersion: 1,
      turnCount: withDup.filter((m) => m.role === "user" || m.role === "assistant").length,
      replacements: new Map(),
      servedPrefixLength: withDup.length
    };

    const next = resolveOptimizationCheckpoint(withDup, { ...servedFull, turnCount: 0 }, 1, 1);
    // Index 6 was already served full — must not stub now (would break LCP).
    expect(next.replacements.has(6)).toBe(false);
    expect(withDup[6]?.content).toBe(content);
  });

  it("resets replacements when structureVersion changes (compaction)", () => {
    const content = "w".repeat(600);
    const messages = makeReadHistory([
      { path: "a.ts", content, callId: "c1" },
      { path: "a.ts", content, callId: "c2" }
    ]);
    const first = resolveOptimizationCheckpoint(messages, null, 1, 8);
    expect(first.replacements.has(6)).toBe(true);

    const afterCompact = [{ role: "user" as const, content: "continue" }];
    const reset = resolveOptimizationCheckpoint(afterCompact, first, 2, 8);
    expect(reset.structureVersion).toBe(2);
    expect(reset.replacements.size).toBe(0);
    expect(reset.servedPrefixLength).toBe(afterCompact.length);
  });
});

/** Two tool results (6k and 12k chars) followed by enough turns to age both past the limit. */
function makeAgedLargeResultHistory(extraTurns = 26): {
  messages: ProviderMessage[];
  midIdx: number;
  bigIdx: number;
} {
  const messages: ProviderMessage[] = [{ role: "user", content: "Survey the logs" }];
  const indices: number[] = [];
  for (const [callId, size] of [
    ["c1", 6_000],
    ["c2", 12_000]
  ] as const) {
    messages.push({
      role: "assistant",
      content: "",
      tool_calls: [toolCall(callId, "shell_task", { command: `cat ${callId}.log` })]
    });
    indices.push(messages.length);
    messages.push({ role: "tool", tool_call_id: callId, content: "l".repeat(size) });
  }
  for (let i = 0; i < extraTurns; i++) {
    messages.push({
      role: i % 2 === 0 ? "assistant" : "user",
      content: `follow-up ${i}`
    });
  }
  return { messages, midIdx: indices[0]!, bigIdx: indices[1]! };
}

describe("large-result aging scales with the prompt budget", () => {
  it("is the base limit at the default window and when the budget is unknown", () => {
    expect(largeResultCharLimit(undefined)).toBe(8_000);
    expect(largeResultCharLimit(DEFAULT_MAX_CONTEXT_TOKENS)).toBe(8_000);
  });

  it("stubs only the result above the default limit at the default window", () => {
    const { messages, midIdx, bigIdx } = makeAgedLargeResultHistory();
    for (const budget of [undefined, DEFAULT_MAX_CONTEXT_TOKENS]) {
      const replacements = computeHistoryOptimizationReplacements(messages, budget);
      expect(replacements.has(midIdx)).toBe(false);
      expect(replacements.get(bigIdx)).toContain("12000 chars");
    }
  });

  it("keeps both results when the window doubles (16k limit)", () => {
    const { messages } = makeAgedLargeResultHistory();
    const replacements = computeHistoryOptimizationReplacements(
      messages,
      DEFAULT_MAX_CONTEXT_TOKENS * 2
    );
    expect(replacements.size).toBe(0);
  });

  it("stubs both results when the window halves (4k limit)", () => {
    const { messages, midIdx, bigIdx } = makeAgedLargeResultHistory();
    const replacements = computeHistoryOptimizationReplacements(
      messages,
      DEFAULT_MAX_CONTEXT_TOKENS / 2
    );
    expect(replacements.get(midIdx)).toContain("6000 chars");
    expect(replacements.has(bigIdx)).toBe(true);
  });

  it("keeps the age limit: a young large result stays whatever the budget", () => {
    const { messages } = makeAgedLargeResultHistory(4);
    const replacements = computeHistoryOptimizationReplacements(messages, 8_192);
    expect(replacements.size).toBe(0);
  });
});

describe("a loaded skill body is not an aged large result", () => {
  it("never stubs a skill body, however old and large, while a bulky read still is", () => {
    const { messages, bigIdx } = makeAgedLargeResultHistory();
    const body = wrapSkillBody("kiln-glazing", `## SKILL: Kiln\n${"Dip twice. ".repeat(2_000)}`);
    messages[bigIdx] = { role: "tool", tool_call_id: "c2", content: `Loaded.\n\n${body}` };
    const replacements = computeHistoryOptimizationReplacements(
      messages,
      DEFAULT_MAX_CONTEXT_TOKENS
    );
    expect(replacements.has(bigIdx)).toBe(false);
    expect(replacements.size).toBe(0);
  });

  it("re-seats active bodies as system messages and skips what is no longer active", () => {
    const body = wrapSkillBody("kiln-glazing", "## SKILL: Kiln\nDip twice.");
    const messages: ProviderMessage[] = [
      { role: "assistant", content: "", tool_calls: [toolCall("c1", "load_skill", {})] },
      { role: "tool", tool_call_id: "c1", content: `Loaded.\n\n${body}` },
      { role: "assistant", content: "ok" }
    ];
    expect(reseatDroppedSkillBodies(messages, 2, new Set(["kiln-glazing"]))).toEqual([
      { role: "system", content: body }
    ]);
    expect(reseatDroppedSkillBodies(messages, 2, new Set())).toEqual([]);
  });
});

describe("a budget change between turns cannot rewrite served history", () => {
  const DEFAULT = DEFAULT_MAX_CONTEXT_TOKENS;

  it("never newly stubs a served index when the window shrinks", () => {
    const { messages, midIdx } = makeAgedLargeResultHistory();
    const first = resolveOptimizationCheckpoint(messages, null, 1, 8, DEFAULT);
    expect(first.replacements.has(midIdx)).toBe(false);
    const servedBytes = messages.map((m) => m.content);

    const grown: ProviderMessage[] = [
      ...messages.map((m) => ({ ...m })),
      { role: "user", content: "next" },
      { role: "assistant", content: "ok" }
    ];
    const second = resolveOptimizationCheckpoint(grown, first, 1, 8, DEFAULT / 4);
    expect(second.replacements.has(midIdx)).toBe(false);
    expect(grown.slice(0, messages.length).map((m) => m.content)).toEqual(servedBytes);
  });

  it("never un-stubs an index when the window grows", () => {
    const { messages, midIdx, bigIdx } = makeAgedLargeResultHistory();
    const first = resolveOptimizationCheckpoint(messages, null, 1, 8, DEFAULT / 2);
    expect(first.replacements.has(midIdx)).toBe(true);
    const servedBytes = messages.map((m) => m.content);

    const grown: ProviderMessage[] = [
      ...makeAgedLargeResultHistory().messages,
      { role: "user", content: "next" },
      { role: "assistant", content: "ok" }
    ];
    // Epoch elapsed + a much larger window: fresh compute would stub nothing.
    const second = resolveOptimizationCheckpoint(
      grown,
      { ...first, turnCount: 0 },
      1,
      1,
      DEFAULT * 4
    );
    expect(second.replacements.has(midIdx)).toBe(true);
    expect(second.replacements.has(bigIdx)).toBe(true);
    expect(grown.slice(0, messages.length).map((m) => m.content)).toEqual(servedBytes);
  });

  it("applies the current budget at a structural rewrite (compaction / restore)", () => {
    const { messages, midIdx } = makeAgedLargeResultHistory();
    const first = resolveOptimizationCheckpoint(messages, null, 1, 8, DEFAULT);
    expect(first.replacements.has(midIdx)).toBe(false);

    const restored = makeAgedLargeResultHistory().messages;
    const second = resolveOptimizationCheckpoint(restored, first, 2, 8, DEFAULT / 2);
    expect(second.replacements.has(midIdx)).toBe(true);
    expect(second.servedPrefixLength).toBe(restored.length);
  });
});

describe("leadingToolOwner", () => {
  const call = (id: string) => toolCall(id, "workspace_read", { path: `${id}.ts` });
  const tool = (id: string): ProviderMessage => ({
    role: "tool",
    tool_call_id: id,
    content: "body"
  });
  const history: ProviderMessage[] = [
    { role: "user", content: "go" },
    { role: "assistant", content: "reading", tool_calls: [call("a"), call("b"), call("c")] },
    tool("a"),
    tool("b"),
    tool("c"),
    { role: "assistant", content: "done" }
  ];

  it("returns the owner narrowed to the calls whose results the window keeps", () => {
    const owner = leadingToolOwner(history, 3);
    expect(owner).toMatchObject({ role: "assistant", content: "reading" });
    expect(owner?.tool_calls?.map((c) => c.id)).toEqual(["b", "c"]);
    // The stored message is left alone.
    expect(history[1]!.tool_calls).toHaveLength(3);
  });

  it("returns null when the window opens on anything but a tool result", () => {
    expect(leadingToolOwner(history, 1)).toBeNull();
    expect(leadingToolOwner(history, 5)).toBeNull();
  });

  it("returns null for tool results without an owner in history", () => {
    const orphans: ProviderMessage[] = [
      { role: "system", content: "bridge" },
      tool("x"),
      tool("y")
    ];
    expect(leadingToolOwner(orphans, 2)).toBeNull();
  });
});

describe("isActiveWriteWindow", () => {
  const callsOf = (name: string, count: number): ProviderMessage[] =>
    Array.from({ length: count }, (_, i) => ({
      role: "assistant" as const,
      content: "",
      tool_calls: [toolCall(`c${i}`, name, { path: `out/${i}.txt`, content: "x" })]
    }));

  it("counts every file-writing tool of the effects registry", () => {
    const classic = new Set([
      "workspace_create",
      "workspace_replace",
      "workspace_append",
      "workspace_edit_anchored",
      "workspace_write"
    ]);
    const other = [...FILE_WRITE_TOOLS].find((name) => !classic.has(name))!;
    expect(isActiveWriteWindow(callsOf(other, 5))).toBe(true);
    expect(isActiveWriteWindow(callsOf(other, 4))).toBe(false);
    expect(isActiveWriteWindow(callsOf("workspace_read", 8))).toBe(false);
  });
});
