import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { ToolRegistry } from "../tool-registry.js";
import { executeToolWithMiddleware } from "../turn/tool-call/tool-executor.js";
import { isToolError } from "../turn/tool-call/tool-result-report.js";
import { prepareToolCallThroughAirlock } from "./tool-airlock.js";
import type { ToolOutcomePresentation } from "./types.js";

function call(name: string, args: string): ProviderToolCall {
  return { id: "call-1", type: "function", function: { name, arguments: args } };
}

function registryFor(
  name: string,
  execute: (args: string) => Promise<string>,
  parameters: Record<string, unknown>
): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register({
    name,
    type: "function",
    function: { name, parameters },
    parameters,
    execute
  });
  return registry;
}

describe("undeclared arguments", () => {
  const schema = {
    type: "object",
    properties: { command: { type: "string" } },
    required: ["command"]
  };

  async function run(args: string, parameters: Record<string, unknown> = schema) {
    const execute = vi.fn(async (_args: string) => '{"ok":true}');
    const registry = registryFor("project_map", execute, parameters);
    const output = await executeToolWithMiddleware(
      call("project_map", args),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    return { execute, output };
  }

  it("tells the model a key it sent is not a parameter, and still runs the call", async () => {
    const { execute, output } = await run('{"command":"npm start","startup_wait_ms":5000}');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(output.modelContent).toContain(
      "[`startup_wait_ms` is not a declared parameter of `project_map`: the tool may have ignored it. Use only its declared parameters.]"
    );
  });

  it("names several keys in one line", async () => {
    const { output } = await run('{"command":"ls","cwd":"src","timeout":3}');
    expect(output.modelContent).toContain("[`cwd`, `timeout` are not declared parameters of");
  });

  it("stays silent for declared keys and for schemas that open extra keys", async () => {
    expect((await run('{"command":"ls"}')).output.modelContent).not.toContain("declared parameter");
    const open = { ...schema, additionalProperties: true };
    expect((await run('{"command":"ls","extra":1}', open)).output.modelContent).not.toContain(
      "declared parameter"
    );
    expect(
      (await run('{"command":"ls","extra":1}', { type: "object" })).output.modelContent
    ).not.toContain("declared parameter");
  });
});

describe("tool Airlock", () => {
  const schema = {
    type: "object",
    properties: {
      action: { type: "string", enum: ["forbid"] },
      paths: { type: "array", items: { type: "string" } }
    },
    required: ["action", "paths"]
  };

  it("keeps off and observe execution byte-for-byte compatible", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true}');
    const registry = registryFor("project_map", execute, schema);
    const raw = '{"action":"forbid","paths":"[\\"a.ts\\"]"}';
    await executeToolWithMiddleware(
      call("project_map", raw),
      registry,
      [],
      undefined,
      undefined,
      "off"
    );
    await executeToolWithMiddleware(
      call("project_map", raw),
      registry,
      [],
      undefined,
      undefined,
      "observe"
    );
    expect(execute.mock.calls).toEqual([[raw], [raw]]);
  });

  it("enforces the advertised schema and never reaches middleware or executor on invalid input", async () => {
    const execute = vi.fn(async (_args: string) => "should not run");
    const middleware = vi.fn((next) => next);
    const registry = registryFor("project_map", execute, schema);
    const output = await executeToolWithMiddleware(
      call("project_map", '{"action":"wrong","paths":[]}'),
      registry,
      [middleware],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).not.toHaveBeenCalled();
    expect(middleware).not.toHaveBeenCalled();
    expect(JSON.parse(output.content)).toMatchObject({
      success: false,
      code: "schema_validation_failed"
    });
    expect(output.modelContent).toContain(
      "[TOOL OUTCOME] status=error code=schema_validation_failed"
    );
  });

  it("never runs a call whose value ends in the call block's own markup", async () => {
    const execute = vi.fn(async (_args: string) => "should not run");
    const registry = registryFor("workspace_create", execute, {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } }
    });
    const args = JSON.stringify({
      path: "page.html",
      content: '<script src="js/app.js"></parameter>\n</function>\n<parameter=scripts>\nnull'
    });
    const enforced = await executeToolWithMiddleware(
      call("workspace_create", args),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(enforced.content)).toMatchObject({
      success: false,
      code: "leaked_call_markup"
    });
    expect(JSON.parse(enforced.content).error).toContain("`content`");
    expect(JSON.parse(enforced.content).error).toContain("</parameter>");
  });

  it("never runs a call whose text a straight quote cut off, and says what was lost", async () => {
    const execute = vi.fn(async (_args: string) => "should not run");
    const registry = registryFor("edit_document", execute, {
      type: "object",
      properties: { path: { type: "string" }, ops: { type: "array", items: { type: "object" } } }
    });
    const args = JSON.stringify({
      path: "Vorlage.docx",
      ops: [{ op: "replace_text", find: "Blatt „Übersicht", replace: "Blatt „Übersicht“" }]
    });
    const enforced = await executeToolWithMiddleware(
      call("edit_document", args),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(enforced.content)).toMatchObject({ success: false, code: "truncated_quote" });
    expect(JSON.parse(enforced.content).error).toContain("`ops/0/find`");
    // Observe mode stays byte-for-byte legacy.
    await executeToolWithMiddleware(
      call("edit_document", args),
      registry,
      [],
      undefined,
      undefined,
      "observe"
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("reports a rejected project-map path as partial while executing canonical arguments", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true,"updated":["a.ts"]}');
    const registry = registryFor("project_map", execute, schema);
    let outcome: ToolOutcomePresentation | undefined;
    await executeToolWithMiddleware(
      call("project_map", '{"action":"forbid","paths":["a.ts","a.ts","/sw.js"]}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      "enforce"
    );
    expect(JSON.parse(execute.mock.calls[0]![0] as string).paths).toEqual(["a.ts", "/sw.js"]);
    expect(outcome?.status).toBe("ok_partial");
    expect(outcome?.fidelity?.delivered.paths).toBe(1);
  });

  it("skips lossy semantic normalization when profile normalization is strict (L9)", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true,"updated":["a.ts"]}');
    const registry = registryFor("project_map", execute, schema);
    await executeToolWithMiddleware(
      call("project_map", '{"action":"forbid","paths":["a.ts","a.ts"]}'),
      registry,
      [],
      undefined,
      undefined,
      { mode: "enforce", normalization: "strict", resultRendering: "compact" }
    );
    // Strict keeps the duplicate so the model sees the validation/fidelity surface
    // rather than a silent deduplicate_paths rewrite.
    expect(JSON.parse(execute.mock.calls[0]![0] as string)).toHaveProperty("paths", [
      "a.ts",
      "a.ts"
    ]);
  });

  it("still infers regex for OR workspace_search queries under strict normalization", async () => {
    const execute = vi.fn(async (args: string) => {
      const parsed = JSON.parse(args) as { regex?: boolean };
      expect(parsed.regex).toBe(true);
      return "index.html:12:function loadDirectories()";
    });
    const registry = registryFor("workspace_search", execute, {
      type: "object",
      properties: {
        query: { type: "string" },
        regex: { type: "boolean" },
        path: { type: "string" }
      },
      required: ["query"]
    });
    await executeToolWithMiddleware(
      call(
        "workspace_search",
        '{"query":"loadDirectories|loadOrg|loadGroups","path":"index.html"}'
      ),
      registry,
      [],
      undefined,
      undefined,
      { mode: "enforce", normalization: "strict", resultRendering: "compact" }
    );
    expect(execute).toHaveBeenCalledOnce();
    expect(JSON.parse(execute.mock.calls[0]![0] as string)).toMatchObject({
      query: "loadDirectories|loadOrg|loadGroups",
      regex: true
    });
  });

  it("tells the model an argument it sent arrived mangled and was not used", async () => {
    // Session 2: `files` written before `code` under an order-enforcing grammar
    // came out as `"code] ": []` — the handler showed a file overview, the model
    // thought its program ran.
    const execute = vi.fn(async (_args: string) => '{"success":true,"result":{"rowCount":3}}');
    const registry = registryFor("run_analysis", execute, {
      type: "object",
      properties: { code: { type: "string" }, files: { type: "array", items: { type: "string" } } }
    });
    const result = await executeToolWithMiddleware(
      call("run_analysis", '{"files":["a.pdf"],"code] ":[]}'),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(result.modelContent).toContain("arguments `code` arrived corrupted");
    expect(result.modelContent).toContain("NOT used");
  });

  it("tells the model a target key the grammar's declared order left out never arrived", async () => {
    // Splash 2026-10-09: `limit` written first, so `path` (declared before it)
    // could not follow — valid JSON, no mangled key, "requires path" forever.
    const execute = vi.fn(async () => "Error: workspace_read requires `path`, `paths` or `ref`");
    const parameters = {
      type: "object",
      properties: {
        path: { type: "string" },
        paths: { type: "array", items: { type: "string" } },
        ref: { type: "string" },
        limit: { type: "number" }
      }
    };
    const run = (orderEnforcingGrammar: boolean) =>
      executeToolWithMiddleware(
        call("workspace_read", '{"limit":50}'),
        registryFor("workspace_read", execute, parameters),
        [],
        {
          onOutcome: (_tc, _outcome, airlock) => notes.push(airlock.input.normalizations)
        },
        undefined,
        { mode: "enforce", orderEnforcingGrammar }
      );
    const notes: string[][] = [];
    const ordered = await run(true);
    expect(notes[0]).toContain("foreclosed_key:/path|paths|ref<limit");
    expect(ordered.modelContent).toContain(
      "[`path`, `paths` or `ref` never arrived: this endpoint writes tool arguments in their declared order, and `limit`"
    );
    // No grammar on the channel (hosted, in-band): an omission, the handler answers it.
    const plain = await run(false);
    expect(notes[1]).not.toContain("foreclosed_key:/path|paths|ref<limit");
    expect(plain.modelContent).not.toContain("never arrived");
  });

  it("classifies dropped document tables as ok_partial", async () => {
    const execute = vi.fn(async (_args: string) =>
      JSON.stringify({ success: true, warning: "1 table(s) could not be parsed and were OMITTED" })
    );
    const registry = registryFor("create_document", execute, {
      type: "object",
      properties: { format: { type: "string" }, blocks: { type: "array" } },
      required: ["format", "blocks"]
    });
    let outcome: ToolOutcomePresentation | undefined;
    await executeToolWithMiddleware(
      call("create_document", '{"format":"docx","blocks":[{"table":{"columns":[],"rows":[]}}]}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      "observe"
    );
    expect(outcome?.status).toBe("ok_partial");
    expect(outcome?.fidelity?.requested.tables).toBe(1);
    expect(outcome?.fidelity?.delivered.tables).toBe(0);
  });

  it("normalizes document column objects and row objects against the canonical schema", async () => {
    const execute = vi.fn(async (_args: string) => '{"success":true}');
    const registry = registryFor("create_document", execute, {
      type: "object",
      properties: {
        format: { type: "string", enum: ["docx"] },
        blocks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              table: {
                type: "object",
                properties: {
                  columns: { type: "array", items: { type: "string" } },
                  rows: { type: "array", items: { type: "array" } }
                },
                required: ["columns", "rows"]
              }
            }
          }
        }
      },
      required: ["format", "blocks"]
    });
    let canonical = "";
    let outcome: ToolOutcomePresentation | undefined;
    await executeToolWithMiddleware(
      call(
        "create_document",
        '{"format":"docx","blocks":[{"table":{"columns":[{"key":"date","label":"Date"}],"rows":[{"date":"Today"}]}}]}'
      ),
      registry,
      [],
      {
        onOutcome: (_call, value, airlock) => {
          outcome = value;
          canonical = airlock.input.canonicalArguments ?? "";
        }
      },
      undefined,
      "enforce"
    );
    expect(JSON.parse(execute.mock.calls[0]![0])).toEqual(JSON.parse(canonical));
    expect(JSON.parse(canonical).blocks[0].table).toEqual({ columns: ["Date"], rows: [["Today"]] });
    // Every value arrived re-keyed: the call is whole, and the model is told the canonical shape.
    expect(outcome?.status).toBe("ok");
  });

  it("treats both legacy ok:false and success:false as errors", () => {
    expect(isToolError('{"ok":false,"error":"no"}')).toBe(true);
    expect(isToolError('{"success":false,"error":"no"}')).toBe(true);
  });

  it("keeps MCP-bridged tools in observe mode during enforce (Batch 5 policy)", async () => {
    const execute = vi.fn(async (_args: string) => "legacy");
    const registry = registryFor("mcp_unknown_custom", execute, {
      type: "object",
      properties: { required_value: { type: "string" } },
      required: ["required_value"]
    });
    const output = await executeToolWithMiddleware(
      call("mcp_unknown_custom", "{}"),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(output.content).toBe("legacy");
    expect(output.modelContent).toBe("legacy");
    expect(execute).toHaveBeenCalledWith("{}");
  });

  it("enforces workspace_create schema and never reaches the executor on invalid input", async () => {
    const execute = vi.fn(async (_args: string) => "should not run");
    const registry = registryFor("workspace_create", execute, {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"]
    });
    const output = await executeToolWithMiddleware(
      call("workspace_create", '{"path":1}'),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(output.content)).toMatchObject({ code: "schema_validation_failed" });
  });

  it("coerces object content for workspace_create before schema enforcement", async () => {
    const execute = vi.fn(async (args: string) => {
      const parsed = JSON.parse(args) as { content: string };
      expect(typeof parsed.content).toBe("string");
      expect(parsed.content).toContain('"strict": true');
      return JSON.stringify({ success: true });
    });
    const registry = registryFor("workspace_create", execute, {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"]
    });
    const output = await executeToolWithMiddleware(
      call(
        "workspace_create",
        JSON.stringify({
          path: "tsconfig.json",
          content: { compilerOptions: { strict: true } }
        })
      ),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).toHaveBeenCalled();
    expect(JSON.parse(output.content)).toMatchObject({ success: true });
  });

  it("enforces create_presentation and reports narrowed slides as ok_partial", async () => {
    const execute = vi.fn(async (_args: string) =>
      JSON.stringify({
        success: true,
        slide_count: 1,
        _fidelity: { requested: { slides: 3 }, delivered: { slides: 1 } }
      })
    );
    const registry = registryFor("create_presentation", execute, {
      type: "object",
      properties: { slides: { type: "array" }, title: { type: "string" } },
      required: ["slides"]
    });
    let outcome: ToolOutcomePresentation | undefined;
    const output = await executeToolWithMiddleware(
      call("create_presentation", '{"slides":[{},{},{}]}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      { mode: "enforce", resultRendering: "compact" }
    );
    expect(execute).toHaveBeenCalled();
    expect(outcome?.status).toBe("ok_partial");
    expect(outcome?.fidelity?.delivered.slides).toBe(1);
    expect(output.modelContent).toContain("ok_partial");
  });

  it("enforces web_collect and reports unfetched URLs as ok_partial", async () => {
    const execute = vi.fn(async (_args: string) =>
      JSON.stringify({ success: true, fetched: 1, results: [{ url: "https://a.example" }] })
    );
    const registry = registryFor("web_collect", execute, {
      type: "object",
      properties: { urls: { type: "array", items: { type: "string" } } },
      required: ["urls"]
    });
    let outcome: ToolOutcomePresentation | undefined;
    await executeToolWithMiddleware(
      call("web_collect", '{"urls":["https://a.example","https://b.example"]}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      "enforce"
    );
    expect(outcome?.status).toBe("ok_partial");
    expect(outcome?.fidelity?.delivered.urls).toBe(1);
  });

  it("leaves request_user_input out of the enforce cohort", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true}');
    const registry = registryFor("request_user_input", execute, {
      type: "object",
      properties: { prompt: { type: "string" } },
      required: ["prompt", "missing_required"]
    });
    const output = await executeToolWithMiddleware(
      call("request_user_input", "{}"),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    // Observe demotion: invalid schema still reaches the executor.
    expect(execute).toHaveBeenCalled();
    expect(output.content).toBe('{"ok":true}');
  });

  it("renders ok_partial fidelity into the model-facing content in enforce mode (L1)", async () => {
    const execute = vi.fn(async (_args: string) =>
      JSON.stringify({ success: true, warning: "1 table(s) could not be parsed and were OMITTED" })
    );
    const registry = registryFor("create_document", execute, {
      type: "object",
      properties: { format: { type: "string" }, blocks: { type: "array" } },
      required: ["format", "blocks"]
    });
    const output = await executeToolWithMiddleware(
      call("create_document", '{"format":"docx","blocks":[{"table":{"columns":[],"rows":[]}}]}'),
      registry,
      [],
      undefined,
      undefined,
      { mode: "enforce", resultRendering: "compact" }
    );
    // Raw content stays machine-parseable for post-effects…
    expect(JSON.parse(output.content)).toMatchObject({ success: true });
    // …while the model reads requested-vs-delivered.
    expect(output.modelContent).toContain("[TOOL OUTCOME] status=ok_partial");
    expect(output.modelContent).toContain("tables=0/1");
    expect(output.modelContent).toContain("dropped");
  });

  it("keeps model content identical to raw in observe mode even when fidelity narrows", async () => {
    const execute = vi.fn(async (_args: string) =>
      JSON.stringify({ success: true, warning: "1 table(s) could not be parsed and were OMITTED" })
    );
    const registry = registryFor("create_document", execute, {
      type: "object",
      properties: { format: { type: "string" }, blocks: { type: "array" } },
      required: ["format", "blocks"]
    });
    const output = await executeToolWithMiddleware(
      call("create_document", '{"format":"docx","blocks":[{"table":{"columns":[],"rows":[]}}]}'),
      registry,
      [],
      undefined,
      undefined,
      { mode: "observe", resultRendering: "compact" }
    );
    expect(output.modelContent).toBe(output.content);
  });

  it("says nothing about a harmless shape normalization on a clean success", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true,"updated":["a.ts"]}');
    const registry = registryFor("project_map", execute, schema);
    const output = await executeToolWithMiddleware(
      // paths arrives as stringified JSON — the wire normalizer repairs it.
      call("project_map", '{"action":"forbid","paths":"[\\"a.ts\\"]"}'),
      registry,
      [],
      undefined,
      undefined,
      { mode: "enforce", resultRendering: "compact" }
    );
    expect(output.modelContent).toBe(output.content);
  });

  it("tells the model its object content was written as indented JSON", async () => {
    let outcome: { status: string } | undefined;
    const registry = registryFor("workspace_create", async () => '{"ok":true,"path":"a.json"}', {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"]
    });
    const output = await executeToolWithMiddleware(
      call("workspace_create", '{"path":"a.json","content":{"port":8080}}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      { mode: "enforce", resultRendering: "full" }
    );
    expect(outcome?.status).toBe("ok");
    expect(output.modelContent).toContain("written as indented JSON");
    expect(output.modelContent).not.toContain("NOT delivered");
    expect(output.modelContent).not.toContain("canonical_arguments");
  });

  it("tells a regex-promoted search what ran, without calling it partial", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true,"matches":[]}');
    let outcome: { status: string } | undefined;
    const registry = registryFor("workspace_search", execute, {
      type: "object",
      properties: { query: { type: "string" }, regex: { type: "boolean" } },
      required: ["query"]
    });
    const output = await executeToolWithMiddleware(
      call("workspace_search", '{"query":"foo|bar"}'),
      registry,
      [],
      {
        onOutcome: (_call, value) => {
          outcome = value;
        }
      },
      undefined,
      { mode: "enforce", resultRendering: "full" }
    );
    expect(outcome?.status).toBe("ok");
    expect(output.modelContent).toContain("regular expression");
    expect(output.modelContent).not.toContain("ok_partial");
    expect(output.modelContent).not.toContain("canonical_arguments");
  });

  it("wraps a bare string array field so enforce does not reject local-model prose", async () => {
    // Chat incident: web_search queries arrived as a string → `/queries must be array`.
    const execute = vi.fn(async (args: string) => args);
    const searchSchema = {
      type: "object",
      properties: {
        queries: { type: "array", items: { type: "string" } }
      }
    };
    const registry = registryFor("web_search", execute, searchSchema);
    const output = await executeToolWithMiddleware(
      call(
        "web_search",
        '{"queries":"largest animals by size length weight elephant giraffe blue whale ostrich"}'
      ),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    expect(execute).toHaveBeenCalled();
    expect(JSON.parse(execute.mock.calls[0]![0] as string)).toEqual({
      queries: ["largest animals by size length weight elephant giraffe blue whale ostrich"]
    });
    expect(JSON.parse(output.content)).not.toMatchObject({
      code: "schema_validation_failed"
    });
  });

  describe("a batch of edits that arrives as text", () => {
    const editsSchema = {
      type: "object",
      properties: {
        path: { type: "string" },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: { old_string: { type: "string" }, new_string: { type: "string" } },
            required: ["old_string", "new_string"]
          }
        }
      },
      required: ["path"]
    };
    const edits = [{ old_string: "alpha", new_string: "beta" }];
    const send = (value: unknown) =>
      prepareToolCallThroughAirlock(
        call("example_replace", JSON.stringify({ path: "notes.txt", edits: value })),
        editsSchema,
        "enforce"
      );

    it("runs an array that was JSON-encoded twice", () => {
      const prepared = send(JSON.stringify(JSON.stringify(edits)));
      expect(prepared.rejectedOutcome).toBeUndefined();
      expect(prepared.args).toEqual({ path: "notes.txt", edits });
    });

    it("rejects prose naming the real reason: a string where an array belongs", () => {
      const prepared = send("replace alpha with beta");
      expect(prepared.rejectedOutcome?.status).toBe("error");
      const message = prepared.input.validationErrors[0]?.message ?? "";
      expect(message).toContain("/edits must be array (got a string)");
      expect(message).not.toContain("/edits/0");
    });
  });

  it("validates against the schema shown in the request snapshot, not the registry copy (L11)", async () => {
    const execute = vi.fn(async (_args: string) => '{"ok":true}');
    const registry = registryFor("project_map", execute, schema);
    // The snapshot advertises a stricter schema than the registry copy — the
    // airlock must judge the call by what the model actually saw.
    const shownSchema = {
      type: "object",
      properties: { action: { type: "string", enum: ["plan"] } },
      required: ["action", "paths"]
    };
    const output = await executeToolWithMiddleware(
      call("project_map", '{"action":"forbid"}'),
      registry,
      [],
      undefined,
      {
        requestId: "req-1",
        executableToolNames: new Set(["project_map"]),
        toolSpecs: [
          {
            type: "function",
            function: { name: "project_map", parameters: shownSchema }
          }
        ]
      },
      { mode: "enforce", resultRendering: "compact" }
    );
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(output.content)).toMatchObject({ code: "schema_validation_failed" });
  });
});
