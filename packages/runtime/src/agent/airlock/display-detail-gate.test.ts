import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { toolDisplayCard } from "../../tools/builtin-tool-display.js";
import { localizeWireMessages } from "../presentation/localize-wire.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { StepDetail } from "../../contracts/presentation-types.js";
import { deriveStepDetail } from "./display-detail.js";
import {
  isStructuredText,
  MAX_OUTCOME_CHARS,
  sealStepDetail,
  sealStepOutcome
} from "./display-detail-gate.js";
import { deriveStepOutcome } from "./display-outcome.js";

const TOOL_NAMES = [
  ...BUILTIN_TOOLS.map((tool) => tool.function.name),
  "mcp_calendar_get_event",
  "call_mcp_tool",
  "custom_tool"
];

const BODIES: Record<string, string> = {
  flat: JSON.stringify({
    name: "Ada",
    count: 3,
    note: "repotted",
    url: "https://garden.example/a"
  }),
  nested: JSON.stringify({ result: { items: [{ a: 1 }], meta: { x: "y" } }, status: 200 }),
  records: JSON.stringify([
    { title: "Compost", id: "c1" },
    { title: "Mulch", id: "c2" }
  ]),
  cutOff: '{"error": "could not open the greenhouse door", "hint": "check the lat',
  thrown: '[tool x execution failed: {"code":"E_SAMPLE","anchor":"render("}]',
  nestedError: JSON.stringify({ error: { message: "bed is full", code: 7 } }),
  prose: "The compost pile is ready.\nTurn it twice a week."
};

/** Every string of the detail a person reads without opening a raw control. */
function visibleStrings(detail: StepDetail, programCard: boolean): string[] {
  const out: string[] = [];
  if (detail.failure) out.push(detail.failure);
  for (const fact of detail.facts ?? []) out.push(fact.label, fact.value);
  for (const record of detail.list?.records ?? []) {
    out.push(record.title, ...(record.fields ?? []).map((field) => field.value));
  }
  for (const check of detail.checks ?? [])
    out.push(check.label, ...(check.note ? [check.note] : []));
  const behindControl = detail.list !== undefined || detail.output?.rawLabel !== undefined;
  if (detail.output && !behindControl && !programCard) out.push(detail.output.preview);
  return out;
}

describe("sealStepDetail invariant", () => {
  for (const toolName of TOOL_NAMES) {
    it(`${toolName} never shows structured data to a person`, () => {
      const program = toolDisplayCard(toolName)?.kind === "program";
      for (const [name, body] of Object.entries(BODIES)) {
        for (const failed of [false, true]) {
          const detail = deriveStepDetail({ toolName, output: body, failed });
          const shown = detail ? visibleStrings(detail, program) : [];
          for (const text of shown) {
            expect(isStructuredText(text), `${name} failed=${failed}: ${text}`).toBe(false);
          }
        }
      }
    });
  }
});

describe("sealStepDetail failure", () => {
  const failure = (body: string) =>
    deriveStepDetail({ toolName: "custom_tool", output: body, failed: true });

  it("reads the error keys of a JSON failure, nested ones included", () => {
    const detail = failure(BODIES.nestedError!);
    expect(detail).toEqual({ failure: "bed is full" });
  });

  it("keeps the body of a failure it had to rewrite behind the raw control", () => {
    const detail = failure(BODIES.thrown!);
    expect(detail?.failure).toBe("Code: E_SAMPLE\nAnchor: render(");
    expect(detail?.output).toMatchObject({ rawLabel: "Show raw output" });
    expect(detail?.output?.preview).toContain('"E_SAMPLE"');
  });

  it("parses a cut-off JSON failure", () => {
    expect(failure(BODIES.cutOff!)?.failure).toBe(
      "could not open the greenhouse door\ncheck the lat"
    );
  });

  it("lists the readable fields of a failure without error keys", () => {
    const detail = failure(
      JSON.stringify({ code: "E_SAMPLE", userId: "u1", ok: false, anchor: "render(" })
    );
    expect(detail?.failure).toBe("Code: E_SAMPLE\nAnchor: render(");
  });

  it("falls back to the catalog phrase when nothing readable is left", () => {
    const detail = failure(JSON.stringify({ id: "a1", flags: [1, 2] }));
    expect(detail?.failure).toBe("No reason given");
    expect(detail?.failurePhrase).toEqual({ key: "detail.failed_no_reason" });
  });

  it("reads the message of a tool-result envelope, never its kind", () => {
    const detail = failure(
      JSON.stringify({
        ok: false,
        kind: "not_found",
        path: "a.md",
        result: { message: "No such file" }
      })
    );
    expect(detail?.failure).toBe("No such file");
  });

  it("says not found in the catalog for an envelope without a message", () => {
    const detail = failure(JSON.stringify({ ok: false, kind: "not_found", path: "a.md" }));
    expect(detail?.failure).toBe("Not found");
    expect(detail?.failurePhrase).toEqual({ key: "detail.not_found" });
  });

  it("leaves prose that opens with a bracketed tag alone", () => {
    expect(failure("[Errno 2] No such file: seeds.csv")?.failure).toBe(
      "[Errno 2] No such file: seeds.csv"
    );
  });

  it("salvages string pairs of JSON that does not parse", () => {
    const detail = failure('{"error": "bad seed", "items": [{"x": ');
    expect(detail?.failure).toBe("bad seed");
  });

  it("localizes the no-reason failure and the raw control on the wire", () => {
    const detail = failure(JSON.stringify({ id: "a1" }));
    const message = {
      id: "t1",
      order: 2,
      role: "tool",
      text: "",
      createdAt: 2,
      toolName: "custom_tool",
      presentation: {
        kind: "tool",
        phase: "failed",
        title: "t",
        summary: "s",
        icon: "tool",
        detail: {
          ...detail,
          output: {
            preview: '{"id":"a1"}',
            truncated: false,
            rawLabel: "Show raw output",
            rawLabelPhrase: { key: "detail.show_raw" }
          }
        }
      }
    } as unknown as StoreMessage;
    const [german] = localizeWireMessages([message], "de") as StoreMessage[];
    expect(german?.presentation?.detail?.failure).toBe("Kein Grund angegeben");
    expect(german?.presentation?.detail?.output?.rawLabel).toBe("Rohausgabe anzeigen");
  });
});

