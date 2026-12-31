import { setLiveMcpServerIds } from "../../tools/mcp-tool-names.js";
import { describe, expect, it } from "vitest";
import { buildTurnCollapsePhrases, turnCollapseFields } from "./build-turn-collapse-summary.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { localizeLiveTurn } from "./localize-wire.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";
import type { PresentationIcon, TurnStepSnapshot } from "../../contracts/presentation-types.js";

/** The presentation icon `resolveToolPresentationIcon` gives these tools. */
const ICONS: Array<[string, PresentationIcon]> = [
  ["workspace_read", "read"],
  ["workspace_replace", "write"],
  ["workspace_create", "write"],
  ["web_search", "web"],
  ["workspace_search", "search"],
  ["shell_", "terminal"],
  ["git_", "git"],
  ["create_document", "document"],
  ["knowledge_", "memory"],
  ["browser_", "browser"],
  ["playwright_", "browser"]
];

function tool(
  id: string,
  toolName: string,
  extra: Partial<TurnStepSnapshot> = {}
): TurnStepSnapshot {
  const icon = ICONS.find(([prefix]) => toolName.startsWith(prefix))?.[1] ?? "tool";
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: toolName,
    summary: "",
    icon,
    toolName,
    ...extra
  };
}

function thought(id: string, extra: Partial<TurnStepSnapshot> = {}): TurnStepSnapshot {
  return {
    id,
    kind: "thinking",
    phase: "completed",
    title: "Thought",
    summary: "",
    icon: "memory",
    startedAt: 1_000,
    completedAt: 13_000,
    thinkingDurationMs: 12_000,
    ...extra
  };
}

function answer(id: string): TurnStepSnapshot {
  return {
    id,
    kind: "answer",
    phase: "completed",
    title: "Answer",
    summary: "Done.",
    icon: "tool"
  };
}

/** A step whose title is the model's own description: a data title with no catalog phrase. */
function described(id: string, title: string, extra: Partial<TurnStepSnapshot> = {}) {
  return tool(id, "shell_run", { title, ...extra });
}

const catalogTitle = { title: phrase("collapse.thinking") };

describe("the edited-files chip", () => {
  const chipsOf = (steps: TurnStepSnapshot[]) =>
    buildTurnGroups(steps).flatMap((group) => group.chips.map((chip) => chip.text));

  it("does not count a card for the user as a file", () => {
    const steps = [
      tool("a", "find_tools", { icon: "search" }),
      tool("b", "draft_email", { icon: "write" }),
      tool("c", "request_user_input", { icon: "write" })
    ];
    expect(chipsOf(steps).join(" ")).not.toContain("Edited");
    expect(chipsOf(steps)).toContain("+2 more");
  });

  it("counts a file edit and an artifact", () => {
    const steps = [
      tool("a", "workspace_replace", { icon: "write", targetPath: "src/tide.ts" }),
      tool("b", "artifact", { icon: "write" })
    ];
    expect(chipsOf(steps)).toContain("Edited 2 files");
  });
});

function chipTexts(steps: TurnStepSnapshot[]): string[] {
  return buildTurnGroups(steps)[0]!.chips.map((chip) => chip.text);
}

describe("buildTurnGroups file counts", () => {
  it("counts a file edited or read several times once", () => {
    const steps = [
      tool("r1", "workspace_read", { targetPath: "notes/plan.md" }),
      tool("r2", "workspace_read", { targetPath: "notes/plan.md" }),
      tool("e1", "workspace_replace", { targetPath: "artifacts/garden/garden.html" }),
      tool("e2", "workspace_replace", { targetPath: "artifacts/garden.html" }),
      tool("e3", "workspace_replace", { targetPath: "artifacts/garden/garden.html" }),
      tool("e4", "workspace_replace", { targetPath: "src/seeds.ts" })
    ];
    const texts = chipTexts(steps);
    expect(texts).toContain("Explored 1 file");
    expect(texts).toContain("Edited 2 files");
  });
});

describe("the sub-agents chip", () => {
  it("counts each agent once, at work or done, however often it is addressed", () => {
    const steps = [
      tool("s1", "spawn_subagent", { subAgentId: "agent-1" }),
      tool("s2", "spawn_subagent", { subAgentId: "agent-2", phase: "running" }),
      tool("m1", "subagent_task", { subAgentId: "agent-1" })
    ];
    expect(chipTexts(steps)).toEqual(["2 sub-agents"]);
  });
});

