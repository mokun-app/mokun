import { describe, expect, it } from "vitest";

import { normalizeTodoListInput, TodoListInputError } from "./todo-list-input.js";
import {
  canonicalizePathBearingArgs,
  parseNormalizedToolArguments,
  parseToolArgumentsStrict
} from "./tool-arg-normalize.js";
import {
  coerceStringArray,
  normalizeXmlParameterRecord,
  preferStreamedToolArgumentsJson,
  unwrapTextWrapper
} from "../agent/dialect/tool-arg-json.js";

describe("tool-arg-normalize", () => {
  it("keeps streamed argument bytes when already valid JSON (KV prefix reuse)", () => {
    // Pretty-printed / key-ordered-as-streamed — must NOT be re-stringified.
    const streamed = '{\n  "path": "a.html",\n  "content": "<html></html>"\n}';
    expect(preferStreamedToolArgumentsJson(streamed)).toBe(streamed);
    // Invalid → repair/normalize path still works.
    const repaired = preferStreamedToolArgumentsJson("{path:'x',content:'y'}");
    expect(repaired).toBeTruthy();
    expect(() => JSON.parse(repaired!)).not.toThrow();
  });

  it("coerces XML parameter records with JSON array values", () => {
    const record = normalizeXmlParameterRecord({
      action: "plan",
      paths: '["package.json", "index.html"]'
    });
    expect(record.action).toBe("plan");
    expect(record.paths).toEqual(["package.json", "index.html"]);
  });

  it("merges repeated XML parameters and coerces each entry", () => {
    const record = normalizeXmlParameterRecord({
      paths: ['["a.ts"]', '["b.ts"]']
    });
    expect(record.paths).toEqual(["a.ts", "b.ts"]);
  });

  it("rejects markdown checklist strings with a typed arg error", () => {
    expect(() => normalizeTodoListInput("- [-] First\n- [ ] Second")).toThrow(TodoListInputError);
    expect(() => normalizeTodoListInput("- [-] First\n- [ ] Second")).toThrow(
      /markdown checklist strings are no longer accepted/
    );
  });

  it("normalizeTodoListInput accepts array of objects as primary path", () => {
    const todos = normalizeTodoListInput([
      { content: "Build UI", status: "in_progress", kind: "work" },
      { content: "Verify project", status: "pending", kind: "verify_project" }
    ]);
    expect(todos).toHaveLength(2);
    expect(todos[0]).toMatchObject({
      content: "Build UI",
      status: "in_progress",
      kind: "work"
    });
    expect(todos[1]).toMatchObject({
      content: "Verify project",
      status: "pending",
      kind: "verify_project"
    });
    expect(todos[0]!.id).toBeTruthy();
  });

  it("normalizeTodoListInput coerces numeric ids to strings", () => {
    const todos = normalizeTodoListInput([
      { content: "Build", status: "in_progress", id: 1 },
      { content: "Verify", status: "pending", id: 2 }
    ]);
    expect(todos.map((t) => t.id)).toEqual(["1", "2"]);
  });

  it("normalizeTodoListInput accepts stringified JSON arrays", () => {
    const todos = normalizeTodoListInput(
      '[{"content":"A","status":"pending"},{"content":"B","status":"completed"}]'
    );
    expect(todos.map((t) => t.content)).toEqual(["A", "B"]);
    expect(todos[1]!.status).toBe("completed");
  });

  it("normalizeTodoListInput preserves previous ids across array replace", () => {
    const previous = normalizeTodoListInput([
      { id: "keep", content: "Ship UI", status: "pending" }
    ]);
    const next = normalizeTodoListInput([{ content: "Ship UI", status: "completed" }], previous);
    expect(next[0]!.id).toBe("keep");
    expect(next[0]!.status).toBe("completed");
  });

  it("keeps verify kind across status-only replace so evidence gate still applies", () => {
    const previous = normalizeTodoListInput([
      {
        id: "v1",
        content: "Confirm UI",
        status: "in_progress",
        kind: "verify_runtime"
      }
    ]);
    const next = normalizeTodoListInput([{ content: "Confirm UI", status: "completed" }], previous);
    expect(next[0]!.kind).toBe("verify_runtime");
  });

  it("merges a subset patch and keeps unmentioned todos", () => {
    const previous = normalizeTodoListInput([
      { id: "a", content: "One", status: "in_progress" },
      { id: "b", content: "Two", status: "pending" },
      { id: "c", content: "Three", status: "pending" }
    ]);
    const next = normalizeTodoListInput([{ id: "a", status: "completed" }], previous, {
      merge: true
    });
    expect(next).toHaveLength(3);
    expect(next[0]).toMatchObject({ id: "a", content: "One", status: "completed" });
    expect(next[1]!.id).toBe("b");
    expect(next[2]!.id).toBe("c");
  });

  it("omitted merge still patches when every item matches existing content", () => {
    const previous = normalizeTodoListInput([
      { id: "keep", content: "Ship UI", status: "in_progress" },
      { id: "later", content: "Write tests", status: "pending" }
    ]);
    const next = normalizeTodoListInput([{ content: "Ship UI", status: "completed" }], previous);
    expect(next).toHaveLength(2);
    expect(next[0]).toMatchObject({ id: "keep", status: "completed" });
    expect(next[1]!.id).toBe("later");
  });

  it("strips Word§ anchors from edit/search target arguments", () => {
    const args = parseNormalizedToolArguments(
      JSON.stringify({
        path: "css/style.css",
        symbol: "PhraseDesign§}",
        anchor: "Word§color: red;",
        edits: [{ path: "a.css", anchor: "Input§foo" }]
      }),
      { toolName: "workspace_replace_symbol" }
    );
    expect(args.symbol).toBe("}");
    expect(args.anchor).toBe("color: red;");
    expect((args.edits as Array<{ anchor: string }>)[0]!.anchor).toBe("foo");
  });

  it("leaves old_string / new_string verbatim (cascadeReplace owns chrome pairing)", () => {
    const args = parseNormalizedToolArguments(
      JSON.stringify({
        path: "notes.md",
        old_string: "TODO",
        new_string: "- one\n- two",
        edits: [{ path: "a.css", old_string: "Input§foo", new_string: "bar" }]
      }),
      { toolName: "workspace_replace" }
    );
    expect(args.new_string).toBe("- one\n- two");
    expect((args.edits as Array<{ old_string: string }>)[0]!.old_string).toBe("Input§foo");
  });

  it("never rewrites replacement text, at any depth, for any tool (model-authored content)", () => {
    const doc = parseNormalizedToolArguments(
      JSON.stringify({
        path: "notes.docx",
        operations: [
          { op: "replace_text", find: "TODO", replacement: "- item one\n- item two" },
          { op: "add_comment", anchor: "- item one", text: "check" }
        ]
      }),
      { toolName: "edit_document" }
    );
    const ops = doc.operations as Array<Record<string, string>>;
    expect(ops[0]!.replacement).toBe("- item one\n- item two");
    expect(ops[1]!.anchor).toBe("- item one");

    const symbol = parseNormalizedToolArguments(
      JSON.stringify({ replacements: [{ path: "a.ts", symbol: "S", replacement: "+ x\n- y" }] }),
      { toolName: "workspace_replace_symbol" }
    );
    expect((symbol.replacements as Array<{ replacement: string }>)[0]!.replacement).toBe(
      "+ x\n- y"
    );
  });

  it("still strips pasted read chrome from workspace edit anchors (needles)", () => {
    const args = parseNormalizedToolArguments(
      JSON.stringify({ files: [], edits: [{ anchor: "Input§foo", text: "- kept" }] }),
      { toolName: "workspace_edit_anchored" }
    );
    const edit = (args.edits as Array<{ anchor: string; text: string }>)[0]!;
    expect(edit.anchor).toBe("foo");
    expect(edit.text).toBe("- kept");
  });

  it("does not strip Word§ from non-edit tool input (airlock fidelity)", () => {
    const search = parseNormalizedToolArguments(JSON.stringify({ query: "Word§color: red;" }), {
      toolName: "web_search"
    });
    expect(search.query).toBe("Word§color: red;");
    const create = parseNormalizedToolArguments(
      JSON.stringify({ path: "index.html", content: "Word§body { color: red; }" }),
      { toolName: "workspace_create" }
    );
    expect(create.content).toBe("Word§body { color: red; }");
  });

  it("keeps a one-line workspace search query verbatim", () => {
    for (const query of ["--verbose", "-->", "404: Not Found", "+1"]) {
      for (const toolName of ["workspace_search", "workspace_navigate"]) {
        const args = parseNormalizedToolArguments(JSON.stringify({ query }), { toolName });
        expect(args.query).toBe(query);
      }
    }
    const pasted = parseNormalizedToolArguments(
      JSON.stringify({ query: "12: const a = 1;\n13: const b = 2;" }),
      { toolName: "workspace_search" }
    );
    expect(pasted.query).toBe("const a = 1;\nconst b = 2;");
  });

  it("infers a missing replace path only from the call's own edits", () => {
    const args = parseNormalizedToolArguments(
      JSON.stringify({ old_string: "a", new_string: "b", edits: [{ path: "index.html" }] }),
      { toolName: "workspace_replace" }
    );
    expect(args.path).toBe("index.html");
    const none = parseNormalizedToolArguments(
      JSON.stringify({ old_string: "a", new_string: "b" }),
      {
        toolName: "workspace_replace"
      }
    );
    expect(none.path).toBeUndefined();
  });

  it("collapses handler path aliases and anchored refs to the judged keys", () => {
    const read = (args: object) =>
      parseNormalizedToolArguments(JSON.stringify(args), { toolName: "workspace_read" });
    expect(read({ filename: ".env" }).path).toBe(".env");
    expect(read({ ref: ".env" }).path).toBe(".env");
    expect(read({ ref: "secrets/k.pdf#p=1" }).path).toBe("secrets/k.pdf");
    expect(read({ path: "secrets/k.pdf#p=1" })).toMatchObject({
      path: "secrets/k.pdf",
      ref: "secrets/k.pdf#p=1"
    });
    expect(read({ ref: "p=4", path: "a.pdf" }).path).toBe("a.pdf");
    const dl = parseNormalizedToolArguments(
      JSON.stringify({ url: "https://x.test/a", dest: "secrets/x" }),
      { toolName: "download_file" }
    );
    expect(dl).toEqual({ url: "https://x.test/a", path: "secrets/x" });
    const analysis = parseNormalizedToolArguments(
      JSON.stringify({ output_path: "o.csv", file_paths: ["a.csv"] }),
      { toolName: "run_analysis" }
    );
    expect(analysis).toEqual({ output_file: "o.csv", files: ["a.csv"] });
  });

  it("does not rewrite streamed JSON in preferStreamedToolArgumentsJson", () => {
    const streamed = '{"old_string":"Word§x","new_string":"y"}';
    expect(preferStreamedToolArgumentsJson(streamed)).toBe(streamed);
  });

  it("coerceStringArray accepts native and stringified arrays", () => {
    expect(coerceStringArray(["a", "b"])).toEqual(["a", "b"]);
    expect(coerceStringArray('["a","b"]')).toEqual(["a", "b"]);
    expect(coerceStringArray("single.ts")).toEqual(["single.ts"]);
  });
});

