import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { collectSubAgentRuns } from "../../../tauri-gui/src/domain/sub-agent-runs.js";

import { Prose } from "./prose.js";
import type { Row } from "./rows.js";
import { agentReport, agentRows, workingAgents } from "./sub-agent.js";

const NOW = 60_000;

const record = (agentId: string, name: string, extra: object = {}) => ({
  id: `start-${agentId}`,
  order: 1,
  role: "system",
  text: "",
  subAgentRun: {
    agentId,
    name,
    agentType: "explore",
    title: "Explain the tide table",
    brief: "Read tide.ts and explain it.",
    status: "running",
    startedAt: NOW - 9_000,
    activity: "Read",
    steps: [{ id: "s1", title: "Read", subtitle: "tide.ts", phase: "running", icon: "read" }],
    ...extra
  }
});

const runsOf = (...messages: object[]) => collectSubAgentRuns(messages, [], NOW);
const plain = (rows: readonly Row[]) => rows.map(({ text }) => stripVTControlCharacters(text));
const done = {
  status: "completed",
  endedAt: NOW - 2_000,
  report: "It lists **two** tides.",
  steps: [{ id: "s1", title: "Read", subtitle: "tide.ts", phase: "completed", icon: "read" }]
};

describe("sub-agents", () => {
  it("says who does what and what happens now", () => {
    const [head, doing] = plain(agentRows(runsOf(record("a", "Heron"))[0]!, 60, NOW, () => {}));
    expect(head).toMatch(/Heron {2}Explain the tide table .*9s$/);
    expect(doing).toContain("Read tide.ts");
  });

  it("folds a finished one to its steps and its time", () => {
    const rows = plain(agentRows(runsOf(record("a", "Heron", done))[0]!, 60, NOW, () => {}));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^✓ Heron .*1 step · 7s$/);
  });

  it("names a failure in words, not by colour alone", () => {
    const run = runsOf(record("a", "Heron", { ...done, status: "failed" }))[0]!;
    expect(plain(agentRows(run, 60, NOW, () => {}))[0]).toMatch(/^✗ Heron.*Failed/);
  });

  it("keeps only the working ones in the sidebar, each opening its own", () => {
    const runs = runsOf(record("a", "Heron"), record("b", "Plover", done));
    const opened: string[] = [];
    const rows = workingAgents(runs, 28, NOW, (id) => opened.push(id));
    expect(plain(rows).join("\n")).toContain("Heron");
    expect(plain(rows).join("\n")).not.toContain("Plover");
    rows.at(-1)!.hit!.click();
    expect(opened).toEqual(["a"]);
    expect(workingAgents(runs.slice(1), 28, NOW, () => {})).toEqual([]);
  });

  it("reports the task, the steps and the report as text", () => {
    const run = runsOf(record("a", "Heron", done))[0]!;
    const text = agentReport(run, 60, NOW, new Prose()).map(stripVTControlCharacters).join("\n");
    expect(text).toContain("Read tide.ts and explain it.");
    expect(text).toContain("✓ Read tide.ts");
    expect(text).toContain("It lists two tides.");
  });
});
