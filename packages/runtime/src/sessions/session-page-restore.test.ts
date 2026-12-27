import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { StoreMessage } from "../contracts/store-message.js";
import { defaultSettings } from "../settings/default-settings.js";
import {
  getSessionsDir,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  loadSession,
  saveSession
} from "./session-store.js";

const previousHome = process.env.HOME;

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-page-");
  await mkdir(getSessionsDir(), { recursive: true });
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

type Row = Partial<StoreMessage> & Pick<StoreMessage, "role" | "text">;

function save(id: string, rows: Row[]): void {
  const messages = rows.map((row, i) => ({
    id: `m${i}`,
    order: i + 1,
    createdAt: 1_700_000_000_000 + i,
    ...row
  }));
  saveSession(id, { messages }, defaultSettings, "/work/demo");
}

function call(id: string, name: string, args: object): NonNullable<StoreMessage["toolCalls"]> {
  return [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }];
}

function readRow(callId: string, extra: Partial<StoreMessage> = {}): Row {
  return { role: "tool", text: "tide table", toolName: "read_file", toolCallId: callId, ...extra };
}

const LEGACY_TURN: Row[] = [
  { role: "user", text: "compare the two tide tables" },
  { role: "assistant", text: "", toolCalls: call("c1", "read_file", { path: "north.csv" }) },
  readRow("c1", { citations: [{ url: "https://tides.example/north", title: "North" }] }),
  { role: "assistant", text: "", toolCalls: call("c2", "read_file", { path: "south.csv" }) },
  readRow("c2"),
  { role: "assistant", text: "North is higher." },
  { role: "user", text: "thanks" },
  { role: "assistant", text: "Any time." }
];

const full = (id: string) => loadRestoredSessionMessages(id, "full", loadSession)!;
const page = (id: string, beforeOrder: number, limit: number) =>
  loadRestoredSessionMessagePage(id, beforeOrder, limit, "page")!.messages;

describe("paged read of a stored legacy chat", () => {
  it("migrates every page like a full restore, whatever turn the boundary cuts", () => {
    save("tides", LEGACY_TURN);
    const expected = full("tides");
    expect(expected[5]!.turnPresentation?.steps.length).toBeGreaterThan(1);

    for (let limit = 1; limit <= 4; limit += 1) {
      for (let before = 2; before <= expected.length + 1; before += 1) {
        const end = before - 1;
        expect(page("tides", before, limit)).toEqual(expected.slice(Math.max(0, end - limit), end));
      }
    }
  });

  it("links a sub-agent step to a run stored in an earlier turn", () => {
    const run = {
      agentId: "agent-7",
      name: "Heron",
      title: "Heron",
      agentType: "explore" as const,
      brief: "survey the reeds",
      status: "completed" as const,
      startedAt: 1,
      steps: [],
      icon: "leaf"
    };
    save("reeds", [
      { role: "user", text: "start a helper" },
      { role: "system", text: "Heron", subAgentRun: run },
      { role: "user", text: "ask Heron again" },
      { role: "assistant", text: "", toolCalls: call("c9", "subagent_task", { to: "Heron" }) },
      { role: "tool", text: "done", toolName: "subagent_task", toolCallId: "c9" }
    ]);

    const [row] = page("reeds", Number.POSITIVE_INFINITY, 1);

    expect(row?.presentation?.subAgentId).toBe("agent-7");
  });

  it("builds a run whose start, progress and end lines fall on different pages", () => {
    save("harbour", [
      { role: "user", text: "send a helper" },
      { role: "system", text: "▶ Sub-agent started: Otter — chart the harbour" },
      { role: "user", text: "how is it going" },
      { role: "system", text: "▸ [Otter]: workspace_read(docs/harbour.md)" },
      { role: "user", text: "and now" },
      { role: "system", text: "✓ Sub-agent completed: Otter" },
      { role: "assistant", text: "Done." }
    ]);
    const expected = full("harbour");
    expect(expected[1]?.subAgentRun?.steps).toHaveLength(1);
    expect(expected[3]?.audience).toBe("control");

    for (let limit = 1; limit <= 3; limit += 1) {
      for (let before = 2; before <= expected.length + 1; before += 1) {
        const end = before - 1;
        expect(page("harbour", before, limit)).toEqual(
          expected.slice(Math.max(0, end - limit), end)
        );
      }
    }
  });
});

describe("paged read of rows stored in old shapes", () => {
  const OLD_SHAPES: Row[] = [
    { role: "assistant", text: "", toolCalls: call("p1", "read_file", { path: "north.csv" }) },
    readRow("p1"),
    { role: "assistant", text: "Read before any request." },
    { role: "system", text: "Generation stopped by user." },
    { role: "user", text: "compare the two tide tables" },
    { role: "assistant", text: "", toolCalls: call("c1", "read_file", { path: "north.csv" }) },
    readRow("c1", {
      presentation: { kind: "tool", phase: "running", title: "T", summary: "S", icon: "read" }
    }),
    readRow("c1"),
    { role: "tool", text: "no ids" },
    {
      role: "assistant",
      text: 'Checking.\n<tool_call>{"name":"read_file","arguments":{}}</tool_call>'
    },
    { role: "user", text: "and the diff" },
    {
      role: "tool",
      text: "--- a/n.md\n+++ b/n.md\n@@ -1 +1 @@\n-a\n+b\n",
      toolName: "workspace_replace",
      toolCallId: "w1"
    },
    { role: "assistant", text: "Done." }
  ];

  it("returns every page as the full restore does", () => {
    save("shoals", OLD_SHAPES);
    const expected = full("shoals");
    expect(expected.some((message) => message.audience === "control")).toBe(true);

    for (let limit = 1; limit <= 5; limit += 1) {
      for (let before = 2; before <= expected.length + 1; before += 1) {
        const end = before - 1;
        expect(page("shoals", before, limit)).toEqual(
          expected.slice(Math.max(0, end - limit), end)
        );
      }
    }
  });
});
