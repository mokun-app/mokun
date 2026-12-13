import { describe, expect, it } from "vitest";
import { capErrorLines, validateToolArguments } from "./schema-validator.js";

describe("validateToolArguments messages", () => {
  const schema = {
    type: "object",
    properties: {
      action: { type: "string", enum: ["read", "wait", "list"] },
      nested: {
        type: "object",
        properties: { "a/b": { const: "x" } },
        additionalProperties: false
      }
    },
    required: ["action"]
  };

  it("names the allowed values and the value that arrived for an enum", () => {
    const result = validateToolArguments(schema, { action: "task" });
    expect(result.errors).toEqual([
      { path: "/action", message: 'must be one of "read", "wait", "list" (got "task")' }
    ]);
  });

  it("names the expected constant and an unknown key at nested paths", () => {
    const result = validateToolArguments(schema, {
      action: "read",
      nested: { "a/b": "y", extra: 1 }
    });
    expect(result.errors).toEqual(
      expect.arrayContaining([
        { path: "/nested", message: 'has unknown property "extra"' },
        { path: "/nested/a~1b", message: 'must be "x" (got "y")' }
      ])
    );
  });

  it("names the kind of value that arrived for a type mismatch", () => {
    const typed = {
      type: "object",
      properties: {
        edits: { type: "array", items: { type: "object" } },
        replace_all: { type: "boolean" }
      }
    };
    expect(validateToolArguments(typed, { edits: "alpha" }).errors).toEqual([
      { path: "/edits", message: "must be array (got a string)" }
    ]);
    expect(validateToolArguments(typed, { edits: ["alpha"] }).errors).toEqual([
      { path: "/edits/0", message: "must be object (got a string)" }
    ]);
    expect(validateToolArguments(typed, { replace_all: null }).errors).toEqual([
      { path: "/replace_all", message: "must be boolean (got null)" }
    ]);
  });

  it("keeps Ajv's own wording for other keywords", () => {
    const result = validateToolArguments(schema, {});
    expect(result.errors).toEqual([{ path: "/", message: "must have required property 'action'" }]);
  });
});

describe("validateToolArguments union and size messages", () => {
  it("collapses a type union into one line", () => {
    const schema = {
      type: "object",
      properties: { a: { anyOf: [{ type: "string" }, { type: "array" }] } }
    };
    expect(validateToolArguments(schema, { a: 3 }).errors).toEqual([
      { path: "/a", message: "must be string or array (got a number)" }
    ]);
  });

  it("names the discriminator values of a oneOf of objects", () => {
    const schema = {
      type: "object",
      properties: {
        c: {
          oneOf: [
            { type: "object", properties: { k: { const: "p" } }, required: ["k"] },
            { type: "object", properties: { k: { const: "q" } }, required: ["k"] }
          ]
        }
      }
    };
    expect(validateToolArguments(schema, { c: { k: "z" } }).errors).toEqual([
      { path: "/c/k", message: 'must be "p" or "q" (got "z")' }
    ]);
  });

  it("states the size and the value that failed a limit or a pattern", () => {
    const schema = {
      type: "object",
      properties: {
        list: { type: "array", minItems: 2 },
        name: { type: "string", minLength: 3, maxLength: 4 },
        id: { type: "string", pattern: "^[a-z]+$" }
      }
    };
    const messages = validateToolArguments(schema, { list: [1], name: "abcdef", id: "A1" }).errors;
    expect(messages).toEqual([
      { path: "/list", message: "must have at least 2 items (got 1)" },
      { path: "/name", message: "must have at most 4 characters (got 6)" },
      { path: "/id", message: 'must match pattern ^[a-z]+$ (got "A1")' }
    ]);
  });

  it("caps the lines at five and counts the rest", () => {
    const lines = Array.from({ length: 8 }, (_, i) => ({ path: `/${i}`, message: "bad" }));
    const capped = capErrorLines(lines);
    expect(capped).toHaveLength(6);
    expect(capped[5]).toEqual({ path: "…", message: "+3 more" });
  });
});
