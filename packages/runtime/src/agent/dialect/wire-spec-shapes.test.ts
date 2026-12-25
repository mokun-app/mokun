import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { compactToolDefinitions } from "../../tools/compact-tool-schemas.js";
import {
  SHAPE_RENDERED_PARAMETERS,
  applySpecShapes,
  renderParameterShape
} from "./wire-spec-shapes.js";
import { buildFrozenWireToolSpecs } from "../../tools/wire-tool-specs.js";

type Schema = {
  type?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  description?: string;
};

function wireProperty(tool: string, param: string): Schema {
  const spec = compactToolDefinitions(BUILTIN_TOOLS).find((entry) => entry.function.name === tool);
  return (spec?.function.parameters as Schema).properties![param]!;
}

/** Every key path of a schema subtree: `bullets`, `bullets[].text`, … */
function keyPaths(schema: Schema | undefined, at = ""): string[] {
  if (!schema) return [];
  if (schema.items) return keyPaths(schema.items, `${at}[]`);
  return Object.entries(schema.properties ?? {}).flatMap(([key, child]) => [
    `${at}${at ? "." : ""}${key}`,
    ...keyPaths(child, `${at}${at ? "." : ""}${key}`)
  ]);
}

describe("spec shapes on the frozen wire", () => {
  it("lists only declared parameters of builtin tools", () => {
    for (const [tool, params] of Object.entries(SHAPE_RENDERED_PARAMETERS)) {
      const definition = BUILTIN_TOOLS.find((entry) => entry.function.name === tool);
      expect(definition, tool).toBeDefined();
      const declared = Object.keys((definition!.function.parameters as Schema).properties ?? {});
      for (const param of params) expect(declared, `${tool}.${param}`).toContain(param);
    }
  });

  it("writes every key of the deep spec into the shape — nothing is dropped", () => {
    for (const [tool, params] of Object.entries(SHAPE_RENDERED_PARAMETERS)) {
      const definition = BUILTIN_TOOLS.find((entry) => entry.function.name === tool)!;
      // A repeated sub-shape is written once per tool and referenced elsewhere.
      const toolShapes = params.map((param) => wireProperty(tool, param).description ?? "");
      for (const param of params) {
        const original = (definition.function.parameters as Schema).properties![param]!;
        expect(wireProperty(tool, param).description, `${tool}.${param}`).toContain("Shape: ");
        for (const path of keyPaths(original)) {
          const key = path
            .split(/[.[\]]+/)
            .filter(Boolean)
            .pop()!;
          expect(toolShapes.join("\n"), `${tool}.${param} → ${path}`).toContain(`${key}`);
        }
      }
    }
  });

  it("turns the parameter into an open container of the same type", () => {
    const slides = wireProperty("create_presentation", "slides");
    expect(slides.type).toBe("array");
    expect(slides.items).toEqual({ type: "object" });
    const theme = wireProperty("create_document", "theme");
    expect(theme.type).toBe("object");
    expect(theme.properties).toBeUndefined();
  });

  it("renders enums, required markers and field notes, and references a repeated sub-shape", () => {
    const sheet = {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string", description: "Sheet name." },
        kind: { type: "string", enum: ["table", "chart"] },
        rows: { type: "array", items: { type: "array" } }
      }
    };
    const shaped = applySpecShapes("create_spreadsheet", {
      type: "object",
      properties: {
        sheets: { type: "array", description: "Sheets.", items: sheet },
        patch: {
          type: "array",
          items: { type: "object", properties: { index: { type: "number" }, sheet } }
        },
        title: { type: "string" }
      }
    }) as { properties: Record<string, Schema> };
    expect(shaped.properties.sheets!.description).toBe(
      'Sheets. Shape: [{name: string /*Sheet name.*/, kind?: "table"|"chart", rows?: [[…]]}]'
    );
    expect(shaped.properties.patch!.description).toBe(
      "Shape: [{index?: number, sheet?: <same as sheets[]>}]"
    );
    expect(shaped.properties.title).toEqual({ type: "string" });
  });

  it("renders oneOf as alternatives and references a repeated one", () => {
    const expression = {
      oneOf: [
        { type: "string" },
        {
          type: "object",
          required: ["expression"],
          properties: { expression: { type: "string" }, label: { type: "string" } }
        }
      ]
    };
    const parameters = {
      type: "object",
      properties: {
        evaluate: { type: "array", items: expression },
        seed_evaluate: { type: "array", items: expression }
      }
    };
    const shaped = applySpecShapes("workspace_browser_verify", parameters) as {
      properties: Record<string, Schema>;
    };
    expect(shaped.properties.evaluate!.description).toBe(
      "Shape: [string | {expression: string, label?: string}]"
    );
    expect(shaped.properties.seed_evaluate!.description).toBe("Shape: [<same as evaluate[]>]");
    expect(shaped.properties.evaluate!.items).toEqual({});
    expect(applySpecShapes("workspace_browser_verify", parameters)).toEqual(shaped);
  });

  it("dedupes workplan slices[] against slice", () => {
    expect(wireProperty("workplan", "slices").description).toContain("[<same as slice>]");
  });

  it("never shapes the grammar-typed edit parameters", () => {
    expect(SHAPE_RENDERED_PARAMETERS.workspace_replace).toBeUndefined();
    expect(SHAPE_RENDERED_PARAMETERS.patch_artifact).toBeUndefined();
  });

  it("leaves tools it does not list untouched", () => {
    const parameters = { type: "object", properties: { slides: { type: "array" } } };
    expect(applySpecShapes("workspace_read", parameters)).toBe(parameters);
  });

  it("writes ASCII-only shapes into the frozen native descriptions", () => {
    const frozen = buildFrozenWireToolSpecs(BUILTIN_TOOLS, { intentTracing: false });
    for (const [tool, params] of Object.entries(SHAPE_RENDERED_PARAMETERS)) {
      const spec = frozen.find((entry) => entry.function.name === tool);
      const properties = (spec?.function.parameters as Schema | undefined)?.properties ?? {};
      for (const param of params) {
        const description = properties[param]?.description ?? "";
        expect(description, `${tool}.${param}`).toContain("Shape: ");
        expect(description, `${tool}.${param}`).toMatch(/^[\x00-\x7F]*$/);
      }
    }
  });
});

