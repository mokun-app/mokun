import { describe, expect, it } from "vitest";

import { renderParameterShape } from "../dialect/wire-spec-shapes.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { buildFrozenWireToolSpecs } from "../../tools/wire-tool-specs.js";
import { renderInbandToolPrompt, toInbandTools } from "./inband-render.js";
import type { InbandTool } from "../dialect/dialect-types.js";

const ITEM = {
  type: "object",
  properties: {
    label: { type: "string", description: "Shown text." },
    weight: { type: "integer" }
  },
  required: ["label"]
};

const TOOL: InbandTool = {
  name: "board_edit",
  description: "Edit a board.",
  parameters: {
    type: "object",
    properties: {
      board: { type: "string", description: "Board id." },
      mode: { type: "string", enum: ["add", "remove"] },
      target: { oneOf: [{ type: "string" }, { type: "number" }] },
      tags: { type: "array", items: { type: "string" } },
      primary: ITEM,
      extras: { type: "array", items: ITEM }
    },
    required: ["board", "mode"]
  }
};

describe("renderParameterShape", () => {
  const shape = renderParameterShape(TOOL.parameters!);

  it("marks optional fields and writes required ones bare", () => {
    expect(shape).toContain("board: string /*Board id.*/");
    expect(shape).toContain('mode: "add"|"remove"');
    expect(shape).toContain("tags?: [string]");
  });

  it("writes oneOf as alternatives and nested objects as shapes", () => {
    expect(shape).toContain("target?: string | number");
    expect(shape).toContain("primary?: {label: string /*Shown text.*/, weight?: number}");
  });

  it("references a repeated long sub-shape by its first path", () => {
    expect(shape).toContain("extras?: [<same as primary>]");
  });

  it("renders a parameterless tool as an empty object", () => {
    expect(renderParameterShape({ type: "object", properties: {} })).toBe("{}");
  });

  it("is byte-identical across renders", () => {
    expect(renderParameterShape(structuredClone(TOOL.parameters!))).toBe(shape);
  });
});

describe("renderInbandToolPrompt parameters", () => {
  it("carries shapes, not JSON schema", () => {
    const prompt = renderInbandToolPrompt([TOOL], "hermes");
    expect(prompt).toContain("### board_edit\nEdit a board.\nParameters: {board: string");
    expect(prompt).not.toContain('"properties"');
    expect(renderInbandToolPrompt([TOOL], "hermes")).toBe(prompt);
  });

  it("is ASCII-only whatever the shape and legend carry", () => {
    const prompt = renderInbandToolPrompt(
      [
        {
          name: "open_list",
          description: "List \u2014 open",
          parameters: {
            type: "object",
            properties: { rows: { type: "array" }, any: { type: "object" } }
          }
        }
      ],
      "hermes"
    );
    expect(prompt).toMatch(/^[\x00-\x7F]*$/);
    expect(prompt).toContain("rows?: [...]");
  });

  it("renders an already shaped parameter once, without a nested comment", () => {
    const [spec] = toInbandTools(
      buildFrozenWireToolSpecs(
        BUILTIN_TOOLS.filter((tool) => tool.function.name === "create_presentation"),
        { intentTracing: false }
      )
    );
    const prompt = renderInbandToolPrompt([spec!], "hermes");
    expect(prompt).not.toContain("Shape:");
    expect(prompt).not.toMatch(/\[\{\.\.\.\}\] \/\*/);
    // Comments never nest: every `/*` closes before the next one opens.
    expect(prompt).not.toMatch(/\/\*(?:(?!\*\/).)*\/\*/);
  });
});
