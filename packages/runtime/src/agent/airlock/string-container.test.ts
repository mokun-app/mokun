import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { attributeRepairedContainerErrors } from "./string-container.js";
import { prepareToolCallThroughAirlock } from "./tool-airlock.js";

const SHEET_SCHEMA = {
  type: "object",
  properties: {
    path: { type: "string" },
    sheets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          rows: { type: "array" },
          widths: { type: "array" }
        },
        required: ["name"]
      }
    }
  }
};

const TODO_SCHEMA = {
  type: "object",
  properties: {
    todos: {
      type: "array",
      items: {
        type: "object",
        properties: { content: { type: "string" }, status: { type: "string" } },
        required: ["content", "status"]
      }
    }
  }
};

function call(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: "call-1", type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function refusal(
  name: string,
  args: Record<string, unknown>,
  schema: Record<string, unknown>
): string | undefined {
  const outcome = prepareToolCallThroughAirlock(
    call(name, args),
    schema,
    "enforce"
  ).rejectedOutcome;
  return outcome?.status === "error" ? outcome.error.message : undefined;
}

describe("errors inside a container repaired from JSON text", () => {
  it("names where the text breaks instead of the shape the repair guessed", () => {
    // The rows array is closed with `]}]`, so the sheet ends early and its
    // remaining keys land after the outer array.
    const sheets =
      '[{"name": "Umsatz", "columns": ["Monat", "Umsatz"], "rows": [["Januar", 1200], ["Februar", 1350], ["Gesamt", "=SUM(B2:B3)"]}], "widths": [12, 16], "theme": {"font": "Helvetica"}}';
    const message = refusal("create_spreadsheet", { path: "umsatz.xlsx", sheets }, SHEET_SCHEMA);
    expect(message).toContain("/sheets was sent as JSON text that is not valid JSON");
    expect(message).toContain('"=SUM(B2:B3)"]}]');
    expect(message).toContain("Send it as a JSON array value, not a string");
    expect(message).not.toMatch(/\/sheets\/\d/);
  });

  it("points at a doubled opener inside a todo list", () => {
    const todos =
      '[{"content":"Optionen einbauen","status":"completed"},{"{"content":"README ergänzen","status":"pending"}]';
    const message = refusal("update_todo_list", { todos }, TODO_SCHEMA);
    expect(message).toContain("/todos was sent as JSON text that is not valid JSON");
    expect(message).toContain('{"{"content');
    expect(message).not.toContain("required property");
  });

  it("repairs a stringified array whose rows carry one stray closing bracket", () => {
    const sheets =
      '[{"name": "Umsatz", "rows": [["Januar", 1200], ["Inb. Transport", 7]]], "widths": [12, 16]}]';
    const prepared = prepareToolCallThroughAirlock(
      call("create_spreadsheet", { path: "u.xlsx", sheets }),
      SHEET_SCHEMA,
      "enforce"
    );
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args.sheets).toEqual([
      {
        name: "Umsatz",
        rows: [
          ["Januar", 1200],
          ["Inb. Transport", 7]
        ],
        widths: [12, 16]
      }
    ]);
  });

  it("still repairs a stringified array that misses a closing bracket", () => {
    const sheets = '[{"name": "Umsatz", "rows": [["Januar", 1200], ["Inb. Transport", 7]}]';
    const prepared = prepareToolCallThroughAirlock(
      call("create_spreadsheet", { path: "u.xlsx", sheets }),
      SHEET_SCHEMA,
      "enforce"
    );
    expect(prepared.rejectedOutcome).toBeUndefined();
  });

  it("names the JSON problem, not the type, when the text cannot be read at all", () => {
    const sheets =
      '[{"name": "Umsatz", "rows": [["Januar", 1200], ["Inb. Transport"]]]}], {"name": "Q"}]';
    const message = refusal("create_spreadsheet", { path: "u.xlsx", sheets }, SHEET_SCHEMA);
    expect(message).toContain("/sheets is JSON text that breaks (");
    expect(message).toContain("position");
    expect(message).toContain('"Inb. Transport"]]]}]');
    expect(message).toContain("Send it as a JSON array value, not a string, or fix that spot");
    expect(message).not.toContain("got a string");
  });

  it("keeps the schema errors of a value sent as a real array", () => {
    const message = refusal("update_todo_list", { todos: [{ content: "x" }] }, TODO_SCHEMA);
    expect(message).toContain("/todos/0 must have required property 'status'");
  });

  it("keeps errors outside the repaired container", () => {
    const errors = attributeRepairedContainerErrors(
      [
        { path: "/sheets/0", message: "must be object (got an array)" },
        { path: "/sheets/1", message: "must be object (got a string)" },
        { path: "/path", message: "must be string (got a number)" }
      ],
      ["repair_stringified_array:/sheets/"],
      JSON.stringify({ path: 3, sheets: '[{"name": "A"]' })
    );
    expect(errors.map((error) => error.path)).toEqual(["/sheets", "/path"]);
    expect(errors[1]?.message).toBe("must be string (got a number)");
  });
});
