import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { toolCompanionKeys, toolTargetKeys } from "../../tools/tool-arg-targets.js";

import {
  foreclosedTargetNotes,
  foreclosedTargets,
  isArgumentOrderEvidence,
  writesDeclaredKeysOutOfOrder
} from "./grammar-key-order.js";

describe("foreclosedTargetNotes (a target key an order-enforcing grammar left out)", () => {
  // Declared order of the workspace_read wire schema: targets first, window keys after.
  const schema = {
    type: "object",
    properties: {
      path: { type: "string" },
      paths: { type: "array", items: { type: "string" } },
      ref: { type: "string" },
      offset: { type: "number" },
      limit: { type: "number" },
      max_chars: { type: "number" }
    }
  };
  const targets = ["path", "paths", "ref"];

  it("notes a call that names no target but carries a key declared after one", () => {
    // Splash sessions 2026-10-09: `{limit, anchor_line, include_anchors}` without
    // `path`, answered "requires path", re-sent identically.
    expect(foreclosedTargetNotes({ limit: 50, max_chars: 4000 }, schema, targets)).toEqual([
      "foreclosed_key:/path|paths|ref<limit"
    ]);
  });

  it("stays silent when a target arrived, even an empty one", () => {
    expect(foreclosedTargetNotes({ path: "a.ts", limit: 50 }, schema, targets)).toEqual([]);
    expect(foreclosedTargetNotes({ ref: "", limit: 50 }, schema, targets)).toEqual([]);
  });

  it("stays silent when every carried key is declared before the targets", () => {
    const leading = {
      type: "object",
      properties: { kind: { type: "string" }, question: { type: "string" }, options: {} }
    };
    expect(foreclosedTargetNotes({ kind: "choice" }, leading, ["question"])).toEqual([]);
    expect(foreclosedTargetNotes({ kind: "choice", options: [] }, leading, ["question"])).toEqual([
      "foreclosed_key:/question<options"
    ]);
  });

  it("stays silent for a tool without targets or a schema that does not declare them", () => {
    expect(foreclosedTargetNotes({ limit: 1 }, schema, undefined)).toEqual([]);
    expect(foreclosedTargetNotes({ limit: 1 }, schema, ["url"])).toEqual([]);
    expect(foreclosedTargetNotes({ limit: 1 }, undefined, targets)).toEqual([]);
  });

  it("reads back as order evidence with the targets and the closing key", () => {
    const notes = ["decode_stringified_array:/paths/", "foreclosed_key:/path|paths|ref<limit"];
    expect(notes.map(isArgumentOrderEvidence)).toEqual([false, true]);
    expect(isArgumentOrderEvidence("mangled_key:/code")).toBe(true);
    expect(foreclosedTargets(notes)).toEqual([
      { targets: ["path", "paths", "ref"], after: "limit" }
    ]);
  });
});

describe("foreclosedTargetNotes over the real wire schemas", () => {
  const notesFor = (tool: string, args: Record<string, unknown>) =>
    foreclosedTargetNotes(
      args,
      BUILTIN_TOOLS.find((entry) => entry.function.name === tool)?.function.parameters as Record<
        string,
        unknown
      >,
      toolTargetKeys(tool),
      toolCompanionKeys(tool)
    );

  it("notes a browser verify that arrived with later keys but neither url nor html_path", () => {
    expect(
      notesFor("workspace_browser_verify", { device: "desktop", storage_state: "none" })
    ).toEqual(["foreclosed_key:/url|html_path<device"]);
    expect(notesFor("workspace_browser_verify", { mode: "inspect" })).toEqual([]);
    expect(
      notesFor("workspace_browser_verify", { html_path: "index.html", device: "phone" })
    ).toEqual([]);
  });

  it("notes a replace that lost path, edits and patch to a leading new_string", () => {
    expect(notesFor("workspace_replace", { new_string: "x", replace_all: false })).toEqual([
      "foreclosed_key:/path|edits|patch<new_string"
    ]);
  });

  it("reads the empty later slots a grammar walked the model through as missing", () => {
    expect(
      notesFor("workspace_replace", {
        new_string: ".card { width: 40px; }",
        replace_all: false,
        edits: [],
        patch: ""
      })
    ).toEqual(["foreclosed_key:/path|edits|patch<new_string"]);
    expect(
      notesFor("workspace_replace", { path: "a.css", new_string: "x", edits: [], patch: "" })
    ).toEqual(["foreclosed_key:/old_string|edits|patch<new_string"]);
    expect(
      notesFor("workspace_replace", { path: "a.css", old_string: "", new_string: "x" })
    ).toEqual([]);
    expect(
      notesFor("workspace_replace", {
        new_string: "    .hero-badge { color: #2d6340; }",
        replace_all: false,
        patch: "None"
      })
    ).toEqual(["foreclosed_key:/path|edits|patch<new_string"]);
  });

  it("notes edits that lost path to the grammar, also beside a patch that repeats them", () => {
    const edits = [{ old_string: "opacity: 0;", new_string: "opacity: 1;" }];
    expect(notesFor("workspace_replace", { edits, patch: "" })).toEqual([
      "foreclosed_key:/path<edits"
    ]);
    expect(
      notesFor("workspace_replace", {
        edits,
        patch: "*** Update File: site/page.html\n-opacity: 0;\n+opacity: 1;\n*** End Patch"
      })
    ).toEqual(["foreclosed_key:/path<edits"]);
    expect(notesFor("workspace_replace", { path: "site/page.html", edits })).toEqual([]);
    expect(
      notesFor("workspace_replace", { edits: [{ path: "site/page.html", ...edits[0] }] })
    ).toEqual([]);
  });

  it("notes a new_string that lost every companion although path arrived", () => {
    expect(
      notesFor("workspace_replace", { path: "a.ts", new_string: "x", replace_all: false })
    ).toEqual(["foreclosed_key:/old_string|edits|patch<new_string"]);
    expect(
      notesFor("workspace_replace", { path: "a.ts", old_string: "y", new_string: "x" })
    ).toEqual([]);
    expect(
      notesFor("workspace_replace", {
        path: "a.ts",
        new_string: "x",
        edits: [{ old_string: "y", new_string: "x" }]
      })
    ).toEqual([]);
    expect(notesFor("workspace_replace", { path: "a.ts", old_string: "y" })).toEqual([]);
  });
});

describe("writesDeclaredKeysOutOfOrder", () => {
  const schema = {
    type: "object",
    properties: {
      path: { type: "string" },
      offset: { type: "integer" },
      limit: { type: "integer" }
    }
  };

  it("sees a declared key written after one declared later", () => {
    expect(writesDeclaredKeysOutOfOrder('{"offset":2,"path":"a.txt"}', schema)).toBe(true);
  });

  it("stays quiet for declared order, undeclared keys and arguments that are no object", () => {
    expect(writesDeclaredKeysOutOfOrder('{"path":"a.txt","extra":1,"limit":2}', schema)).toBe(
      false
    );
    expect(writesDeclaredKeysOutOfOrder('{"limit":2}', schema)).toBe(false);
    expect(writesDeclaredKeysOutOfOrder("[1,2]", schema)).toBe(false);
    expect(writesDeclaredKeysOutOfOrder('{"limit":2,"path":"a"}', undefined)).toBe(false);
  });
});
