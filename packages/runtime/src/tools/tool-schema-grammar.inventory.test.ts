/**
 * Grammar-safe tool schemas. Grammar-constrained serving (llama.cpp's
 * JSON-schema grammar) writes an object's declared properties in DECLARED
 * order and forbids a declared name among its extra keys. So a nested object
 * that accepts extra keys AND declares optional ones punishes the order a
 * model naturally writes: the live tool-contract eval (2026-09-30) saw every
 * whiteboard op that put `frame` before `id` come out as `"id "` / `"id\": "`
 * — the call ran without its target, four times in a row.
 *
 * Rule: a NESTED object with `additionalProperties: true` declares only its
 * required keys; the rest of its shape lives in the tool's description card.
 * The root parameters object is exempt (chat templates pass parameters one
 * by one). Waivers are dated: re-measure with the live eval before lifting.
 *
 * The order applies to CLOSED objects too: once a key is written, no key
 * declared before it can follow. A nested object with many optional keys is a
 * union of shapes (Word block, slide) that no single declared order serves —
 * session e9ca221d (2026-10-04, Splash/llguidance): every heading written as
 * `type, level, …` lost its `text` (declared before `level`) and came out as
 * `table: {rows: []}`, 23 blocks dropped twice. Such an object is declared open
 * with only its discriminator, its shapes in the card.
 *
 * The ROOT is ordered too (Splash/llguidance), and there the content of a
 * create-or-change tool is optional (`whiteboard` or `ops`, `blocks` or
 * `patch`) — nothing forces it. A model writes short metadata first, so
 * content declared before `title` was foreclosed by it: Design-tab eval
 * 2026-10-09, `{path, title, change_summary}` four times in a row, no board.
 * Rule: in an artifact tool, every optional structured root key comes after
 * every optional scalar one. Whatever order the model picks, a grammar then
 * drops only metadata, never the content.
 *
 * The same silent loss hits any tool whose work key is optional because the
 * call stays valid without it — run_analysis without `code` is a file overview.
 * There the payload is a scalar and the model names its inputs first, so
 * "containers last" is the wrong order. No schema keyword marks a work key, so
 * these payloads are named with their measurement: strict Splash A/B, Qwen3.6-
 * 35B-A3B, 2026-10-09, `code` declared first was lost in 10/10 calls
 * (`{files, header_row}`), after the inputs in 2/11. The same A/B rejected
 * reorders elsewhere: `path` after the window keys in workspace_read lost the
 * window in 6/17 calls (path first: 1/17 lost the path), and filters last in
 * web_search lost `query` — measure before moving a key. A target lost that
 * way (workspace_read without `path` but with `limit`) is caught at run time
 * instead: `foreclosedTargetNotes` in `agent/airlock/wire-normalizer.ts` reads
 * it as order evidence and the session moves to the text transport.
 */

import { describe, expect, it } from "vitest";
import { ARTIFACT_TOOL_NAMES } from "../agent/artifact-tool-names.js";
import { compactToolDefinitions } from "../agent/compact-tool-schemas.js";
import { toWireToolDefinitions } from "../provider/strict-tools.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";

/** More optional keys than this in one nested object = a union in disguise. */
const MAX_ORDERED_OPTIONAL_KEYS = 12;

const UNION_WAIVERS: Record<string, { expiresAt: string; reason: string }> = {
  create_presentation: {
    expiresAt: "2026-12-31",
    reason:
      "slides/items (23 optional keys) is the same class as the Word block; measure the artifacts eval pack before opening it"
  }
};

function unionTraps(value: unknown, at: string, out: string[]): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) unionTraps(item, at, out);
    return;
  }
  const schema = value as Record<string, unknown>;
  if (schema.properties && typeof schema.properties === "object") {
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    const optional = Object.keys(schema.properties).filter((name) => !required.has(name));
    if (optional.length > MAX_ORDERED_OPTIONAL_KEYS)
      out.push(`${at} (${optional.length} optional keys)`);
  }
  for (const [key, child] of Object.entries(schema)) {
    if (key === "properties" && child && typeof child === "object") {
      for (const [name, prop] of Object.entries(child as Record<string, unknown>))
        unionTraps(prop, `${at}.${name}`, out);
    } else if (key !== "enum") {
      unionTraps(child, `${at}/${key}`, out);
    }
  }
}

