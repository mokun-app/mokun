import { describe, expect, it } from "vitest";

import { renderParameterShape } from "../wire-spec-shapes.js";
import { renderInbandToolPrompt } from "./inband-render.js";
import type { InbandTool } from "./dialect-types.js";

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
});
