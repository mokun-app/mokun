import { describe, expect, it } from "vitest";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { rewriteInboundToolCallJson } from "./skill-tool-vocabulary-rewrite.js";

/**
 * Inbound rewrite re-addresses foreign / legacy calls. A call that already
 * names an offered builtin must reach the airlock with every declared argument
 * the model wrote — otherwise validation rejects a value the model never sent
 * and the model cannot correct it (2026-10-07: every `shell_task` call ran with
 * `action:"task"`, the frontdoor's own name taken for a legacy `shell_*` name).
 */

type JsonSchema = { type?: unknown; enum?: unknown; properties?: unknown };

function sampleValue(key: string, schema: JsonSchema): unknown {
  switch (schema.type) {
    case "number":
    case "integer":
      return 7;
    case "boolean":
      return true;
    case "array":
      return [];
    case "object":
      return {};
    default:
      return `value-of-${key}`;
  }
}

/** One call per enum value, every other declared argument filled in. */
function canonicalCalls(parameters: unknown): Array<Record<string, unknown>> {
  const properties = (parameters as JsonSchema | undefined)?.properties;
  if (!properties || typeof properties !== "object") return [{}];
  const entries = Object.entries(properties as Record<string, JsonSchema>);
  const base = Object.fromEntries(entries.map(([key, schema]) => [key, sampleValue(key, schema)]));
  const calls: Array<Record<string, unknown>> = [base];
  for (const [key, schema] of entries) {
    if (!Array.isArray(schema.enum)) continue;
    for (const value of schema.enum) calls.push({ ...base, [key]: value });
  }
  return calls;
}

describe("inbound rewrite keeps canonical builtin calls intact", () => {
  const offered = BUILTIN_TOOLS.map((tool) => tool.function.name);

  it.each(BUILTIN_TOOLS.map((tool) => [tool.function.name, tool.function.parameters] as const))(
    "%s keeps its name and every declared argument",
    (name, parameters) => {
      for (const args of canonicalCalls(parameters)) {
        const rewritten = rewriteInboundToolCallJson(name, JSON.stringify(args), {
          availableToolNames: offered
        });
        expect(rewritten.name).toBe(name);
        expect(JSON.parse(rewritten.arguments)).toMatchObject(args);
      }
    }
  );

  it("keeps the action a shell_task call wrote", () => {
    const rewritten = rewriteInboundToolCallJson(
      "shell_task",
      JSON.stringify({ action: "read", task_id: "shell_4606c777" }),
      { availableToolNames: offered.filter((name) => name !== "shell_read") }
    );
    expect(JSON.parse(rewritten.arguments)).toEqual({ action: "read", task_id: "shell_4606c777" });
  });
});
