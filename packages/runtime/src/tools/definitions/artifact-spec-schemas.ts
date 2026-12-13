// Shared table-design schema for create_document (top-level theme, per-table
// theme, per-sheet theme). Fully enumerated — the strict-tools tightener may
// close it (additionalProperties: false) for grammar enforcement on loopback
// providers, so a small model literally cannot emit an invalid theme key.
export const DOCUMENT_TABLE_THEME_SCHEMA = {
  type: "object" as const,
  description:
    'Table design. Hex colors WITHOUT "#" (e.g. "1A3C6E"). When replicating a design from an image, read the hex colors out of the image.',
  properties: {
    headerFill: { type: "string", description: 'Header row background, hex like "1F3864".' },
    headerColor: { type: "string", description: 'Header row text color, hex like "FFFFFF".' },
    zebraFill: { type: "string", description: "Even-row zebra background, hex." },
    borderColor: { type: "string", description: "Cell border color, hex." },
    font: { type: "string", description: 'Font family, e.g. "Helvetica".' },
    fontSize: {
      type: "number",
      minimum: 6,
      maximum: 72,
      description: "Base font size in points, e.g. 11."
    }
  }
};

/**
 * The Word block shapes, written once for the create_document description and
 * its compact wire card. The block item schema declares only `type` (grammar
 * key order — see `DOCUMENT_BLOCK_ITEM_SCHEMA`), so this text is the shape.
 */
export const DOCUMENT_BLOCK_SHAPES =
  'blocks: one object per block, type first, then its fields: {type:"heading", text, level:1-3} · ' +
  '{type:"paragraph", text, footnote?} or {type:"paragraph", runs:[{text, bold?, italic?, link?, footnote?}]} ' +
  '(footnote = the note text after that run; Word numbers it) · {type:"toc", toc:{depth:3, title:"Contents"}} ' +
  '· {type:"pageBreak"} · {type:"table", table:{columns:["A"], rows:[["a"]]}} · ' +
  '{type:"bullets"|"numbered", items:["…"]} · {type:"quote", quote:{text, author?, source?}} · {type:"image", image:{src, caption?}} · ' +
  '{type:"chart", chart:{type:"bar"|"line"|"pie", categories, series:[{name, values}]}} · {type:"code", code:{language?, text}} · ' +
  '{type:"citation", citation:{id, author, year, title, url?}} + {type:"bibliography"} · {type:"figureList"|"index"}. ' +
  "Any block may add id, alignment, pageBreak.";

export const OFFICE_MUTATE_MODE_SCHEMA = {
  type: "string" as const,
  enum: ["create", "append", "patch"],
  description:
    'create = new file (default). append = add items at the end (needs prior create sidecar). patch = replace/delete/insert by 0-based index via patch[{index, delete?, insert?: "before"|"after", block|sheet|slide?}].'
};

/**
 * Spreadsheet mutate modes. Cell edits of existing workbooks belong to
 * edit_document (the handler still accepts the "edit_cells" alias and
 * routes it there).
 */
export const SPREADSHEET_MODE_SCHEMA = {
  type: "string" as const,
  enum: ["create", "append", "patch"],
  description:
    "create = new file (default). append = add sheets at the end. patch = replace/delete/insert sheets by 0-based index."
};

export const OFFICE_INDEX_PATCH_PROPERTIES = {
  index: {
    type: "number" as const,
    description:
      "0-based sidecar index. Use the inventory from the previous create_document result."
  },
  delete: { type: "boolean" as const },
  insert: {
    type: "string" as const,
    enum: ["before", "after"],
    description: "Insert instead of replacing the item at index."
  }
};

export const DOCUMENT_BLOCK_TYPE_ENUM = [
  "heading",
  "paragraph",
  "pageBreak",
  "toc",
  "bibliography",
  "figureList",
  "index",
  "table",
  "chart",
  "code",
  "citation",
  "xref",
  "image",
  "quote",
  "bullets",
  "numbered",
  "footnote"
] as const;

export const OFFICE_PROPERTIES_SCHEMA = {
  type: "object" as const,
  properties: {
    author: { type: "string" },
    title: { type: "string" },
    subject: { type: "string" },
    keywords: { type: "string" },
    company: { type: "string" }
  }
};

/**
 * One chart schema for create_document blocks, create_presentation slides and
 * dashboards. The host draws the chart;
 * `from` charts a table read from a document ref.
 */
export const CHART_SPEC_SCHEMA = {
  type: "object" as const,
  description:
    'Chart drawn by the host: {type, title?, categories:["…"], series:[{name, values:[numbers]}], unit?, source?} — or from:"Licenses.xlsx#Costs!A3:C5" to chart a table (first text column = categories, numeric columns = series; pick with columns).',
  properties: {
    type: { type: "string" as const, enum: ["bar", "line", "pie", "stacked", "scatter"] },
    title: { type: "string" as const },
    categories: { type: "array" as const, items: { type: "string" as const } },
    series: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          name: { type: "string" as const },
          values: { type: "array" as const, items: { type: "number" as const } },
          x: { type: "array" as const, items: { type: "number" as const } }
        }
      }
    },
    from: { type: "string" as const, description: "Document ref of a table to chart." },
    columns: { type: "array" as const, items: { type: "string" as const } },
    horizontal: { type: "boolean" as const },
    unit: { type: "string" as const },
    source: { type: "string" as const }
  }
};
