import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { toolCompanionKeys, toolTargetKeys } from "../../tools/tool-arg-targets.js";

import { prepareToolCallThroughAirlock } from "./tool-airlock.js";
import {
  foreclosedTargetNotes,
  foreclosedTargets,
  isArgumentOrderEvidence,
  writesDeclaredKeysOutOfOrder,
  normalizeWireArguments
} from "./wire-normalizer.js";

const webSearchSchema = {
  type: "object",
  properties: {
    query: { type: "string" },
    queries: { type: "array", items: { type: "string" } }
  }
};

describe("normalizeWireArguments", () => {
  it("decodes JSON-stringified arrays", () => {
    const result = normalizeWireArguments(
      '{"queries":"[\\"alpha\\",\\"beta\\"]"}',
      webSearchSchema
    );
    expect(result?.value.queries).toEqual(["alpha", "beta"]);
    expect(result?.normalizations).toContain("decode_stringified_array:/queries/");
  });

  it("repairs a stringified array with a trailing comma instead of wrapping its source as one item", () => {
    const evaluateSchema = {
      type: "object",
      properties: {
        evaluate: {
          type: "array",
          items: { type: "object", properties: { expression: { type: "string" } } }
        }
      }
    };
    const result = normalizeWireArguments(
      JSON.stringify({ evaluate: '[{"expression":"1+1","label":"sum"}],' }),
      evaluateSchema
    );
    expect(result?.value.evaluate).toEqual([{ expression: "1+1", label: "sum" }]);
    expect(result?.normalizations).toContain("repair_stringified_array:/evaluate/");
  });

  it("wraps a bare string as a single-element array (local-model habit)", () => {
    // Incident: chat mode passed queries as prose instead of ["…"], airlock
    // rejected with `/queries must be array`, UI showed "Something went wrong."
    const result = normalizeWireArguments(
      '{"queries":"largest animals by size length weight elephant giraffe blue whale ostrich"}',
      webSearchSchema
    );
    expect(result?.value.queries).toEqual([
      "largest animals by size length weight elephant giraffe blue whale ostrich"
    ]);
    expect(result?.normalizations).toContain("wrap_string_as_array:/queries/");
  });

  it("does not invent comma-splits when wrapping", () => {
    const result = normalizeWireArguments('{"queries":"alpha, beta, gamma"}', webSearchSchema);
    expect(result?.value.queries).toEqual(["alpha, beta, gamma"]);
  });

  it("leaves real arrays untouched", () => {
    const result = normalizeWireArguments('{"queries":["alpha","beta"]}', webSearchSchema);
    expect(result?.value.queries).toEqual(["alpha", "beta"]);
    expect(result?.normalizations).toEqual([]);
  });

  it("does not wrap bare strings for object-typed fields", () => {
    const schema = {
      type: "object",
      properties: {
        options: { type: "object" }
      }
    };
    const result = normalizeWireArguments('{"options":"not-json"}', schema);
    expect(result?.value.options).toBe("not-json");
    expect(result?.normalizations ?? []).not.toContain("wrap_string_as_array:/options/");
  });

  describe("a container slot that arrives as text", () => {
    const edits = [{ old_string: "alpha", new_string: "beta" }];
    const editsSchema = {
      type: "object",
      properties: {
        path: { type: "string" },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: { old_string: { type: "string" }, new_string: { type: "string" } }
          }
        }
      }
    };
    const wire = (value: unknown) =>
      normalizeWireArguments(JSON.stringify({ path: "a.txt", edits: value }), editsSchema);

    it("decodes an array that was JSON-encoded twice instead of wrapping its source as one item", () => {
      const result = wire(JSON.stringify(JSON.stringify(edits)));
      expect(result?.value.edits).toEqual(edits);
      expect(result?.normalizations).toContain("decode_stringified_array:/edits/");
      expect(result?.normalizations).not.toContain("wrap_string_as_array:/edits/");
    });

    it("decodes a fenced array", () => {
      const result = wire("```json\n" + JSON.stringify(edits) + "\n```");
      expect(result?.value.edits).toEqual(edits);
    });

    describe("text that is not a container of the slot's kind", () => {
      const listSchema = {
        type: "object",
        properties: {
          names: { type: "array", items: { type: "string" } },
          options: { type: "object" }
        }
      };
      const names = (value: string) =>
        normalizeWireArguments(JSON.stringify({ names: value }), listSchema)?.value.names;
      const options = (value: string) =>
        normalizeWireArguments(JSON.stringify({ options: value }), listSchema)?.value.options;

      it("keeps a scalar-looking string as text, wrapped as the one item of a list", () => {
        expect(names("2024")).toEqual(["2024"]);
        expect(names("true")).toEqual(["true"]);
        expect(names("null")).toEqual(["null"]);
      });

      it("keeps a quoted string with its quotes", () => {
        expect(names('"hi"')).toEqual(['"hi"']);
      });

      it("never turns a list into an object slot's value, nor a scalar", () => {
        expect(options('["a"]')).toBe('["a"]');
        expect(options("2024")).toBe("2024");
      });

      it("keeps bracketed prose as one item instead of repairing it into a list", () => {
        expect(names("[Datum]")).toEqual(["[Datum]"]);
      });

      it("still repairs JSON with a syntax slip", () => {
        expect(names('["alpha", "beta",]')).toEqual(["alpha", "beta"]);
      });
    });

    it("leaves prose in an array-of-objects slot as text instead of wrapping it into a non-object item", () => {
      const result = wire("replace alpha with beta");
      expect(result?.value.edits).toBe("replace alpha with beta");
      expect(result?.normalizations).not.toContain("wrap_string_as_array:/edits/");
    });
  });

  it("coerces string booleans for boolean schema fields", () => {
    const schema = {
      type: "object",
      properties: {
        include_anchors: { type: "boolean" }
      }
    };
    const result = normalizeWireArguments('{"include_anchors":"False"}', schema);
    expect(result?.value.include_anchors).toBe(false);
    expect(result?.normalizations).toContain("coerce_string_boolean:/include_anchors/");
  });

  describe("glued keys (name and value fused into the key)", () => {
    const readSchema = {
      type: "object",
      properties: {
        path: { type: "string" },
        paths: { type: "array", items: { type: "string" } },
        pages: { type: "array", items: { type: "integer" } },
        include_header: { type: "boolean" }
      }
    };
    const readSchemaWithLimit = {
      type: "object",
      properties: {
        path: { type: "string" },
        offset: { type: "integer" },
        limit: { type: "integer" },
        anchor_line: { type: "integer" }
      }
    };
    const sheetsSchema = {
      type: "object",
      properties: {
        title: { type: "string" },
        path: { type: "string" },
        sheets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              columns: { type: "array" },
              rows: { type: "array" }
            },
            required: ["columns", "rows"]
          }
        },
        patch: {
          type: "array",
          items: { type: "object", properties: { index: { type: "integer" } }, required: ["index"] }
        }
      }
    };

    it("recovers a multi-file read whose `paths` hung on a glued `path] == …` key", () => {
      // Verbatim shape from a 17-PDF chat (three failed reads in a row).
      const raw =
        '{"pages":[1,2],"path] == \\"document_1.pdf\\" ":[{"path":"document_1.pdf"},{"path":"document_2.pdf"}]}';
      const result = normalizeWireArguments(raw, readSchema);
      expect(result?.value).toEqual({ pages: [1, 2], paths: ["document_1.pdf", "document_2.pdf"] });
      expect(result?.normalizations).toEqual(
        expect.arrayContaining([
          "repair_glued_key:/path",
          "place_orphan_value:/paths",
          "unwrap_singleton_object:/paths/0/"
        ])
      );
    });

    it("recovers a glued value that ends in a stray quote", () => {
      const raw =
        '{"path=document_1.pdf\\" ":[{"path":"document_1.pdf"},{"path":"document_3.pdf"}]}';
      const result = normalizeWireArguments(raw, readSchema);
      expect(result?.value).toEqual({ paths: ["document_1.pdf", "document_3.pdf"] });
    });

    it("splits `title=…` into the title and places the orphan array on the one fitting slot", () => {
      const raw =
        '{"path":"Analyse.xlsx","title=Atlassian Lizenzanalyse - Kostenverlauf ":[{"name":"Übersicht","columns":["A"],"rows":[[1]]}]}';
      const result = normalizeWireArguments(raw, sheetsSchema);
      expect(result?.value).toEqual({
        path: "Analyse.xlsx",
        title: "Atlassian Lizenzanalyse - Kostenverlauf",
        sheets: [{ name: "Übersicht", columns: ["A"], rows: [[1]] }]
      });
    });

    it("never overwrites a property the model sent explicitly", () => {
      const raw = '{"title":"Kept","title=Other ":[{"columns":["A"],"rows":[]}]}';
      const result = normalizeWireArguments(raw, sheetsSchema);
      expect(result?.value.title).toBe("Kept");
      expect(result?.value.sheets).toEqual([{ columns: ["A"], rows: [] }]);
    });

    it("leaves the call as sent when the orphan value fits no slot or several", () => {
      const ambiguous = {
        type: "object",
        properties: {
          name: { type: "string" },
          a: { type: "array", items: { type: "string" } },
          b: { type: "array", items: { type: "string" } }
        }
      };
      const result = normalizeWireArguments('{"name=x ":["one"]}', ambiguous);
      // The name comes back from the key; the array fits a and b, so it stays where it was.
      expect(result?.value).toEqual({ "name=x ": ["one"], name: "x" });
      expect(result?.normalizations).toEqual(["mangled_key:/name", "repair_glued_key:/name"]);
    });

    it("recovers a value fused with a space; drops only a filler that fits no slot (verbatim, session 2)", () => {
      const result = normalizeWireArguments(
        '{"limit":50,"path document_1.pdf#p=1-3":1}',
        readSchemaWithLimit
      );
      // 1 fits offset and anchor_line — ambiguous, so it stays under its key; path is recovered.
      expect(result?.value).toMatchObject({ limit: 50, path: "document_1.pdf#p=1-3" });
      expect(result?.normalizations).toEqual(["mangled_key:/path", "repair_glued_key:/path"]);
      const filler = normalizeWireArguments(
        '{"limit":50,"path document_1.pdf":true}',
        readSchemaWithLimit
      );
      expect(filler?.value).toEqual({ limit: 50, path: "document_1.pdf" });
      expect(filler?.normalizations).toContain("drop_grammar_filler:/path");
    });

    it("notes an unrecoverable mangled key (the program lost) without inventing a value", () => {
      const schema = {
        type: "object",
        properties: {
          code: { type: "string" },
          files: { type: "array", items: { type: "string" } }
        }
      };
      const result = normalizeWireArguments('{"files":["a.pdf"],"code] ":[]}', schema);
      expect(result?.value).toEqual({ files: ["a.pdf"], "code] ": [] });
      expect(result?.normalizations).toEqual(["mangled_key:/code"]);
    });

    it("never treats a longer real key that starts with a declared name as mangled", () => {
      const result = normalizeWireArguments('{"pathname":"x"}', readSchema);
      expect(result?.normalizations).toEqual([]);
    });

    it("ignores keys that do not start with a declared property", () => {
      const result = normalizeWireArguments('{"foo=bar":[{"path":"a"}]}', readSchema);
      expect(result?.value).toEqual({ "foo=bar": [{ path: "a" }] });
    });
  });
});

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