describe("parseToolArgumentsStrict", () => {
  it("fails closed on unparseable arguments instead of returning {}", () => {
    expect(parseToolArgumentsStrict("{{{not json", { toolName: "workspace_delete" }).ok).toBe(
      false
    );
    expect(parseToolArgumentsStrict('"just a string"').ok).toBe(false);
    expect(parseToolArgumentsStrict("[1,2]").ok).toBe(false);
    // Lenient read-only wrapper keeps its historical {} for display consumers.
    expect(parseNormalizedToolArguments("{{{not json")).toEqual({});
  });

  it("treats empty input and a literal null as no arguments", () => {
    expect(parseToolArgumentsStrict("")).toEqual({ ok: true, args: {} });
    expect(parseToolArgumentsStrict("null")).toEqual({ ok: true, args: {} });
  });

  it("canonicalizes path-bearing args when the tool is known", () => {
    const parsed = parseToolArgumentsStrict(JSON.stringify({ paths: "a.ts" }), {
      toolName: "workspace_delete"
    });
    expect(parsed).toEqual({ ok: true, args: { paths: ["a.ts"] } });
  });
});

describe("canonicalizePathBearingArgs", () => {
  it("is idempotent and does not mutate its input", () => {
    const input = { edits: { path: "a.ts", old_string: "x", new_string: "y" } };
    const once = canonicalizePathBearingArgs("workspace_replace", input);
    expect(once.edits).toEqual([{ path: "a.ts", old_string: "x", new_string: "y" }]);
    expect(canonicalizePathBearingArgs("workspace_replace", once)).toEqual(once);
    expect(Array.isArray(input.edits)).toBe(false);
  });

  it("maps replace_symbol `file` to `path`, flat and nested", () => {
    expect(
      canonicalizePathBearingArgs("workspace_replace_symbol", {
        file: "a.ts",
        symbol: "S",
        text: ""
      }).path
    ).toBe("a.ts");
    expect(
      canonicalizePathBearingArgs("workspace_replace_symbol", {
        replacements: [{ file: "b.ts", symbol: "S", text: "" }]
      }).replacements
    ).toEqual([{ file: "b.ts", path: "b.ts", symbol: "S", text: "" }]);
  });
});

