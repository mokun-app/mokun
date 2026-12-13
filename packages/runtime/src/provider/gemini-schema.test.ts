import { describe, expect, it } from "vitest";

import { toGeminiParameters } from "./gemini-schema.js";

describe("toGeminiParameters", () => {
  it("drops keywords Gemini rejects and upper-cases types", () => {
    const lowered = toGeminiParameters({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      additionalProperties: false,
      properties: {
        path: { type: "string", format: "uri", description: "File path", examples: ["a"] },
        when: { type: "string", format: "date-time" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 }
      },
      required: ["path", "ghost"]
    });
    expect(lowered).toEqual({
      type: "OBJECT",
      properties: {
        path: { type: "STRING", description: "File path" },
        when: { type: "STRING", format: "date-time" },
        limit: { type: "INTEGER", minimum: 1, maximum: 50 }
      },
      required: ["path"]
    });
    expect(JSON.stringify(lowered)).not.toMatch(/additionalProperties|\$schema|examples|default/);
  });

  it("lowers nullable unions, oneOf, const and non-string enums", () => {
    const lowered = toGeminiParameters({
      type: "object",
      properties: {
        name: { type: ["string", "null"] },
        mode: { oneOf: [{ type: "string", enum: ["a", "b"] }, { type: "integer" }] },
        kind: { const: "fixed" },
        level: { type: "integer", enum: [1, 2, 3] },
        maybe: { anyOf: [{ type: "number" }, { type: "null" }] }
      }
    });
    const properties = lowered?.properties as Record<string, Record<string, unknown>>;
    expect(properties.name).toEqual({ type: "STRING", nullable: true });
    expect(properties.mode).toEqual({
      anyOf: [{ type: "STRING", enum: ["a", "b"] }, { type: "INTEGER" }]
    });
    expect(properties.kind).toEqual({ type: "STRING", enum: ["fixed"] });
    expect(properties.level).toEqual({ type: "INTEGER" });
    expect(properties.maybe).toEqual({ type: "NUMBER", nullable: true });
  });

  it("inlines local $ref, merges allOf and gives arrays typed items", () => {
    const lowered = toGeminiParameters({
      type: "object",
      $defs: {
        edit: { type: "object", properties: { old: { type: "string" } }, required: ["old"] }
      },
      properties: {
        edits: { type: "array", items: { $ref: "#/$defs/edit" } },
        tags: { type: "array" },
        merged: {
          allOf: [
            { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
            { properties: { b: { type: "boolean" } } }
          ]
        },
        unresolved: { $ref: "https://example.com/schema.json", description: "external" }
      }
    });
    const properties = lowered?.properties as Record<string, Record<string, unknown>>;
    expect(properties.edits).toEqual({
      type: "ARRAY",
      items: { type: "OBJECT", properties: { old: { type: "STRING" } }, required: ["old"] }
    });
    expect(properties.tags).toEqual({ type: "ARRAY", items: { type: "STRING" } });
    expect(properties.merged).toEqual({
      type: "OBJECT",
      properties: { a: { type: "STRING" }, b: { type: "BOOLEAN" } },
      required: ["a"]
    });
    expect(properties.unresolved).toEqual({ description: "external" });
    expect(JSON.stringify(lowered)).not.toContain("$defs");
  });

  it("turns a nested free-form object into JSON text and omits empty roots", () => {
    const lowered = toGeminiParameters({
      type: "object",
      properties: { options: { type: "object", additionalProperties: true, description: "Opts" } }
    });
    expect((lowered?.properties as Record<string, unknown>).options).toEqual({
      type: "STRING",
      description: "Opts (JSON object)"
    });
    expect(toGeminiParameters({ type: "object", properties: {} })).toBeUndefined();
    expect(toGeminiParameters(undefined)).toBeUndefined();
  });
});

describe("toGeminiParameters $ref handling", () => {
  it("resolves a $ref chain nested deeper than the hop cap counts properties", () => {
    let node: Record<string, unknown> = { type: "string", description: "leaf" };
    for (let level = 0; level < 12; level += 1) {
      node = { type: "object", properties: { next: node } };
    }
    const lowered = toGeminiParameters({
      type: "object",
      properties: { root: { $ref: "#/$defs/deep" } },
      $defs: { deep: node }
    });
    let cursor = (lowered?.properties as Record<string, Record<string, unknown>>).root!;
    for (let level = 0; level < 12; level += 1) {
      cursor = (cursor.properties as Record<string, Record<string, unknown>>).next!;
    }
    expect(cursor).toEqual({ type: "STRING", description: "leaf" });
  });

  it("treats a malformed percent escape as an unresolvable ref", () => {
    const lowered = toGeminiParameters({
      type: "object",
      properties: { a: { $ref: "#/$defs/%E0%A4%A", description: "kept" }, b: { type: "string" } },
      $defs: {}
    });
    expect(lowered?.properties).toMatchObject({
      a: { description: "kept" },
      b: { type: "STRING" }
    });
  });
});