function orderTraps(value: unknown, at: string, out: string[]): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) orderTraps(item, at, out);
    return;
  }
  const schema = value as Record<string, unknown>;
  if (
    schema.type === "object" &&
    schema.additionalProperties === true &&
    schema.properties &&
    typeof schema.properties === "object"
  ) {
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    const optional = Object.keys(schema.properties).filter((name) => !required.has(name));
    if (optional.length > 0) out.push(`${at} {${optional.join(", ")}}`);
  }
  for (const [key, child] of Object.entries(schema)) {
    if (key === "properties" && child && typeof child === "object") {
      for (const [name, prop] of Object.entries(child as Record<string, unknown>))
        orderTraps(prop, `${at}.${name}`, out);
    } else if (key !== "enum") {
      orderTraps(child, `${at}/${key}`, out);
    }
  }
}

const MORE_PROPERTIES = [
  "additionalProperties",
  "unevaluatedProperties",
  "patternProperties"
] as const;

/**
 * Containers a strict-mode grammar compiles to "empty only". Emulates the
 * closure Splash (`_strict_schema`) and vLLM / SGLang XGrammar `strict` apply
 * to what Mokun sends: an object that does not say which keys it takes beyond
 * its declared ones takes none, an array without `items` takes no element.
 * An item-less `rows` cell array let the model write only `[]` — every row of
 * a workbook empty, ten identical retries (live eval 2026-10-05). The root is
 * exempt: a keyless root is a no-argument tool.
 */
function strictEmptyContainers(value: unknown, at: string, out: string[], isRoot: boolean): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) strictEmptyContainers(item, at, out, false);
    return;
  }
  const schema = value as Record<string, unknown>;
  const union =
    schema.anyOf !== undefined || schema.oneOf !== undefined || schema.$ref !== undefined;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (!union && !isRoot) {
    const isObject =
      types.includes("object") || (schema.type === undefined && schema.properties !== undefined);
    if (isObject) {
      const declared =
        schema.properties && typeof schema.properties === "object"
          ? Object.keys(schema.properties)
          : [];
      const open = MORE_PROPERTIES.some(
        (key) => schema[key] !== undefined && schema[key] !== false
      );
      if (declared.length === 0 && !open) out.push(`${at} (object: only {})`);
    }
    if (types.includes("array")) {
      const prefix = Array.isArray(schema.prefixItems)
        ? schema.prefixItems
        : Array.isArray(schema.items)
          ? schema.items
          : [];
      const items = Array.isArray(schema.items) ? undefined : schema.items;
      const takesItems =
        items !== undefined
          ? items !== false
          : schema.unevaluatedItems !== undefined && schema.unevaluatedItems !== false;
      if (!takesItems && prefix.length === 0) out.push(`${at} (array: only [])`);
    }
  }
  for (const [key, child] of Object.entries(schema)) {
    if (key === "properties" && child && typeof child === "object") {
      for (const [name, prop] of Object.entries(child as Record<string, unknown>)) {
        strictEmptyContainers(prop, `${at}.${name}`, out, false);
      }
    } else if (!["enum", "const", "default", "examples", "required"].includes(key)) {
      strictEmptyContainers(child, `${at}/${key}`, out, false);
    }
  }
}

function isStructured(schema: unknown): boolean {
  if (!schema || typeof schema !== "object") return false;
  const record = schema as Record<string, unknown>;
  const types = Array.isArray(record.type) ? record.type : [record.type];
  if (types.includes("object") || types.includes("array")) return true;
  if (record.type === undefined && record.properties !== undefined) return true;
  return ["anyOf", "oneOf"].some(
    (key) => Array.isArray(record[key]) && (record[key] as unknown[]).some(isStructured)
  );
}

/** Optional scalar root keys a grammar would foreclose once an earlier optional structure is written. */
function rootContentOrderTraps(parameters: unknown): string[] {
  const root = (parameters ?? {}) as { properties?: Record<string, unknown>; required?: unknown };
  const required = new Set(Array.isArray(root.required) ? (root.required as string[]) : []);
  const traps: string[] = [];
  let firstStructure: string | undefined;
  for (const [name, schema] of Object.entries(root.properties ?? {})) {
    if (required.has(name)) continue;
    if (isStructured(schema)) firstStructure ??= name;
    else if (firstStructure) traps.push(`${name} after ${firstStructure}`);
  }
  return traps;
}

/** Measured work keys (see header): every optional root key but `trailing` is declared before them. */
const MEASURED_ROOT_PAYLOADS: Record<string, { payload: string; trailing: readonly string[] }> = {
  run_analysis: { payload: "code", trailing: ["output_file"] }
};

