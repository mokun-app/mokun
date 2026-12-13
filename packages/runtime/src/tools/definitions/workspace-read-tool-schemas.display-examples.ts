import type { ToolDisplayExamples } from "../tool-display-examples.js";

const NOT_FOUND = JSON.stringify({
  ok: false,
  kind: "error",
  path: "plans",
  result: { message: "Directory not found: plans" }
});

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  workspace_pwd: { success: "/work/garden-notes", shows: [] },
  workspace_ls: {
    success: JSON.stringify({
      ok: true,
      kind: "listing",
      path: "beds",
      result: {
        entries: [
          { name: "tomatoes.md", path: "beds/tomatoes.md", kind: "markdown" },
          { name: "herbs.md", path: "beds/herbs.md", kind: "markdown" }
        ],
        totalEntries: 2,
        truncated: false
      }
    }),
    shows: ["facts", "list"],
    outcome: "2 entries",
    failure: NOT_FOUND
  },
  workspace_read: {
    success: "1: Tomato bed\n2: Water twice a week\n(End of file - total 2 lines)",
    args: { path: "beds/tomatoes.md" },
    shows: ["output"],
    failure: "Error: File not found: beds/peppers.md"
  },
  workspace_reduce: {
    success: "=== beds/tomatoes.md ===\n1: Tomato bed\n2: ...\n9: Harvest in August",
    args: { path: "beds/tomatoes.md" },
    shows: ["output"],
    failure: "Failed: workspace_reduce requires path"
  },
  workspace_read_skeleton: {
    success:
      "=== src/garden.ts (skeleton) ===\n1: export class Garden {\n4:   water(bed: Bed)\n9: }",
    args: { paths: ["src/garden.ts"] },
    shows: ["output"],
    failure: "=== src/missing.ts ===\nError: File not found: src/missing.ts"
  },
  workspace_read_symbol: {
    success:
      "=== src/garden.ts :: water ===\n4:   water(bed: Bed) {\n5:     bed.moisture += 1;\n6:   }",
    args: { path: "src/garden.ts", symbol: "water" },
    shows: ["output"],
    failure: 'Failed: symbol "water" not found in src/garden.ts'
  },
  workspace_glob: {
    success: "beds/herbs.md\nbeds/tomatoes.md\nplans/spring.md",
    args: { pattern: "**/*.md" },
    shows: ["output"],
    outcome: "3 entries",
    failure: "Error: path is outside the workspace"
  },
  workspace_find_references: {
    success: JSON.stringify({
      success: true,
      symbol: "water",
      source: "lsp",
      seed_path: "src/garden.ts",
      definitions: [{ path: "src/garden.ts", line: 4, column: 3 }],
      references: [
        { path: "src/tasks.ts", line: 12, column: 9 },
        { path: "src/tasks.ts", line: 31, column: 9 }
      ],
      definition_count: 1,
      reference_count: 2
    }),
    shows: ["facts", "list"],
    outcome: "2 matches",
    failure: JSON.stringify({
      success: false,
      symbol: "water",
      error: "No language server resolved this symbol.",
      fallback: "Use workspace_search for a textual search."
    })
  },
  workspace_search_structural: {
    success: JSON.stringify({
      success: true,
      pattern: "console.log($A)",
      match_count: 2,
      matches:
        "src/tasks.ts:12:3: console.log(bed)\n    $A=bed\nsrc/tasks.ts:31:3: console.log(plan)\n    $A=plan"
    }),
    shows: ["facts", "output"],
    outcome: "2 matches",
    failure: JSON.stringify({
      success: false,
      pattern: "console.log(",
      error: "The pattern does not parse as code.",
      fallback: "Use workspace_search for a text search instead."
    })
  },
  scip_index_workspace: {
    success: JSON.stringify({
      success: true,
      indexed_files: 48,
      duration_ms: 5400,
      note: "Reference lookups now answer from this index."
    }),
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      error: "SCIP indexing supports TypeScript/JavaScript projects only.",
      fallback: "Reference lookups use the language server for this project."
    })
  },
  workspace_replace_symbol: {
    success: JSON.stringify({
      success: true,
      results: [{ path: "src/garden.ts", success: true, message: "Replaced water" }]
    }),
    shows: ["checks"],
    failure: JSON.stringify({
      success: false,
      results: [{ path: "src/garden.ts", success: false, message: "Symbol water not found" }]
    })
  },
  workspace_rename_symbol: {
    success: JSON.stringify({
      success: true,
      occurrenceCount: 3,
      renameMethod: "tree-sitter",
      message: "Renamed 'water' to 'irrigate' (3 occurrences) via tree-sitter.",
      results: [
        { path: "src/garden.ts", success: true, message: "2 occurrences" },
        { path: "src/tasks.ts", success: true, message: "1 occurrence" }
      ]
    }),
    shows: ["facts", "list"],
    outcome: "3 matches",
    failure: JSON.stringify({
      success: false,
      occurrenceCount: 0,
      message: "No occurrence of 'water' in the given paths.",
      results: []
    })
  },
  workspace_search: {
    success: "src/tasks.ts:12:  garden.water(bed);\nsrc/tasks.ts:31:  garden.water(plan.bed);",
    args: { query: "water" },
    shows: ["output"],
    outcome: "2 matches",
    failure: "(search error: path does not exist: plans)"
  }
};
