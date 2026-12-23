import { describe, expect, it } from "vitest";
import {
  looksLikeRegexSearchQuery,
  normalizeIntentPreservingToolArguments,
  normalizeSemanticToolArguments
} from "./semantic-normalizer.js";

describe("looksLikeRegexSearchQuery", () => {
  it("detects alternation and common escape patterns", () => {
    expect(looksLikeRegexSearchQuery("🎯|🤝|📊")).toBe(true);
    expect(looksLikeRegexSearchQuery(".benefit-icon|\\.stage-icon")).toBe(true);
    expect(looksLikeRegexSearchQuery("\\.emoji\\s*\\{")).toBe(true);
    expect(looksLikeRegexSearchQuery("foo.*bar")).toBe(true);
  });

  it("leaves plain literals alone", () => {
    expect(looksLikeRegexSearchQuery("benefit-icon")).toBe(false);
    expect(looksLikeRegexSearchQuery("if (a || b)")).toBe(false);
    expect(looksLikeRegexSearchQuery("type X = string | null")).toBe(false);
    expect(looksLikeRegexSearchQuery("text.split('\\n')")).toBe(false);
    expect(looksLikeRegexSearchQuery("🎯")).toBe(false);
    expect(looksLikeRegexSearchQuery("ph ph-target")).toBe(false);
  });
});

describe("normalizeIntentPreservingToolArguments", () => {
  it("infers regex for OR queries without applying lossy rules", () => {
    const result = normalizeIntentPreservingToolArguments("workspace_search", {
      query: "loadDirectories|loadOrg|loadGroups",
      path: "index.html"
    });
    expect(result.value.regex).toBe(true);
    expect(result.normalizations).toEqual(["inferred_regex"]);
  });

  it("does not deduplicate project_map paths (lossy-only)", () => {
    const result = normalizeIntentPreservingToolArguments("project_map", {
      action: "forbid",
      paths: ["a.ts", "a.ts"]
    });
    expect(result.value.paths).toEqual(["a.ts", "a.ts"]);
    expect(result.normalizations).toEqual([]);
  });

  it("coerces numeric todo ids to strings before schema validation", () => {
    const result = normalizeIntentPreservingToolArguments("update_todo_list", {
      todos: [
        { content: "Build", status: "in_progress", id: 1 },
        { content: "Verify", status: "pending", id: 2 }
      ]
    });
    expect(result.value.todos).toEqual([
      { content: "Build", status: "in_progress", id: "1" },
      { content: "Verify", status: "pending", id: "2" }
    ]);
    expect(result.normalizations).toEqual(["todo_id_to_string"]);
  });

  it("coerces string merge flags before schema validation", () => {
    const result = normalizeIntentPreservingToolArguments("update_todo_list", {
      todos: [{ content: "Build", status: "completed" }],
      merge: "true"
    });
    expect(result.value.merge).toBe(true);
    expect(result.normalizations).toContain("todo_merge_to_boolean");
  });
});

describe("normalizeSemanticToolArguments workspace_search", () => {
  it("infers regex:true for OR queries and reports the normalization", () => {
    const result = normalizeSemanticToolArguments("workspace_search", {
      query: "🎯|🤝|📊",
      path: "index.html"
    });
    expect(result.value.regex).toBe(true);
    expect(result.normalizations).toContain("inferred_regex");
  });

  it("does not override an explicit regex:false when the query is a plain literal", () => {
    const result = normalizeSemanticToolArguments("workspace_search", {
      query: "benefit-icon",
      regex: false
    });
    expect(result.value.regex).toBe(false);
    expect(result.normalizations).not.toContain("inferred_regex");
  });

  it("leaves already-regex searches unmarked", () => {
    const result = normalizeSemanticToolArguments("workspace_search", {
      query: "foo|bar",
      regex: true
    });
    expect(result.value.regex).toBe(true);
    expect(result.normalizations).toEqual([]);
  });
});

