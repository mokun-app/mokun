import { describe, it, expect } from "vitest";
import {
  GRAMMAR_SAFE_MAX_REPETITION,
  jsonSchemaMaxItems,
  toWireToolDefinitions
} from "./strict-tools.js";
import type { ProviderToolDefinition } from "./openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { CHAT_TOOL_GROUP_MEMBERS, CHAT_TOOL_GROUP_ORDER } from "../tools/chat-tool-groups.js";

const strictWire = (tools: ProviderToolDefinition[]): ProviderToolDefinition[] =>
  toWireToolDefinitions(tools, { closeObjects: true, strict: true });

const tool = (parameters: Record<string, unknown>): ProviderToolDefinition => ({
  type: "function",
  function: { name: "t", description: "d", parameters }
});

const REPETITION_KEYS = ["maxItems", "minItems", "maxLength", "minLength"] as const;

function collectRepetitionBounds(
  node: unknown,
  path: string,
  out: Array<{ path: string; value: number }>
): void {
  if (Array.isArray(node)) {
    node.forEach((child, index) => collectRepetitionBounds(child, `${path}[${index}]`, out));
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  for (const key of REPETITION_KEYS) {
    if (typeof obj[key] === "number") {
      out.push({ path: `${path}.${key}`, value: obj[key] });
    }
  }
  for (const [key, child] of Object.entries(obj)) {
    collectRepetitionBounds(child, `${path}.${key}`, out);
  }
}

function expectGrammarSafeSchemas(tools: ProviderToolDefinition[], label: string): void {
  const bounds: Array<{ path: string; value: number }> = [];
  for (const spec of tools) {
    collectRepetitionBounds(spec.function.parameters, spec.function.name, bounds);
  }
  for (const bound of bounds) {
    expect(bound.value, `${label} ${bound.path}`).toBeLessThanOrEqual(GRAMMAR_SAFE_MAX_REPETITION);
  }
}

describe("toWireToolDefinitions strict loopback", () => {
  it("adds strict:true and additionalProperties:false on the root object", () => {
    const [out] = strictWire([
      tool({ type: "object", properties: { path: { type: "string" } }, required: ["path"] })
    ]);
    expect(out!.function.strict).toBe(true);
    expect(out!.function.parameters).toEqual({
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
      additionalProperties: false
    });
  });

  it("recurses into nested objects, arrays, and anyOf branches", () => {
    const [out] = strictWire([
      tool({
        type: "object",
        properties: {
          edits: {
            type: "array",
            items: { type: "object", properties: { find: { type: "string" } } }
          },
          target: { anyOf: [{ type: "object", properties: { line: { type: "number" } } }] }
        }
      })
    ]);
    const params = out!.function.parameters as Record<string, any>;
    expect(params.additionalProperties).toBe(false);
    expect(params.properties.edits.items.additionalProperties).toBe(false);
    expect(params.properties.target.anyOf[0].additionalProperties).toBe(false);
  });

  it("leaves required untouched (optional properties stay optional)", () => {
    const [out] = strictWire([
      tool({
        type: "object",
        properties: { a: { type: "string" }, b: { type: "string" } },
        required: ["a"]
      })
    ]);
    expect((out!.function.parameters as Record<string, unknown>).required).toEqual(["a"]);
  });

  it("respects an explicit additionalProperties already set", () => {
    const [out] = strictWire([
      tool({ type: "object", properties: {}, additionalProperties: true })
    ]);
    expect((out!.function.parameters as Record<string, unknown>).additionalProperties).toBe(true);
  });

  it("gives an item-less array explicit items:{} so a strict grammar admits elements", () => {
    const [out] = strictWire([
      tool({
        type: "object",
        properties: {
          rows: { type: "array", items: { type: "array", maxItems: 100, description: "cells" } },
          tags: { type: ["array", "null"] },
          tuple: { type: "array", prefixItems: [{ type: "string" }] },
          names: { type: "array", items: { type: "string" } }
        }
      })
    ]);
    const params = out!.function.parameters as Record<string, any>;
    expect(params.properties.rows.items).toEqual({
      type: "array",
      maxItems: 100,
      description: "cells",
      items: {}
    });
    expect(params.properties.tags.items).toEqual({});
    // A tuple stays a tuple; declared items stay declared.
    expect(params.properties.tuple.items).toBeUndefined();
    expect(params.properties.names.items).toEqual({ type: "string" });
  });

  it("keeps a nested object that declares no keys open, closes declared ones and a keyless root", () => {
    const [out, noargs] = strictWire([
      tool({
        type: "object",
        properties: {
          headers: { type: "object", description: "free-form" },
          edits: { type: "array", items: { type: "object" } },
          empty: { type: "object", properties: {} },
          patterned: { type: "object", patternProperties: { "^x-": { type: "string" } } },
          shaped: { type: "object", properties: { row: { type: "number" } } }
        }
      }),
      tool({ type: "object", properties: {} })
    ]);
    const params = out!.function.parameters as Record<string, any>;
    expect(params.additionalProperties).toBe(false);
    expect(params.properties.headers.additionalProperties).toBe(true);
    expect(params.properties.edits.items.additionalProperties).toBe(true);
    expect(params.properties.empty.additionalProperties).toBe(true);
    expect(params.properties.patterned.additionalProperties).toBe(false);
    expect(params.properties.shaped.additionalProperties).toBe(false);
    // A keyless ROOT is a no-argument tool: closed.
    expect((noargs!.function.parameters as Record<string, unknown>).additionalProperties).toBe(
      false
    );
  });

  it("does not mutate the input definitions", () => {
    const input = tool({ type: "object", properties: { x: { type: "string" } } });
    const snapshot = JSON.parse(JSON.stringify(input));
    strictWire([input]);
    expect(input).toEqual(snapshot);
  });

  it("handles tools without parameters", () => {
    const [out] = strictWire([{ type: "function", function: { name: "noop" } }]);
    expect(out!.function.strict).toBe(true);
    expect(out!.function.parameters).toBeUndefined();
  });

  it("drops maxItems/maxLength above the llama.cpp GBNF repetition cap", () => {
    const [out] = strictWire([
      tool({
        type: "object",
        properties: {
          rows: { type: "array", maxItems: 10_000, items: { type: "array", maxItems: 100 } },
          title: { type: "string", maxLength: 16_000 },
          blocks: { type: "array", maxItems: 500 }
        }
      })
    ]);
    const params = out!.function.parameters as Record<string, any>;
    expect(params.properties.rows.maxItems).toBeUndefined();
    expect(params.properties.rows.items.maxItems).toBe(100);
    expect(params.properties.title.maxLength).toBeUndefined();
    expect(params.properties.blocks.maxItems).toBe(500);
  });
});

describe("toWireToolDefinitions", () => {
  it("strips unsafe repetition without closing objects when closeObjects is false", () => {
    const [out] = toWireToolDefinitions(
      [
        tool({
          type: "object",
          properties: {
            rows: { type: "array", maxItems: 10_000, items: { type: "string" } }
          }
        })
      ],
      { closeObjects: false, strict: false }
    );
    expect(out!.function.strict).toBeUndefined();
    const params = out!.function.parameters as Record<string, any>;
    expect(params.additionalProperties).toBeUndefined();
    expect(params.properties.rows.maxItems).toBeUndefined();
  });

  it("opens item-less arrays and keyless nested objects on the hosted wire without closing anything", () => {
    const [out] = toWireToolDefinitions(
      [
        tool({
          type: "object",
          properties: {
            rows: { type: "array", items: { type: "array" } },
            headers: { type: "object" },
            shaped: { type: "object", properties: { a: { type: "string" } } },
            tuple: { type: "array", prefixItems: [{ type: "string" }] }
          }
        })
      ],
      { closeObjects: false, strict: false }
    );
    const params = out!.function.parameters as Record<string, any>;
    expect(out!.function.strict).toBeUndefined();
    expect(params.additionalProperties).toBeUndefined();
    expect(params.properties.rows.items).toEqual({ type: "array", items: {} });
    expect(params.properties.headers.additionalProperties).toBe(true);
    expect(params.properties.shaped.additionalProperties).toBeUndefined();
    expect(params.properties.tuple.items).toBeUndefined();
  });
});

describe("jsonSchemaMaxItems", () => {
  it("omits bounds llama.cpp cannot compile and keeps grammar-safe ones", () => {
    expect(jsonSchemaMaxItems(10_000)).toEqual({});
    expect(jsonSchemaMaxItems(500)).toEqual({ maxItems: 500 });
    expect(jsonSchemaMaxItems(GRAMMAR_SAFE_MAX_REPETITION)).toEqual({
      maxItems: GRAMMAR_SAFE_MAX_REPETITION
    });
  });
});

describe("builtin tool catalog is grammar-safe on the wire", () => {
  it("copies no GBNF-uncompilable repetition bound onto any builtin schema", () => {
    expectGrammarSafeSchemas(BUILTIN_TOOLS, "source");
  });

  it("keeps every chat tool group grammar-safe for loopback and remote llama.cpp", () => {
    const byName = new Map(BUILTIN_TOOLS.map((spec) => [spec.function.name, spec]));
    for (const group of CHAT_TOOL_GROUP_ORDER) {
      const members = CHAT_TOOL_GROUP_MEMBERS[group];
      const tools = members.map((name) => {
        const spec = byName.get(name);
        expect(spec, `${group}.${name} missing from BUILTIN_TOOLS`).toBeDefined();
        return spec!;
      });
      expectGrammarSafeSchemas(
        toWireToolDefinitions(tools, { closeObjects: false, strict: false }),
        `${group} remote`
      );
      expectGrammarSafeSchemas(
        toWireToolDefinitions(tools, { closeObjects: true, strict: true }),
        `${group} loopback`
      );
    }
  });

  it("keeps the full builtin catalog grammar-safe for both wire intensities", () => {
    expectGrammarSafeSchemas(
      toWireToolDefinitions(BUILTIN_TOOLS, { closeObjects: false, strict: false }),
      "catalog remote"
    );
    expectGrammarSafeSchemas(
      toWireToolDefinitions(BUILTIN_TOOLS, { closeObjects: true, strict: true }),
      "catalog loopback"
    );
  });
});