describe("buildTurnGroups segmentation", () => {
  it("splits at answer steps and keeps answers out of groups", () => {
    const steps = [
      thought("t1"),
      tool("r1", "workspace_read"),
      tool("r2", "workspace_read"),
      answer("a1"),
      tool("w1", "workspace_create"),
      answer("a2")
    ];
    const groups = buildTurnGroups(steps);
    expect(groups.map((group) => group.stepIds)).toEqual([["t1", "r1", "r2"], ["w1"]]);
    expect(groups.map((group) => group.id)).toEqual(["group_t1", "group_w1"]);
  });

  it("returns no group for a turn that is only answers", () => {
    expect(buildTurnGroups([answer("a1")])).toEqual([]);
    expect(buildTurnGroups([])).toEqual([]);
  });

  it("collapses from two tool steps; thinking never counts", () => {
    expect(buildTurnGroups([thought("t1"), tool("a", "workspace_read")])[0]!.collapses).toBe(false);
    expect(buildTurnGroups([thought("t1"), thought("t2")])[0]!.collapses).toBe(false);
    expect(
      buildTurnGroups([tool("a", "workspace_read"), tool("b", "workspace_read")])[0]!.collapses
    ).toBe(true);
  });

  it("leaves outline steps out of groups and their collapse count", () => {
    const [group] = buildTurnGroups([
      tool("t1", "workspace_read"),
      tool("c1", "mark_chapter"),
      tool("s1", "suggest_side_task")
    ]);
    expect(group!.stepIds).toEqual(["t1"]);
    expect(group!.collapses).toBe(false);
  });

  it("keeps a group id when later steps arrive", () => {
    const first = [thought("t1"), tool("a", "workspace_read")];
    const later = [...first, tool("b", "workspace_read"), answer("a1"), tool("c", "web_search")];
    expect(buildTurnGroups(first)[0]!.id).toBe(buildTurnGroups(later)[0]!.id);
    expect(buildTurnGroups(later)[0]!.stepIds).toEqual(["t1", "a", "b"]);
  });
});

