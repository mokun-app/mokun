import { describe, expect, it } from "vitest";
import { buildCompactionDigest } from "./compaction-digest.js";
import { formatStructuredContextBridge } from "../agent/orchestrator/context-bridge-render.js";
import type { StructuredBridgeSeed } from "../agent/orchestrator/context-bridge.js";

const seed = (over: Partial<StructuredBridgeSeed>): StructuredBridgeSeed =>
  ({
    goals: [],
    constraints: [],
    done: [],
    inProgress: [],
    blocked: [],
    decisions: [],
    nextSteps: [],
    criticalFacts: [],
    envConfigNames: [],
    files: [],
    toolReceipts: [],
    ...over
  }) as unknown as StructuredBridgeSeed;

describe("buildCompactionDigest", () => {
  it("drops empty markers, empty sections and the container heading", () => {
    const summary = formatStructuredContextBridge(
      seed({ goals: ["Port the parser"], done: ["Read the spec"], files: ["src/a.ts"] })
    );
    expect(buildCompactionDigest(summary)).toEqual([
      { heading: "Goal", items: ["Port the parser"] },
      { heading: "Done", items: ["Read the spec"] },
      { heading: "Relevant Files", items: ["src/a.ts: referenced in compacted region"], code: true }
    ]);
  });

  it("returns [] when only markers remain", () => {
    expect(buildCompactionDigest(formatStructuredContextBridge(seed({})))).toEqual([]);
  });

  it("drops items repeating or truncating an earlier item", () => {
    const summary = [
      "## Goal",
      "- Build the  importer for CSV files and report errors",
      "## Constraints & Preferences",
      "- build the importer for csv files",
      "- Keep it small",
      "## User Words (verbatim)",
      "- Keep it small"
    ].join("\n");
    expect(buildCompactionDigest(summary)).toEqual([
      { heading: "Goal", items: ["Build the  importer for CSV files and report errors"] },
      { heading: "Constraints & Preferences", items: ["Keep it small"] }
    ]);
  });

  it("keeps an item that only occurs inside an earlier one, and every identifier", () => {
    const summary = [
      "## Goal",
      "- Fix the crash in src/parser.ts when the input is empty",
      "## Next Steps",
      "- the input is empty",
      "## Relevant Files",
      "- src/parser.ts",
      "- src/parser.ts"
    ].join("\n");
    expect(buildCompactionDigest(summary)).toEqual([
      { heading: "Goal", items: ["Fix the crash in src/parser.ts when the input is empty"] },
      { heading: "Next Steps", items: ["the input is empty"] },
      { heading: "Relevant Files", items: ["src/parser.ts", "src/parser.ts"], code: true }
    ]);
  });

  it("joins continuation lines, keeps prose lines and a leading headless block", () => {
    const summary = ["Intro line", "## Notes", "- first", "  second", "plain prose", "* star"].join(
      "\n"
    );
    expect(buildCompactionDigest(summary)).toEqual([
      { heading: "", items: ["Intro line"] },
      { heading: "Notes", items: ["first second", "plain prose", "star"] }
    ]);
  });

  it("sets code on fidelity anchors and tool receipts", () => {
    const summary = "## Tool Receipts\n- read_file ok\n## Fidelity Anchors (deterministic)\n- id-1";
    expect(buildCompactionDigest(summary).map((s) => s.code)).toEqual([true, true]);
  });
});

describe("compaction digest headings", () => {
  it("strips a closing # run and survives a heading with 100 KB of trailing spaces", () => {
    const summary = [
      "## Plan ##",
      "- a",
      `### Wide${" ".repeat(100_000)}`,
      "- b",
      "## ",
      "- c"
    ].join("\n");
    expect(buildCompactionDigest(summary).map((s) => s.heading)).toEqual(["Plan", "Wide", ""]);
  });
});
