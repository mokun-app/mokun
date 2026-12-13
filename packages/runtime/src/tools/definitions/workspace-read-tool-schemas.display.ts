import { toolDisplay, type ToolDisplayCard, type ToolDisplayMap } from "../tool-display-card.js";

const LISTING: ToolDisplayCard = {
  kind: "fields",
  facts: [
    { keys: ["result.totalEntries"], label: "detail.count", format: "count" },
    { keys: ["result.note"], label: "detail.note" }
  ],
  items: {
    keys: ["result.entries"],
    title: ["name", "path"],
    fields: [{ key: "kind", label: "detail.kind" }]
  },
  // A plain match list (`workspace_glob`) has one entry per line.
  outcome: [
    { keys: ["result.totalEntries"], phrase: "outcome.entries" },
    { keys: [], phrase: "outcome.entries", format: "lines" }
  ]
};

export const WORKSPACE_READ_TOOL_SCHEMAS_DISPLAY: ToolDisplayMap = {
  ...toolDisplay({
    owned: ["workspace_search"],
    none: ["workspace_pwd"],
    text: ["workspace_read", "workspace_reduce", "workspace_read_skeleton", "workspace_read_symbol"]
  }),
  // A plain match list is text; a paged / detailed listing is the same envelope as `workspace_ls`.
  workspace_glob: LISTING,
  workspace_ls: LISTING,
  workspace_find_references: {
    kind: "fields",
    facts: [
      { keys: ["reference_count"], label: "detail.count", format: "count" },
      { keys: ["warning", "note"], label: "detail.note" }
    ],
    items: {
      keys: ["references"],
      title: ["path"],
      fields: [{ key: "line", label: "detail.lines" }]
    },
    outcome: [{ keys: ["reference_count"], phrase: "outcome.matches" }]
  },
  workspace_search_structural: {
    kind: "fields",
    facts: [
      { keys: ["match_count"], label: "detail.matches", format: "count" },
      { keys: ["note"], label: "detail.note" }
    ],
    text: ["matches"],
    outcome: [{ keys: ["match_count"], phrase: "outcome.matches" }]
  },
  scip_index_workspace: {
    kind: "fields",
    facts: [
      { keys: ["indexed_files"], label: "detail.files", format: "count" },
      { keys: ["duration_ms"], label: "detail.duration", format: "duration_ms" },
      { keys: ["note"], label: "detail.note" }
    ]
  },
  workspace_replace_symbol: {
    kind: "fields",
    items: {
      keys: ["results"],
      title: ["path"],
      fields: [{ key: "message", label: "detail.note" }],
      failedWhen: { key: "success", equals: [false] }
    }
  },
  workspace_rename_symbol: {
    kind: "fields",
    facts: [{ keys: ["occurrenceCount"], label: "detail.matches", format: "count" }],
    items: { keys: ["results"], title: ["path"] },
    outcome: [{ keys: ["occurrenceCount"], phrase: "outcome.matches" }]
  }
};