describe("buildTurnGroups chips", () => {
  it("counts and orders the settled tools; time leads, edits come first and failures trail", () => {
    const steps = [
      thought("t1"),
      tool("r1", "workspace_read"),
      tool("r2", "workspace_read"),
      tool("s1", "web_search"),
      tool("w1", "workspace_replace"),
      tool("x1", "workspace_create", { phase: "failed" })
    ];
    const chips = buildTurnGroups(steps)[0]!.chips;
    expect(chips.map((chip) => chip.text)).toEqual([
      "Worked 12s",
      "Edited 1 file",
      "Explored 2 files",
      "+1 more",
      "1 failed"
    ]);
    expect(chips.map((chip) => chip.failed)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      true
    ]);
  });

  it("never counts a plan update as an edited file", () => {
    const steps = [
      tool("u1", "update_todo_list", { icon: "write" }),
      tool("w1", "workspace_replace"),
      tool("u2", "update_todo_list", { icon: "write" })
    ];
    expect(chipTexts(steps)).toEqual(["Edited 1 file"]);
  });

  it("omits running and cancelled tools", () => {
    const steps = [
      tool("a", "workspace_read"),
      tool("b", "workspace_read", { phase: "cancelled" }),
      tool("c", "workspace_read", { phase: "running" }),
      tool("d", "workspace_read", { phase: "pending" })
    ];
    expect(chipTexts(steps)).toEqual(["Explored 1 file"]);
  });

  it("says that a Stop cut the group off, not that a call was cut off on the way", () => {
    const stoppedAt = (last: "cancelled" | "completed") => [
      tool("a", "workspace_read"),
      tool("b", "workspace_read", { phase: "cancelled" }),
      tool("c", "workspace_read", { phase: last })
    ];
    expect(buildTurnGroups(stoppedAt("cancelled"))[0]).toMatchObject({ stopped: true });
    expect(chipTexts(stoppedAt("cancelled"))).toEqual(["Explored 1 file", "2 cancelled"]);
    expect(buildTurnGroups(stoppedAt("completed"))[0]).not.toHaveProperty("stopped");
  });

  it("classifies by the step's presentation icon, in header order", () => {
    const steps = [
      tool("1", "shell_run"),
      tool("2", "git_status"),
      tool("4", "create_document"),
      tool("5", "knowledge_search")
    ];
    expect(chipTexts(steps)).toEqual(["1 command", "1 project history step", "1 file", "+1 more"]);
    expect(chipTexts([tool("b", "browser_click"), tool("p", "playwright_snapshot")])).toEqual([
      "2 browser steps"
    ]);
  });

  it("folds chips past the third and the unclassified tools into +N more", () => {
    const steps = [
      tool("1", "workspace_read"),
      tool("2", "web_search"),
      tool("3", "workspace_replace"),
      tool("4", "shell_run"),
      tool("5", "git_log"),
      tool("6", "custom_thing")
    ];
    expect(chipTexts(steps)).toEqual(["Edited 1 file", "Explored 1 file", "1 search", "+3 more"]);
  });

  it("names a group of only unclassified tools by its step count", () => {
    expect(chipTexts([tool("1", "custom_a"), tool("2", "custom_b")])).toEqual(["2 steps"]);
  });

  it("counts connected-server tools per server, sorted by server name", () => {
    const steps = [
      tool("1", "mcp_zed_list", { mcpServer: "Zed" }),
      tool("2", "mcp_atlas_get", { mcpServer: "Atlas" }),
      tool("3", "mcp_atlas_put", { mcpServer: "Atlas" }),
      tool("4", "mcp_old-notes_read")
    ];
    expect(chipTexts(steps)).toEqual(["Atlas, 2 steps", "Old notes, 1 step", "Zed, 1 step"]);
  });

  it("names the server of a stored step by the live ids, so an id with an underscore stays whole", () => {
    const owner = {};
    setLiveMcpServerIds(["team_notes"], owner);
    try {
      expect(chipTexts([tool("1", "mcp_team_notes_list")])).toEqual(["Team notes, 1 step"]);
    } finally {
      setLiveMcpServerIds([], owner);
    }
  });

  it("shows a running thought without a clock so the chips stay equal between ticks", () => {
    const running = thought("t1", {
      phase: "running",
      startedAt: Date.now() - 30_000
    });
    const { completedAt: _drop, ...open } = running;
    const first = buildTurnGroups([open, tool("a", "workspace_read")]);
    expect(first[0]!.chips[0]!.text).toBe("Thinking…");
    expect(buildTurnGroups([open, tool("a", "workspace_read")])).toEqual(first);
  });

  it("gives a thought-only group its duration chip and a quick one 'Thought briefly'", () => {
    expect(chipTexts([thought("t1")])).toEqual(["Thought for 12s"]);
    expect(chipTexts([thought("t1", { thinkingDurationMs: 100 })])).toEqual(["Thought briefly"]);
  });

  it("keeps the turn-level header untouched", () => {
    const steps = [thought("t1"), tool("a", "workspace_read"), tool("b", "workspace_read")];
    expect(turnCollapseFields(steps).collapsePhrases).toEqual(buildTurnCollapsePhrases(steps));
    expect(turnCollapseFields(steps).groups).toEqual(buildTurnGroups(steps));
  });
});

