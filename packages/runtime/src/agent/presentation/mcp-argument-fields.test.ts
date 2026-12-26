import { describe, expect, it } from "vitest";

import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { mcpArgumentFields } from "./mcp-argument-fields.js";
import type { PermissionFieldPhrases } from "../../contracts/permission-presentation.js";

/** The fields as a reader sees them: depth, label, value and whether it is a block. */
function read(fields: PermissionFieldPhrases[], locale?: "de") {
  const text = (value: PermissionFieldPhrases["label"]) =>
    (locale ? renderStepPhrase(locale, value) : undefined) ?? renderBasePhrase(value);
  return fields.map((field) => ({
    depth: field.depth,
    label: text(field.label),
    value: text(field.value),
    ...(field.block ? { block: true } : {}),
    ...(field.hint ? { hint: text(field.hint) } : {})
  }));
}

const RUN_CODE_SCHEMA = {
  type: "object",
  properties: {
    echo: { type: "boolean", default: false },
    code: { type: "string", description: "The R code to run." },
    max_rows: { type: "integer" }
  },
  required: ["code"]
};

describe("MCP arguments as a read-only form", () => {
  it("leads with required fields, names the rest in words and keeps code as a block", () => {
    const fields = mcpArgumentFields(
      { max_rows: 50, code: 'survey <- read.csv("garden.csv")\nsummary(survey$beds)', echo: false },
      RUN_CODE_SCHEMA
    );
    expect(read(fields)).toEqual([
      {
        depth: 0,
        label: "Code",
        value: 'survey <- read.csv("garden.csv")\nsummary(survey$beds)',
        block: true,
        hint: "The R code to run."
      },
      { depth: 0, label: "Max rows", value: "50" }
    ]);
  });

  it("reads booleans, enum titles and secrets in the dialog's language", () => {
    const schema = {
      type: "object",
      properties: {
        notify: { type: "boolean", title: "Notify the team" },
        visibility: {
          type: "string",
          oneOf: [
            { const: "team", title: "Everyone in the team" },
            { const: "me", title: "Only me" }
          ]
        },
        api_key: { type: "string", writeOnly: true }
      }
    };
    const fields = mcpArgumentFields(
      { notify: true, visibility: "team", api_key: "k-123-invented" },
      schema
    );
    expect(read(fields, "de")).toEqual([
      { depth: 0, label: "Notify the team", value: "Ja" },
      { depth: 0, label: "Visibility", value: "Everyone in the team" },
      { depth: 0, label: "Api key", value: "Verborgen" }
    ]);
  });

  it("groups nested objects and lists of records, numbered per item", () => {
    const schema = {
      type: "object",
      properties: {
        event: {
          type: "object",
          title: "Event",
          properties: { name: { type: "string", title: "Name" } }
        },
        guests: {
          type: "array",
          title: "Guest",
          items: { type: "object", properties: { email: { type: "string", title: "E-mail" } } }
        },
        tags: { type: "array", items: { type: "string" } }
      }
    };
    const fields = mcpArgumentFields(
      {
        event: { name: "Seed swap" },
        guests: [{ email: "ana@example.com" }, { email: "ben@example.com" }],
        tags: ["garden", "spring"]
      },
      schema
    );
    expect(read(fields)).toEqual([
      { depth: 0, label: "Event", value: "" },
      { depth: 1, label: "Name", value: "Seed swap" },
      { depth: 0, label: "Guest 1", value: "" },
      { depth: 1, label: "E-mail", value: "ana@example.com" },
      { depth: 0, label: "Guest 2", value: "" },
      { depth: 1, label: "E-mail", value: "ben@example.com" },
      { depth: 0, label: "Tags", value: "garden, spring" }
    ]);
  });

  it("shows what the model sent without a schema under its own key", () => {
    expect(read(mcpArgumentFields({ folderPath: "/notes", recursive: false }, undefined))).toEqual([
      { depth: 0, label: "Folder path", value: "/notes" },
      { depth: 0, label: "Recursive", value: "No" }
    ]);
  });

  it("skips blank text and empty containers so no value-less field reads as a heading", () => {
    const fields = mcpArgumentFields(
      { subject: "  ", labels: [], filter: { sender: "" }, keyword: "seeds" },
      undefined
    );
    expect(read(fields)).toEqual([{ depth: 0, label: "Keyword", value: "seeds" }]);
  });

  it("drops invisible and bidi characters so a value cannot read as something else", () => {
    const [field] = read(mcpArgumentFields({ path: "notes‮txt.exe​" }, undefined));
    expect(field?.value).toBe("notestxt.exe");
  });

  it("counts the fields past its cap in one last row", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`field_${i}`, i]));
    const fields = read(mcpArgumentFields(many, undefined));
    expect(fields).toHaveLength(25);
    expect(fields.at(-1)).toEqual({ depth: 0, label: "6 more fields", value: "" });
  });
});