/** Optional root keys declared after the payload, which a grammar would let foreclose it. */
function rootPayloadOrderTraps(
  parameters: unknown,
  payload: string,
  trailing: readonly string[]
): string[] {
  const root = (parameters ?? {}) as { properties?: Record<string, unknown>; required?: unknown };
  const names = Object.keys(root.properties ?? {});
  if (!names.includes(payload)) return [`${payload} not declared`];
  const required = new Set(Array.isArray(root.required) ? (root.required as string[]) : []);
  return names
    .slice(names.indexOf(payload) + 1)
    .filter((name) => !required.has(name) && !trailing.includes(name))
    .map((name) => `${name} after ${payload}`);
}

describe("tool schema grammar inventory", () => {
  it("declares artifact content after the metadata a model writes first", () => {
    const traps: string[] = [];
    const checked: string[] = [];
    for (const tool of compactToolDefinitions(BUILTIN_TOOLS)) {
      if (!ARTIFACT_TOOL_NAMES.has(tool.function.name)) continue;
      checked.push(tool.function.name);
      for (const trap of rootContentOrderTraps(tool.function.parameters))
        traps.push(`${tool.function.name}: ${trap}`);
    }
    expect(traps).toEqual([]);
    expect(checked).toEqual(
      expect.arrayContaining([
        "create_whiteboard_artifact",
        "create_document",
        "create_presentation"
      ])
    );
  });

  it("flags metadata declared after optional content (the D5 shape)", () => {
    expect(
      rootContentOrderTraps({
        type: "object",
        properties: {
          path: { type: "string" },
          whiteboard: { type: "object", additionalProperties: true },
          ops: { type: "array", items: { type: "object" } },
          title: { type: "string" },
          change_summary: { type: "string" }
        },
        required: []
      })
    ).toEqual(["title after whiteboard", "change_summary after whiteboard"]);
    // A required structure is forced by the grammar; it forecloses nothing it needs.
    expect(
      rootContentOrderTraps({
        type: "object",
        properties: {
          path: { type: "string" },
          tracker: { type: "object" },
          title: { type: "string" }
        },
        required: ["tracker"]
      })
    ).toEqual([]);
  });

  it("declares a measured payload after the inputs a model names first", () => {
    const wire = new Map(
      compactToolDefinitions(BUILTIN_TOOLS).map((tool) => [tool.function.name, tool])
    );
    const traps: string[] = [];
    for (const [name, { payload, trailing }] of Object.entries(MEASURED_ROOT_PAYLOADS)) {
      const tool = wire.get(name);
      if (!tool) {
        traps.push(`${name}: not a builtin`);
        continue;
      }
      for (const trap of rootPayloadOrderTraps(tool.function.parameters, payload, trailing))
        traps.push(`${name}: ${trap}`);
    }
    expect(traps).toEqual([]);
  });

  it("flags inputs declared after the payload (the run_analysis shape)", () => {
    expect(
      rootPayloadOrderTraps(
        {
          type: "object",
          properties: {
            code: { type: "string" },
            file: { type: "string" },
            files: { type: "array", items: { type: "string" } },
            output_file: { type: "string" }
          },
          required: []
        },
        "code",
        ["output_file"]
      )
    ).toEqual(["file after code", "files after code"]);
  });

  it("leaves no container a strict-mode grammar can only write empty", () => {
    const traps: string[] = [];
    for (const tool of toWireToolDefinitions(BUILTIN_TOOLS, { closeObjects: true, strict: true })) {
      strictEmptyContainers(tool.function.parameters, tool.function.name, traps, true);
    }
    expect(traps).toEqual([]);
  });

  it("declares no optional keys in open nested objects", () => {
    const traps: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const root = (tool.function.parameters ?? {}) as { properties?: Record<string, unknown> };
      for (const [name, prop] of Object.entries(root.properties ?? {}))
        orderTraps(prop, `${tool.function.name}.${name}`, traps);
    }
    expect(traps).toEqual([]);
  });

  it("declares no union-sized nested objects (declared key order cannot fit them)", () => {
    const traps: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      if (tool.function.name in UNION_WAIVERS) continue;
      const root = (tool.function.parameters ?? {}) as { properties?: Record<string, unknown> };
      for (const [name, prop] of Object.entries(root.properties ?? {}))
        unionTraps(prop, `${tool.function.name}.${name}`, traps);
    }
    expect(traps).toEqual([]);
  });

  it("keeps waivers dated and live", () => {
    const names = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    for (const [name, waiver] of Object.entries(UNION_WAIVERS)) {
      expect(names.has(name), name).toBe(true);
      expect(
        Date.parse(`${waiver.expiresAt}T23:59:59Z`) > Date.now(),
        `${name} waiver expired`
      ).toBe(true);
    }
  });
});