describe("sealStepDetail facts, lists and outputs", () => {
  it("drops a fact and a list value that are structured data", () => {
    const sealed = sealStepDetail(
      {
        facts: [
          { label: "Title", value: '{"a":1}' },
          { label: "Path", value: "a.ts" }
        ],
        list: {
          rawLabel: "Show raw output",
          records: [
            { title: "[1, 2]" },
            {
              title: "Ada",
              fields: [
                { label: "x", value: '{"k":1}' },
                { label: "Role", value: "gardener" }
              ]
            }
          ]
        }
      },
      undefined
    );
    expect(sealed.facts).toEqual([{ label: "Path", value: "a.ts" }]);
    expect(sealed.list?.records).toEqual([
      { title: "Ada", fields: [{ label: "Role", value: "gardener" }] }
    ]);
  });

  it("puts a structured output behind the raw control, except a program's", () => {
    const output = { preview: '{"ok":true}', truncated: false };
    expect(sealStepDetail({ output }, undefined).output?.rawLabel).toBe("Show raw output");
    expect(sealStepDetail({ output }, { kind: "program" }).output?.rawLabel).toBeUndefined();
    expect(sealStepDetail({ output: { ...output, preview: "ok" } }, undefined).output).toEqual({
      preview: "ok",
      truncated: false
    });
  });

  it("is total over hostile input", () => {
    const hostile = sealStepDetail(
      {
        failure: "{".repeat(5000),
        facts: [{ label: "", value: "" }],
        output: { preview: "", truncated: false }
      },
      { kind: "none" },
      10
    );
    expect(isStructuredText(hostile.failure ?? "")).toBe(false);
  });
});

describe("MCP results", () => {
  it("gives a lone record without a name facts from its readable fields and the raw control", () => {
    const detail = deriveStepDetail({
      toolName: "mcp_stats_report",
      output: JSON.stringify({ id: "e1", clicks: 4, page_views: 10, canceled: false }),
      failed: false
    });
    expect(detail?.facts).toEqual([
      { label: "Clicks", value: "4" },
      { label: "Page views", value: "10" }
    ]);
    expect(detail?.output?.rawLabel).toBe("Show raw output");
  });

  it("keeps the list view of a list result with its output behind the list's control", () => {
    const detail = deriveStepDetail({
      toolName: "mcp_calendar_list_events",
      output: BODIES.records!,
      failed: false
    });
    expect(detail?.list?.records.map((record) => record.title)).toEqual(["Compost", "Mulch"]);
    expect(detail?.facts).toBeUndefined();
    expect(detail?.output?.rawLabel).toBeUndefined();
  });
});

describe("program cards", () => {
  it("shows what a shell command printed directly, JSON included", () => {
    const detail = deriveStepDetail({
      toolName: "shell_exec",
      output: '[{"hello":"world"}]',
      args: { command: "node -p x" },
      failed: false
    });
    expect(detail?.output).toMatchObject({ preview: '[{"hello":"world"}]', exitCode: 0 });
    expect(detail?.output?.rawLabel).toBeUndefined();
  });
});

describe("sealStepOutcome", () => {
  it("keeps a short readable phrase and drops empty, structured and long ones", () => {
    expect(sealStepOutcome(" 2 errors · 1 warning ")).toBe("2 errors · 1 warning");
    expect(sealStepOutcome("  ")).toBeUndefined();
    expect(sealStepOutcome('{"count": 2}')).toBeUndefined();
    expect(sealStepOutcome("x".repeat(MAX_OUTCOME_CHARS + 1))).toBeUndefined();
    expect(sealStepOutcome("x".repeat(MAX_OUTCOME_CHARS))).toBeDefined();
  });

  for (const toolName of TOOL_NAMES) {
    it(`${toolName} never gives an outcome that is empty, structured or longer than the edge holds`, () => {
      for (const body of Object.values(BODIES)) {
        for (const failed of [false, true]) {
          const outcome = deriveStepOutcome({ toolName, output: body, failed });
          if (!outcome) continue;
          expect(outcome.text.trim().length).toBeGreaterThan(0);
          expect(outcome.text.length).toBeLessThanOrEqual(MAX_OUTCOME_CHARS);
          expect(isStructuredText(outcome.text)).toBe(false);
        }
      }
    });
  }
});
