import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
/** Jupyter notebook cell editing (code mode; handler `handlers/notebook-tool-handlers.ts`). */
export const NOTEBOOK_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "notebook_edit",
      description:
        "Edit cells of a Jupyter notebook (.ipynb) instead of patching its JSON. Read it first: workspace_read shows each cell with [index] and id. How: {path, mode, cell, source, cell_type}; mode replace (default) | insert (after cell, or before with where=before; no cell = append) | delete | set_type. Batch with edits[] of the same fields, applied in order (indices shift; prefer ids). An edited code cell's outputs are cleared.",
      parameters: {
        type: "object" as const,
        properties: {
          path: { type: "string", description: "Relative path of the .ipynb file." },
          mode: {
            type: "string",
            enum: ["replace", "insert", "delete", "set_type"],
            description: "Edit kind; default replace."
          },
          cell: {
            type: "string",
            description: 'Target cell id, or its 0-based index (e.g. "3").'
          },
          source: { type: "string", description: "Full new cell source." },
          cell_type: {
            type: "string",
            enum: ["code", "markdown", "raw"],
            description: "Cell type for insert / set_type (insert default: code)."
          },
          where: {
            type: "string",
            enum: ["before", "after"],
            description: "Insert position relative to cell; default after."
          },
          edits: {
            type: "array",
            description: "Several edits in order, each with mode/cell/source/cell_type/where.",
            items: { type: "object" }
          }
        },
        required: ["path"]
      }
    }
  }
];

export const NOTEBOOK_TOOL_SCHEMAS_ICONS = toolIcons({
  write: ["notebook_edit"]
});