describe("unwrapTextWrapper", () => {
  it("reads the scalar of a text wrapper", () => {
    expect(unwrapTextWrapper("plain")).toBe("plain");
    expect(unwrapTextWrapper({ text: "Ziele" })).toBe("Ziele");
    expect(unwrapTextWrapper({ type: "text", text: "Ziele" })).toBe("Ziele");
    expect(unwrapTextWrapper({ value: 3 })).toBe(3);
    expect(unwrapTextWrapper({ $t: "x" })).toBe("x");
    expect(unwrapTextWrapper({ content: { text: "tief" } })).toBe("tief");
  });

  it("refuses objects that carry more than text", () => {
    expect(unwrapTextWrapper({ text: "Fazit", level: 2 })).toBeUndefined();
    expect(unwrapTextWrapper({ color: "red" })).toBeUndefined();
    expect(unwrapTextWrapper(["a"])).toBeUndefined();
    expect(unwrapTextWrapper(null)).toBeUndefined();
  });
});

describe("normalizeTodoListInput hostile checkbox lines", () => {
  it("reads a checkbox line with a long whitespace run and a line separator", () => {
    const todos = normalizeTodoListInput([`[ ]${"\t".repeat(100_000)}x\ry`, "[x] done"]);
    expect(todos.at(-1)?.content).toBe("done");
  });
});

describe("parseArgumentObject", () => {
  it("reads a call's arguments like the tool-aware parse does without a tool name", async () => {
    const { parseArgumentObject } = await import("../agent/dialect/tool-arg-json.js");
    const { parseNormalizedToolArguments } = await import("./tool-arg-normalize.js");
    const inputs = [
      "",
      "   ",
      "null",
      "[1,2]",
      "not json at all",
      '{"path":"a.ts","limit":3}',
      '"{\\"path\\":\\"a.ts\\"}"',
      "{path: 'a.ts', paths: ['b.ts']}",
      '{"old_string":"a","new_string":"b","edits":[{"path":"src/x.ts"}]}',
      '{"old_string":"a","edits":[{"path":"x.ts"},{"path":"y.ts"}]}'
    ];
    for (const raw of inputs) {
      expect(parseArgumentObject(raw), raw).toEqual(parseNormalizedToolArguments(raw));
    }
    expect(parseArgumentObject(inputs[8]!)).toMatchObject({ path: "src/x.ts" });
  });
});