describe("lossless wire repairs through the airlock", () => {
  function prepare(
    tool: string,
    args: Record<string, unknown>,
    mode: "enforce" | "observe" = "enforce",
    normalization: "standard" | "strict" = "standard"
  ) {
    const schema = BUILTIN_TOOLS.find((entry) => entry.function.name === tool)?.function
      .parameters as Record<string, unknown>;
    return prepareToolCallThroughAirlock(
      { id: "c1", type: "function", function: { name: tool, arguments: JSON.stringify(args) } },
      schema,
      mode,
      { normalization }
    );
  }

  it("drops null at optional slots", () => {
    const prepared = prepare("workspace_read", { path: "a.ts", offset: null, limit: null });
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args).toEqual({ path: "a.ts" });
    expect(prepared.input.normalizations).toEqual(
      expect.arrayContaining(["drop_null_argument:/offset", "drop_null_argument:/limit"])
    );
  });

  it("converts an exact number text, also under strict normalization", () => {
    for (const normalization of ["standard", "strict"] as const) {
      const prepared = prepare(
        "workspace_read",
        { path: "a.ts", limit: "200" },
        "enforce",
        normalization
      );
      expect(prepared.rejectedOutcome).toBeUndefined();
      expect(prepared.args).toEqual({ path: "a.ts", limit: 200 });
      expect(prepared.input.normalizations).toContain("coerce_string_number:/limit/");
    }
  });

  it.each(["2.0", "1e3", " 7", "12abc"])("keeps %j rejected at a number slot", (text) => {
    const prepared = prepare("workspace_read", { path: "a.ts", limit: text });
    expect(prepared.rejectedOutcome).toBeDefined();
  });

  it("writes a safe integer into a string slot but never a float or a boolean", () => {
    const ok = prepare("workspace_search", { query: 2024 });
    expect(ok.rejectedOutcome).toBeUndefined();
    expect(ok.args).toMatchObject({ query: "2024" });
    expect(prepare("workspace_search", { query: 2.5 }).rejectedOutcome).toBeDefined();
    expect(prepare("workspace_search", { query: true }).rejectedOutcome).toBeDefined();
  });

  it("keeps null rejected at a required slot", () => {
    expect(prepare("workspace_search", { query: null }).rejectedOutcome).toBeDefined();
    expect(prepare("shell_exec", { command: null }).rejectedOutcome).toBeDefined();
  });

  it("repairs at depth and leaves enum slots alone when the result would miss", () => {
    const schema = {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              n: { type: "integer" },
              tag: { type: "string", enum: ["1", "2"] },
              opt: { type: "string" }
            }
          }
        }
      }
    };
    const raw = JSON.stringify({ items: [{ n: "3", tag: 3, opt: null }, { tag: 2 }] });
    const result = normalizeWireArguments(raw, schema);
    expect(result?.value).toEqual({ items: [{ n: 3, tag: 3 }, { tag: "2" }] });
  });

  it("does not touch a branching slot", () => {
    const schema = {
      type: "object",
      properties: { v: { anyOf: [{ type: "string" }, { type: "null" }] }, w: { type: "string" } }
    };
    const result = normalizeWireArguments('{"v":null,"w":null}', schema);
    expect(result?.value).toEqual({ v: null });
  });
});

