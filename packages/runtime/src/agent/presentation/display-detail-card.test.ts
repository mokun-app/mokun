import { describe, expect, it, vi } from "vitest";

import type { ToolDisplayCard } from "../../tools/definitions/tool-display-card.js";

const CARDS: Record<string, ToolDisplayCard> = {
  card_facts: {
    kind: "fields",
    facts: [
      { keys: ["result.count", "count"], label: "detail.count", format: "count" },
      { keys: ["bytes"], label: "detail.size", format: "bytes" },
      { keys: ["took_ms"], label: "detail.duration", format: "duration_ms" },
      { keys: ["status"], label: "detail.http_status", format: "http" },
      { keys: ["removed"], label: "detail.removed", format: "list" },
      { keys: ["name"], label: "detail.name" }
    ]
  },
  card_list: {
    kind: "fields",
    items: {
      keys: ["rows", "result.rows"],
      title: ["name", "path"],
      fields: [{ key: "kind", label: "detail.kind" }]
    }
  },
  card_checks: {
    kind: "fields",
    items: {
      keys: ["findings"],
      title: ["rule"],
      fields: [{ key: "message", label: "detail.note" }],
      failedWhen: { key: "level", equals: ["error", "warn"] }
    }
  },
  card_text: { kind: "fields", text: ["diff", "lines"] },
  card_scan: {
    kind: "fields",
    facts: [{ keys: ["hits"], label: "detail.count", format: "length" }],
    items: {
      keys: ["checks"],
      title: ["check"],
      fields: [{ key: "output", label: "detail.note" }],
      failedWhen: { key: ["success", "status"], equals: [false, "fail"] }
    },
    text: ["diff"]
  },
  card_plain_note: {
    kind: "fields",
    plainNote: true,
    facts: [{ keys: ["stack"], label: "detail.name" }]
  },
  card_note: {
    kind: "fields",
    facts: [{ keys: ["message"], label: "detail.note" }],
    items: { keys: ["rows"], title: ["name"], fields: [{ key: "output", label: "detail.note" }] }
  },
  call_mcp_tool: { kind: "owned" },
  card_none: { kind: "none" },
  card_plain: { kind: "text" }
};

vi.mock("../../tools/builtin-tool-display.js", () => ({
  toolDisplayCard: (name: string) => CARDS[name]
}));

const { deriveStepDetail } = await import("./display-detail.js");

const derive = (toolName: string, body: unknown, failed = false) =>
  deriveStepDetail({
    toolName,
    output: typeof body === "string" ? body : JSON.stringify(body),
    failed
  });

describe("fields cards", () => {
  it("read facts through dotted keys and every format, first present key winning", () => {
    const detail = derive("card_facts", {
      result: { count: 7 },
      count: 99,
      bytes: 2048,
      took_ms: 2400,
      status: 404,
      removed: ["a.ts", "b.ts"],
      name: "beds",
      stray: "ignored"
    });
    expect(detail?.facts?.map((fact) => [fact.label, fact.value])).toEqual([
      ["Count", "7"],
      ["Size", "2.0KB"],
      ["Duration", "2.4 s"],
      ["HTTP status", "404"],
      ["Removed", "a.ts, b.ts"],
      ["Name", "beds"]
    ]);
    expect(detail?.facts?.[0]?.labelPhrase).toEqual({ key: "detail.count" });
  });

  it("formats sub-second durations in milliseconds and skips values of the wrong kind", () => {
    const detail = derive("card_facts", { took_ms: 640, status: "ok", bytes: "big" });
    expect(detail?.facts?.map((fact) => fact.value)).toEqual(["640 ms"]);
  });

  it("turn the first array of records into a labelled list", () => {
    const detail = derive("card_list", {
      result: {
        rows: [
          { name: "wheel.ts", kind: "file" },
          { path: "src/parts", kind: ["dir", "x"] }
        ]
      }
    });
    expect(detail?.list?.records).toEqual([
      {
        title: "wheel.ts",
        fields: [{ label: "Kind", value: "file", labelPhrase: { key: "detail.kind" } }]
      },
      {
        title: "src/parts",
        fields: [{ label: "Kind", value: "dir, x", labelPhrase: { key: "detail.kind" } }]
      }
    ]);
    expect(detail?.output).toBeUndefined();
  });

  it("take plain strings as list titles and keep long paths whole", () => {
    const path = "packages/runtime/src/agent/presentation/display-detail-gate.ts";
    expect(derive("card_list", { rows: [path] })?.list?.records).toEqual([{ title: path }]);
  });

  it("turn items with failedWhen into checks, failed first", () => {
    const detail = derive("card_checks", {
      findings: [
        { rule: "no-unused", level: "info", message: "fine" },
        { rule: "no-shadow", level: "error", message: "shadows a" },
        { rule: "no-empty", level: "warn" }
      ]
    });
    expect(detail?.list).toBeUndefined();
    expect(detail?.checks).toEqual([
      { label: "no-shadow", passed: false, note: "shadows a" },
      { label: "no-empty", passed: false },
      { label: "no-unused", passed: true, note: "fine" }
    ]);
  });

  it("show a text key as the output block", () => {
    const detail = derive("card_text", { diff: "-a\n+b", other: "x" });
    expect(detail).toEqual({ output: { preview: "-a\n+b", truncated: false } });
  });

  it("give a result with none of their keys no body", () => {
    expect(derive("card_facts", { unrelated: 1 })).toBeUndefined();
    expect(derive("card_list", "plain prose")).toBeUndefined();
  });

  it("show a failure of a carded tool as its whole text", () => {
    const detail = derive("card_facts", { success: false, error: "Failed: no such bed" }, true);
    expect(detail).toEqual({ failure: "no such bed" });
  });
});