describe("buildTurnGroups headline", () => {
  it("shows the running step's description while it runs", () => {
    const steps = [
      described("a", "Checking the lockfile"),
      described("b", "Running the type check", { phase: "running" })
    ];
    const group = buildTurnGroups(steps)[0]!;
    expect(group.headline).toEqual(textPhrase("Running the type check"));
    expect(group.headlineText).toBe("Running the type check");
  });

  it("has no headline while the running step is not described", () => {
    const steps = [
      described("a", "Checking the lockfile"),
      tool("b", "workspace_read", { phase: "running", phrases: catalogTitle })
    ];
    expect(buildTurnGroups(steps)[0]!.headline).toBeUndefined();
  });

  it("keeps the words for a lone step once it is done", () => {
    const steps = [thought("t"), described("a", "Running the type check")];
    expect(buildTurnGroups(steps)[0]!.headline).toEqual(textPhrase("Running the type check"));
  });

  it("counts every file of a call that edits several", () => {
    const change = (path: string) => ({ path, additions: 1, deletions: 0 });
    const steps = [
      tool("a", "workspace_replace", {
        targetPath: "src/tides.ts",
        fileChanges: [change("src/tides.ts"), change("src/berths.ts"), change("docs/tides.md")]
      }),
      tool("b", "workspace_replace", { targetPath: "src/berths.ts" })
    ];
    expect(buildTurnGroups(steps)[0]!.chips.map((entry) => entry.text)).toEqual(["Edited 3 files"]);
  });

  it("counts every file of a call that reads several, each once", () => {
    const steps = [
      tool("a", "workspace_read", {
        targetPath: "src/tides.ts",
        targetPaths: ["src/tides.ts", "src/berths.ts", "docs/tides.md"]
      }),
      tool("b", "workspace_read", { targetPath: "src/berths.ts" })
    ];
    expect(buildTurnGroups(steps)[0]!.chips.map((entry) => entry.text)).toEqual([
      "Explored 3 files"
    ]);
  });

  it("lets no single call name several finished ones: the activity does", () => {
    const steps = [
      tool("a", "workspace_replace", { phrases: catalogTitle, targetPath: "src/tides.ts" }),
      tool("b", "workspace_replace", { phrases: catalogTitle, targetPath: "src/berths.ts" }),
      described("c", "Re-run the tests after the rename")
    ];
    const group = buildTurnGroups(steps)[0]!;
    expect(group.headline).toBeUndefined();
    expect(group.chips.map((entry) => entry.text)).toEqual(["Edited 2 files", "1 command"]);
  });

  it("has no headline when no step is described", () => {
    const steps = [
      tool("a", "workspace_read", { phrases: catalogTitle }),
      tool("b", "workspace_read", { phrases: catalogTitle })
    ];
    const group = buildTurnGroups(steps)[0]!;
    expect(group.headline).toBeUndefined();
    expect("headlineText" in group).toBe(false);
  });

  it("never reads the wording: a stopped described step has a catalog title and no headline", () => {
    const steps = [
      described("a", "Didn’t work: Checking", { phase: "failed", phrases: catalogTitle })
    ];
    expect(buildTurnGroups(steps)[0]!.headline).toBeUndefined();
  });
});

describe("turn groups on the wire", () => {
  it("localizes headline and chips where they still hold their base rendering", () => {
    const steps = [thought("t1"), tool("a", "workspace_read"), tool("b", "workspace_read")];
    const turn = { turnId: "t", steps, ...turnCollapseFields(steps) };
    const localized = localizeLiveTurn(turn, "de") as { groups: typeof turn.groups };
    expect(localized.groups![0]!.chips.map((chip) => chip.text)).toEqual([
      "12 s gearbeitet",
      "2 Dateien erkundet"
    ]);
    const stale = {
      ...turn,
      groups: [{ ...turn.groups![0]!, chips: [{ ...turn.groups![0]!.chips[1]!, text: "Custom" }] }]
    };
    const kept = localizeLiveTurn(stale, "de") as { groups: typeof turn.groups };
    expect(kept.groups![0]!.chips[0]!.text).toBe("Custom");
  });

  it("renders every chip key in every display locale", () => {
    const steps = [
      tool("1", "workspace_read"),
      tool("2", "web_search"),
      tool("3", "mcp_a_b", { mcpServer: "Atlas" })
    ];
    const turn = { turnId: "t", steps, ...turnCollapseFields(steps) };
    for (const locale of ["de", "es", "fr", "ja", "zh-Hans"]) {
      const out = localizeLiveTurn(turn, locale) as { groups: NonNullable<typeof turn.groups> };
      const texts = out.groups[0]!.chips.map((chip) => chip.text);
      expect(texts).not.toEqual(turn.groups![0]!.chips.map((chip) => chip.text));
      expect(texts.every((text) => text.length > 0)).toBe(true);
    }
  });

  it("keeps the same groups object across live snapshots while nothing changed", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_read", args: { path: "a.ts" } });
    const first = tracker.getPresentation()!;
    const second = tracker.getPresentation()!;
    expect(first.groups).toBeDefined();
    expect(second.groups).toBe(first.groups);
  });
});
