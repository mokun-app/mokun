import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { parseToolArgumentsStrict } from "../../tools/tool-arg-normalize.js";
import { prepareToolCallThroughAirlock } from "./tool-airlock.js";
import { normalizeWireArguments } from "./wire-normalizer.js";

function schemaOf(name: string): Record<string, unknown> {
  const tool = BUILTIN_TOOLS.find((entry) => entry.function.name === name);
  if (!tool?.function.parameters) throw new Error(`no schema for ${name}`);
  return tool.function.parameters as Record<string, unknown>;
}

function prepare(name: string, args: unknown) {
  const call: ProviderToolCall = {
    id: "call-1",
    type: "function",
    function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) }
  };
  return prepareToolCallThroughAirlock(call, schemaOf(name), "enforce");
}

describe("the airlock is the one plane that retypes argument values", () => {
  it.each(['[data-ex="gripper"]', '[type="submit"]', "[Datum]"])(
    "keeps the click selector %s a string, with no note",
    (selector) => {
      const prepared = prepare("workspace_browser_verify", {
        html_path: "a.html",
        click: [{ selector }]
      });
      const click = prepared.args.click as Array<{ selector: unknown }>;
      expect(click[0]?.selector).toBe(selector);
      expect(prepared.input.normalizations).toEqual([]);
    }
  );

  it("keeps strictly valid JSON text at a string slot as text", () => {
    for (const content of ['["a"]', '{"k":1}', '"42"', "42", "true"]) {
      const prepared = prepare("workspace_create", { path: "a.txt", content });
      expect(prepared.args.content, content).toBe(content);
      expect(prepared.input.normalizations, content).toEqual([]);
    }
  });

  it("types a number slot and says so", () => {
    const prepared = prepare("workspace_search", { query: "x", max_matches: "3" });
    expect(prepared.args.max_matches).toBe(3);
    expect(prepared.input.normalizations).toContain("coerce_string_number:/max_matches/");
  });

  it("decodes a stringified array at an array slot and says so", () => {
    const prepared = prepare("workspace_delete", { paths: '["a","b"]' });
    expect(prepared.args.paths).toEqual(["a", "b"]);
    expect(prepared.input.normalizations).toContain("decode_stringified_array:/paths/");
  });

  it("trims a padded key inside an open object slot and says so", () => {
    const wire = normalizeWireArguments('{"ops":[{"id ":"el_1","x":4}],"path ":"a","path":"b"}', {
      type: "object",
      properties: { ops: { type: "array", items: { type: "object" } } }
    });
    expect(wire?.value).toEqual({ ops: [{ id: "el_1", x: 4 }], "path ": "a", path: "b" });
    expect(wire?.normalizations).toContain("trim_padded_key:/ops/0/id");
  });
});

describe("the executor's parse never retypes a value", () => {
  it("leaves strings, numeric text and JSON text exactly as the airlock handed them over", () => {
    const raw = JSON.stringify({
      content: '["a"]',
      query: "13.800",
      max_matches: "5",
      paths: '["a","b"]',
      nested: [{ selector: '[data-ex="gripper"]', n: "3" }]
    });
    const parsed = parseToolArgumentsStrict(raw, { toolName: "workspace_search" });
    expect(parsed.ok && parsed.args).toEqual(JSON.parse(raw));
  });

  it("fails closed on a non-object", () => {
    expect(parseToolArgumentsStrict("[1,2]").ok).toBe(false);
    expect(parseToolArgumentsStrict('"x"').ok).toBe(false);
  });
});