describe("card extensions", () => {
  const checks = {
    checks: [
      { check: "lint", success: true, output: "ok" },
      { check: "types", success: false, output: "2 errors" },
      { check: "build", status: "fail" }
    ]
  };

  it("fail an item by a boolean or by the first of several keys", () => {
    expect(derive("card_scan", checks)?.checks).toEqual([
      { label: "types", passed: false, note: "2 errors" },
      { label: "build", passed: false },
      { label: "lint", passed: true, note: "ok" }
    ]);
  });

  it("keep the card body of a failed result beside its failure", () => {
    const detail = derive(
      "card_scan",
      { checks: [{ check: "build", status: "fail" }], error: "build failed" },
      true
    );
    expect(detail?.failure).toBe("build failed");
    expect(detail?.checks?.map((check) => check.label)).toEqual(["build"]);
  });

  it("do not repeat a failure a failed check already explains", () => {
    expect(derive("card_scan", checks, true)?.failure).toBeUndefined();
  });

  it("join a text array into the output block", () => {
    expect(derive("card_text", { lines: ["a", "b"] })?.output?.preview).toBe("a\nb");
  });

  it("show a list and a text of one card when the result has both", () => {
    const detail = derive("card_scan", { ...checks, diff: "-a\n+b" });
    expect(detail?.checks).toHaveLength(3);
    expect(detail?.output?.preview).toBe("-a\n+b");
  });

  it("count the entries of an array with the length format", () => {
    expect(derive("card_scan", { hits: ["a", "b", "c"] })?.facts?.[0]?.value).toBe("3");
    expect(derive("card_scan", { hits: 3 })).toBeUndefined();
  });

  it("read a fields card on plain text as it is", () => {
    expect(derive("card_text", "one\ntwo")?.output?.preview).toBe("one\ntwo");
    expect(derive("card_text", "Done")).toBeUndefined();
  });

  it("read an MCP result before a card that owns the tool", () => {
    const detail = derive("call_mcp_tool", { events: [{ id: "e1", title: "Seed swap" }] });
    expect(detail?.list?.records.map((record) => record.title)).toEqual(["Seed swap"]);
    expect(detail?.output).toBeDefined();
  });
});

describe("none and text cards", () => {
  it("give a successful none-card tool no body but still show its failure", () => {
    expect(derive("card_none", { path: "a.ts", count: 3 })).toBeUndefined();
    expect(derive("card_none", { error: "locked" }, true)).toEqual({ failure: "locked" });
  });

  it("read a text-card result as it is", () => {
    expect(derive("card_plain", "beds/\nnotes.md")?.output?.preview).toBe("beds/\nnotes.md");
  });
});

describe("fields cards: multi-line values and plain text", () => {
  it("makes a check's note the first non-empty line of its value, cut with an ellipsis", () => {
    const detail = derive("card_checks", {
      findings: [
        { rule: "lint", level: "error", message: "\n\n  Unused variable x  \nsecond line\nthird" },
        { rule: "types", level: "ok", message: "all fine" },
        { rule: "long", level: "warn", message: "w".repeat(200) }
      ]
    });
    expect(detail?.checks?.map((check) => [check.label, check.note])).toEqual([
      ["lint", "Unused variable x…"],
      ["long", `${"w".repeat(160)}…`],
      ["types", "all fine"]
    ]);
  });

  it("shows the first line of a list record's multi-line field", () => {
    const detail = derive("card_note", {
      rows: [
        { name: "a", output: "first\nsecond" },
        { name: "b", output: "only" }
      ]
    });
    expect(detail?.list?.records.map((record) => record.fields?.[0]?.value)).toEqual([
      "first…",
      "only"
    ]);
  });

  it("shows a one-line plain-text result as the note when the card asks, minus a leading OK:", () => {
    expect(derive("card_plain_note", "OK: Bootstrapped the stack.")?.facts).toMatchObject([
      { label: "Note", value: "Bootstrapped the stack." }
    ]);
    expect(derive("card_plain_note", "Bootstrapped the stack.")?.facts?.[0]?.value).toBe(
      "Bootstrapped the stack."
    );
  });

  it("shows a multi-line plain-text result as the output block, not a note", () => {
    const detail = derive("card_plain_note", "OK: done\nwrote package.json\nwrote index.html");
    expect(detail?.facts).toBeUndefined();
    expect(detail?.output?.preview).toContain("wrote package.json");
  });

  it("draws nothing for a card that does not ask for the plain note", () => {
    expect(derive("card_note", "OK: Bootstrapped the stack.")).toBeUndefined();
  });
});