describe("normalizeSemanticToolArguments file content", () => {
  it("coerces object content to a JSON string for workspace_create", () => {
    const result = normalizeSemanticToolArguments("workspace_create", {
      path: "tsconfig.json",
      content: { compilerOptions: { strict: true }, include: ["js/**/*.js"] }
    });
    expect(typeof result.value.content).toBe("string");
    expect(result.value.content as string).toContain('"strict": true');
    expect(result.normalizations).toContain("content_object_to_json_string");
  });

  it("coerces scalar content to string for workspace_create", () => {
    const result = normalizeSemanticToolArguments("workspace_create", {
      path: "version.txt",
      content: 42
    });
    expect(result.value.content).toBe("42");
    expect(result.normalizations).toContain("content_scalar_to_string");
  });

  it("leaves string content unchanged", () => {
    const result = normalizeSemanticToolArguments("workspace_append", {
      path: "a.js",
      content: "const x = 1;\n"
    });
    expect(result.value.content).toBe("const x = 1;\n");
    expect(result.normalizations).toEqual([]);
  });
});

describe("normalizeSemanticToolArguments workspace_replace", () => {
  it("coerces object old_string/new_string to JSON strings", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "package.json",
      old_string: { name: "old" },
      new_string: { name: "new", version: "1.0.0" }
    });
    expect(typeof result.value.old_string).toBe("string");
    expect(typeof result.value.new_string).toBe("string");
    expect(result.value.new_string as string).toContain('"version": "1.0.0"');
    expect(result.normalizations.some((n) => n.includes("old_string"))).toBe(true);
    expect(result.normalizations.some((n) => n.includes("new_string"))).toBe(true);
  });

  it("coerces edits[] text fields", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "a.ts",
      edits: [{ old_string: { a: 1 }, new_string: { a: 2 } }]
    });
    const edits = result.value.edits as Array<{ old_string: string; new_string: string }>;
    expect(typeof edits[0]!.old_string).toBe("string");
    expect(typeof edits[0]!.new_string).toBe("string");
  });

  it("wraps a single edits object into an array", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "a.ts",
      edits: { old_string: "a", new_string: "b" }
    });
    expect(Array.isArray(result.value.edits)).toBe(true);
    expect(result.normalizations).toContain("edits_object_to_array");
  });
});

describe("normalizeSemanticToolArguments workspace_replace_symbol", () => {
  it("lifts flat path/symbol/text into replacements[]", () => {
    const result = normalizeSemanticToolArguments("workspace_replace_symbol", {
      path: "a.ts",
      symbol: "foo",
      text: "function foo() {}"
    });
    expect(result.value.replacements).toEqual([
      { path: "a.ts", symbol: "foo", text: "function foo() {}" }
    ]);
    expect(result.normalizations).toContain("replace_symbol_flat_to_replacements");
  });
});

describe("normalizeSemanticToolArguments workplan", () => {
  it("aliases steps[] to slices[] on replan", () => {
    const result = normalizeSemanticToolArguments("workplan", {
      action: "replan",
      steps: [{ id: "slice-1", title: "Core" }]
    });
    expect(result.value.slices).toEqual([{ id: "slice-1", title: "Core" }]);
    expect(result.normalizations).toContain("workplan_steps_to_slices");
  });
});