describe("workspace_replace edits[] aliases through the airlock", () => {
  it("passes enforce validation once the aliases are canonical", () => {
    const schema = BUILTIN_TOOLS.find((entry) => entry.function.name === "workspace_replace")
      ?.function.parameters as Record<string, unknown>;
    const prepared = prepareToolCallThroughAirlock(
      {
        id: "c1",
        type: "function",
        function: {
          name: "workspace_replace",
          arguments: JSON.stringify({ path: "a.ts", edits: [{ old_text: "x", new_text: "y" }] })
        }
      },
      schema,
      "enforce"
    );
    expect(prepared.rejectedOutcome).toBeUndefined();
    expect(prepared.args).toEqual({ path: "a.ts", edits: [{ old_string: "x", new_string: "y" }] });
  });
});

describe("numeric strings in declared number slots, through the airlock", () => {
  const prepare = (name: string, args: Record<string, unknown>) =>
    prepareToolCallThroughAirlock(
      { id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } },
      BUILTIN_TOOLS.find((entry) => entry.function.name === name)?.function.parameters as Record<
        string,
        unknown
      >,
      "enforce"
    );

  it("types startup_wait_ms and timeout_ms as numbers", () => {
    const exec = prepare("shell_exec", { command: "ls", startup_wait_ms: "1000" });
    expect(exec.args.startup_wait_ms).toBe(1000);
    const start = prepare("shell_start", { command: "ls", timeout_ms: "60000" });
    expect(start.args.timeout_ms).toBe(60000);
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