describe("renderParameterShape", () => {
  it("renders anyOf like oneOf", () => {
    const shape = renderParameterShape({
      type: "object",
      properties: { target: { anyOf: [{ type: "string" }, { type: "integer" }] } }
    });
    expect(shape).toBe("{target?: string | number}");
  });

  it("renders a type array as alternatives instead of any", () => {
    const shape = renderParameterShape({
      type: "object",
      properties: {
        label: { type: ["string", "null"] },
        ids: { type: ["array", "null"], items: { type: "string" } }
      }
    });
    expect(shape).toBe("{label?: string|null, ids?: [string]|null}");
  });

  it("reads an already shaped description as the type and keeps only the lead as the note", () => {
    const shaped = applySpecShapes("create_presentation", {
      type: "object",
      properties: {
        slides: {
          type: "array",
          description: "Slides to render.",
          items: {
            type: "object",
            properties: { title: { type: "string", description: "Heading." } }
          }
        }
      }
    });
    const shape = renderParameterShape(shaped);
    expect(shape).toBe("{slides?: [{title?: string /*Heading.*/}] /*Slides to render.*/}");
    expect(shape.match(/\/\*/g)).toHaveLength(2);
  });

  it("never lets a description close its comment early", () => {
    const shape = renderParameterShape({
      type: "object",
      properties: { note: { type: "string", description: "ends */ here" } }
    });
    expect(shape).toBe("{note?: string /*ends * / here*/}");
  });
});