describe("normalizeSemanticToolArguments document tables", () => {
  const tableOf = (table: Record<string, unknown>) =>
    normalizeSemanticToolArguments("create_document", { blocks: [{ table }] });
  const firstTable = (result: ReturnType<typeof tableOf>) =>
    (result.value.blocks as Array<{ table: Record<string, unknown> }>)[0]!.table;

  it("carries every value of key-addressed rows when key and label differ", () => {
    const result = tableOf({
      columns: [
        { key: "id", label: "Identifier" },
        { key: "n", label: "Name" }
      ],
      rows: [
        { id: 1, n: "a" },
        { id: 2, n: "b" }
      ]
    });
    expect(firstTable(result)).toEqual({
      columns: ["Identifier", "Name"],
      rows: [
        [1, "a"],
        [2, "b"]
      ]
    });
    expect(result.normalizations).toEqual(
      expect.arrayContaining(["column_object_to_label", "row_object_to_cells"])
    );
  });

  it("still resolves label-keyed rows and string columns", () => {
    const result = tableOf({
      columns: [{ key: "id", label: "Identifier" }, "Name"],
      rows: [{ Identifier: 7, Name: "x" }, ["y", "z"]]
    });
    expect(firstTable(result).rows).toEqual([
      [7, "x"],
      ["y", "z"]
    ]);
  });

  it("matches row keys case-insensitively by key or label", () => {
    const result = tableOf({
      columns: [
        { key: "Id", label: "Identifier" },
        { key: "n", label: "Full Name" }
      ],
      rows: [{ ID: 1, "full name": "a" }]
    });
    expect(firstTable(result).rows).toEqual([[1, "a"]]);
  });

  it("keeps the original shape when a row value has no column", () => {
    const table = {
      columns: [{ key: "id", label: "Identifier" }],
      rows: [{ id: 1, extra: "kept" }]
    };
    const result = tableOf(structuredClone(table));
    expect(firstTable(result)).toEqual(table);
    expect(result.normalizations).toContain("table_row_values_unmapped");
    expect(result.normalizations).not.toContain("row_object_to_cells");
  });

  it("keeps the original shape when a column names nothing", () => {
    const table = { columns: [{ width: 3 }, "B"], rows: [{ B: "v" }] };
    const result = tableOf(structuredClone(table));
    expect(firstTable(result)).toEqual(table);
  });

  it("ignores empty values under unknown row keys", () => {
    const result = tableOf({
      columns: [{ key: "id", label: "Identifier" }],
      rows: [{ id: 1, note: "" }]
    });
    expect(firstTable(result).rows).toEqual([[1]]);
  });

  it("reads only a row's own keys, never inherited object members", () => {
    const result = tableOf({
      columns: [{ key: "constructor", label: "Builder" }, "Name"],
      rows: [{ Name: "a" }]
    });
    expect(firstTable(result).rows).toEqual([["", "a"]]);
  });
});

describe("edits[] key aliases", () => {
  it("renames handler aliases to the schema's canonical keys", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "a.ts",
      edits: [
        { old_text: "a", new_text: "b" },
        { search: "c", replace: "d" },
        { old: "e", new: "f" },
        { old_string: "g", new_string: "h", search: "kept" }
      ]
    });
    expect(result.value.edits).toEqual([
      { old_string: "a", new_string: "b" },
      { old_string: "c", new_string: "d" },
      { old_string: "e", new_string: "f" },
      { old_string: "g", new_string: "h", search: "kept" }
    ]);
    expect(result.normalizations).toContain("replace_edits_key_alias");
  });
});

describe("top-level replace key aliases", () => {
  it("renames the call's own aliases to old_string / new_string", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "a.ts",
      oldText: "a",
      replace: "b"
    });
    expect(result.value).toEqual({ path: "a.ts", old_string: "a", new_string: "b" });
    expect(result.normalizations).toContain("replace_key_alias");
  });

  it("lets an alias with a value replace a canonical key that holds null", () => {
    const result = normalizeSemanticToolArguments("workspace_replace", {
      path: "a.ts",
      old_string: null,
      old_text: "a",
      new_string: ""
    });
    expect(result.value).toMatchObject({ old_string: "a", new_string: "" });
  });
});

describe("anchored edit key aliases", () => {
  it("renames new-content aliases to text on every edit", () => {
    const result = normalizeSemanticToolArguments("workspace_edit_anchored", {
      files: [
        {
          path: "a.py",
          edits: [
            { anchor: "b = 2", new_string: "b = 20" },
            { anchor: "c = 3", text: "c = 30", new_string: "kept" }
          ]
        }
      ]
    });
    expect(result.value).toEqual({
      files: [
        {
          path: "a.py",
          edits: [
            { anchor: "b = 2", text: "b = 20" },
            { anchor: "c = 3", text: "c = 30", new_string: "kept" }
          ]
        }
      ]
    });
    expect(result.normalizations).toEqual(["anchored_edits_key_alias"]);
  });
});
