import { describe, expect, it } from "vitest";

import { FILE_TOOLS } from "./file-tools.js";
import { toStrictToolDefinitions } from "../../provider/strict-tools.js";
import { validateToolArguments } from "../../agent/airlock/schema-validator.js";

/**
 * The document spec params used to be prose-only
 * `type: "object"` bags. Under grammar enforcement (strict-tools closes every
 * object that doesn't set additionalProperties), that compiled to a grammar
 * accepting ONLY the empty object — these tests pin the repaired contract:
 * canonical specs and documented shorthands validate, hallucinated keys on
 * closed shapes and enum/type violations do not.
 */

function strictParams(toolName: string): Record<string, unknown> {
  const tool = FILE_TOOLS.find((t) => t.function.name === toolName);
  expect(tool, toolName).toBeDefined();
  const [strict] = toStrictToolDefinitions([tool!]);
  return strict!.function.parameters as Record<string, unknown>;
}

describe("artifact spec schemas under strict grammar", () => {
  it("closes the document theme shape: hallucinated keys and bad types fail", () => {
    const params = strictParams("create_document");
    const good = validateToolArguments(params, {
      title: "Preisliste",
      theme: { headerFill: "1F3864", headerColor: "FFFFFF", font: "Helvetica", fontSize: 11 },
      blocks: [
        {
          type: "paragraph",
          runs: [{ text: "Behauptung", footnote: "Quelle A" }, { text: " folgt." }]
        },
        {
          type: "table",
          table: {
            columns: ["Position", "Preis"],
            rows: [["Beratung", "120 €"]],
            zebra: true,
            theme: { zebraFill: "F2F5FA" }
          }
        }
      ]
    });
    expect(good.errors).toEqual([]);
    expect(good.valid).toBe(true);
    // A block is open after its required `type` (grammar key order): any field order is valid.
    expect(
      validateToolArguments(params, {
        blocks: [{ type: "heading", level: 1, id: "k1", text: "Einleitung" }]
      }).valid
    ).toBe(true);
    expect(validateToolArguments(params, { blocks: [{ text: "ohne Typ" }] }).valid).toBe(false);
    expect(
      validateToolArguments(params, {
        theme: { headerFill: "1F3864", accentGradient: "linear" }
      }).valid
    ).toBe(false);
    expect(
      validateToolArguments(params, {
        theme: { fontSize: "elf" }
      }).valid
    ).toBe(false);
    expect(
      validateToolArguments(params, {
        blocks: [
          { type: "toc", toc: true },
          { type: "heading", heading: "Intro", level: 1 }
        ]
      }).valid
    ).toBe(true);
    expect(
      validateToolArguments(params, {
        blocks: [
          { type: "toc", toc: { depth: 3, title: "Inhaltsverzeichnis" } },
          { type: "heading", level: 1, text: "Intro" }
        ]
      }).valid
    ).toBe(true);
  });
});
