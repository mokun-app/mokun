import { describe, expect, it } from "vitest";

import {
  collectExportTurns,
  exportSessionJson,
  exportSessionTranscript,
  normalizeExportFormat
} from "./session-export.js";

describe("session export", () => {
  it("includes user, assistant, and collapsed tool display rows", () => {
    const turns = collectExportTurns([
      { role: "user", text: "Search that" },
      {
        role: "tool",
        toolName: "web_search",
        presentation: { title: "Searched web", summary: "Searched web · 3 hits" }
      },
      { role: "assistant", text: "Here is the answer." },
      { role: "system", audience: "control", text: "harness nudge" }
    ]);
    expect(turns.map((turn) => turn.kind)).toEqual(["user", "tool", "assistant"]);
    expect(turns[1]?.body).toContain("Searched web");
    expect(turns.some((turn) => turn.body.includes("harness nudge"))).toBe(false);
  });

  it("puts a step under Mokun, not under the message it answers", () => {
    const { content } = exportSessionTranscript(
      {
        title: "Tides",
        messages: [
          { role: "user", text: "Search that" },
          { role: "tool", presentation: { summary: "Searched web · 3 hits" } },
          { role: "assistant", text: "Here is the answer." },
          { role: "user", text: "Thanks" }
        ]
      },
      "markdown"
    );
    expect(content.split("\n").filter((line) => line.startsWith("#"))).toEqual([
      "# Tides",
      "## You",
      "## Mokun",
      "### Searched web · 3 hits",
      "## You"
    ]);
  });

  it("says what a tool row's detail shows, never the stored result", () => {
    const stored = "ok: true\nactive_step_id: null";
    const turns = collectExportTurns([
      {
        role: "tool",
        text: stored,
        presentation: { summary: "Updated the workplan" }
      },
      { role: "tool", toolName: "fixture_tool", text: stored },
      {
        role: "tool",
        text: stored,
        isError: true,
        presentation: {
          summary: "Ran checks",
          detail: {
            facts: [{ label: "Port", value: "8080" }],
            checks: [{ label: "header is visible", passed: false, note: "not found" }],
            list: {
              records: [{ title: "Fixture page", url: "https://example.test/a" }],
              rawLabel: "Show raw"
            },
            output: { preview: "raw-list-data", truncated: false },
            failure: "exit 2: fixture server did not start"
          }
        }
      },
      {
        role: "tool",
        presentation: {
          summary: "Ran a command",
          detail: {
            output: { preview: "2 passed", truncated: true, command: "npm test", exitCode: 1 }
          }
        }
      },
      {
        role: "tool",
        presentation: {
          summary: "Read the queue",
          detail: { output: { preview: '{"id":1}', truncated: false, rawLabel: "Show raw" } }
        }
      }
    ]);
    expect(turns.map((turn) => turn.body)).toEqual([
      "Updated the workplan",
      "fixture_tool",
      [
        "Ran checks\n",
        "Port: 8080",
        "Failed: header is visible — not found",
        "- Fixture page (https://example.test/a)",
        "exit 2: fixture server did not start"
      ].join("\n"),
      "Ran a command\n\n$ npm test\n2 passed…\nExit code 1",
      "Read the queue"
    ]);
  });

  it("carries the stored result for a model reader", () => {
    const row = { role: "tool", text: "12 rows", presentation: { summary: "Queried" } };
    const [turn] = collectExportTurns([row], { storedToolText: true });
    expect(turn?.body).toBe("Queried\n\n12 rows");
  });

  it("redacts a secret before the 800-character summary cut can split it", () => {
    const key = "sk-A1b2C3d4E5f6G7h8I9j0K1l2";
    // The cut at 800 lands inside the key, after "sk-A1b2C3".
    const text = `${"y".repeat(790)} ${key}`;
    const detail = { output: { preview: text, truncated: false } };
    const turns = collectExportTurns(
      [
        { role: "tool", toolName: "shell_exec", presentation: { detail } },
        { role: "system", text: `${"n".repeat(790)} ${key}` }
      ],
      { notices: true }
    );
    expect(turns).toHaveLength(2);
    for (const turn of turns) {
      expect(turn.body).toContain("…");
      expect(turn.body).not.toContain("sk-");
    }
  });

  it("redacts secrets and never dumps modelText", () => {
    const result = exportSessionTranscript(
      {
        title: "Secret chat",
        messages: [
          { role: "user", text: "Use Bearer sk-abcdefghijklmnopqrstuv" },
          {
            role: "tool",
            toolName: "web_fetch",
            text: "ok",
            presentation: { title: "Fetched page", summary: "Fetched page" }
          }
        ]
      },
      "markdown",
      "now"
    );
    expect(result.filename).toBe("Secret chat.md");
    expect(result.content).not.toContain("sk-abcdefghijklmnopqrstuv");
    expect(result.content).toContain("SECRET_");
    expect(result.content).toContain("Fetched page");
  });

  it("renders html with escaped bodies", () => {
    const result = exportSessionTranscript(
      {
        messages: [{ role: "user", text: "Use <script>alert(1)</script>" }]
      },
      "html",
      "now"
    );
    expect(result.filename.endsWith(".html")).toBe(true);
    expect(result.content).toContain("&lt;script&gt;");
    expect(result.content).not.toContain("<script>alert");
  });
});

describe("session json export", () => {
  it("regenerates the archive envelope with full-fidelity messages", () => {
    const result = exportSessionJson(
      {
        id: "sess-json",
        title: "Analysis chat",
        messages: [
          { role: "user", text: "hello", createdAt: 1, toolCalls: [{ id: "c1" }] },
          { role: "assistant", text: "hi", createdAt: 2 }
        ],
        record: {
          id: "sess-json",
          title: "Analysis chat",
          createdAt: 10,
          updatedAt: 20,
          workspaceRoot: "/tmp/proj",
          messages: [],
          settings: { themeId: "x" }
        }
      },
      "now"
    );
    expect(result.filename).toBe("Analysis chat.json");
    expect(result.mimeType).toBe("application/json; charset=utf-8");
    const parsed = JSON.parse(result.content) as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.data.id).toBe("sess-json");
    expect(parsed.data.title).toBe("Analysis chat");
    expect(parsed.data.createdAt).toBe(10);
    expect(parsed.data.updatedAt).toBe(20);
    expect(parsed.data.workspaceRoot).toBe("/tmp/proj");
    const messages = parsed.data.messages as Array<Record<string, unknown>>;
    expect(messages).toHaveLength(2);
    expect(messages[0]?.toolCalls).toEqual([{ id: "c1" }]);
    expect(result.content.endsWith("\n")).toBe(true);
  });

  it("redacts secrets in exported messages", () => {
    const result = exportSessionJson({
      id: "sess-secret",
      messages: [{ role: "user", text: "Use Bearer sk-abcdefghijklmnopqrstuv" }]
    });
    expect(result.content).not.toContain("sk-abcdefghijklmnopqrstuv");
    expect(result.content).toContain("SECRET_");
  });

  it("derives title and recency from the transcript when no record exists", () => {
    const result = exportSessionJson({
      id: "sess-live",
      messages: [
        { role: "user", text: "first line\nsecond line", createdAt: 100 },
        { role: "assistant", text: "ok", createdAt: 200 }
      ]
    });
    const parsed = JSON.parse(result.content) as { data: Record<string, unknown> };
    expect(parsed.data.title).toBe("first line");
    expect(parsed.data.createdAt).toBe(100);
    expect(parsed.data.updatedAt).toBe(200);
    expect(normalizeExportFormat("json")).toBe("json");
  });
});
