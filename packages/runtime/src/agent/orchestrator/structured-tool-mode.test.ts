import { describe, expect, it } from "vitest";
import {
  buildStructuredToolCatalogDelta,
  buildStructuredToolModeInstruction,
  resolveForcedFinalAnswerTool,
  resolveStructuredToolEnvelope,
  tryParseStructuredToolEnvelope
} from "./structured-tool-mode.js";

describe("resolveStructuredToolEnvelope", () => {
  it("parses a multi-call tool_calls array (parallel work preserved)", () => {
    const result = resolveStructuredToolEnvelope(
      JSON.stringify({
        reasoning: "Read both files before editing.",
        tool_calls: [
          { tool: "workspace_read", arguments: { path: "a.ts" } },
          { tool: "workspace_read", arguments: { path: "b.ts" } }
        ]
      }),
      3
    );
    expect(result.toolCalls).toHaveLength(2);
    expect(result.toolCalls.map((c) => c.function.name)).toEqual([
      "workspace_read",
      "workspace_read"
    ]);
    expect(JSON.parse(result.toolCalls[0]!.function.arguments)).toEqual({ path: "a.ts" });
    expect(result.structuredReasoning).toBe("Read both files before editing.");
  });

  it("extracts reasoning alongside a final message (thinking preserved)", () => {
    const result = resolveStructuredToolEnvelope(
      JSON.stringify({
        reasoning: "All steps verified.",
        tool_calls: null,
        final_message: "Done — the dashboard is built."
      }),
      1
    );
    expect(result.toolCalls).toHaveLength(0);
    expect(result.structuredFinalMessage).toBe("Done — the dashboard is built.");
    expect(result.structuredReasoning).toBe("All steps verified.");
  });

  it("still parses the legacy single tool/arguments shape", () => {
    const result = resolveStructuredToolEnvelope(
      JSON.stringify({ tool: "shell_exec", arguments: { command: "ls" } }),
      0
    );
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]!.function.name).toBe("shell_exec");
  });

  it("tolerates a 'name' key inside tool_calls entries", () => {
    const result = resolveStructuredToolEnvelope(
      JSON.stringify({ tool_calls: [{ name: "web_search", arguments: { query: "x" } }] }),
      2
    );
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]!.function.name).toBe("web_search");
  });

  it("returns no calls for a finished envelope without final_message", () => {
    const result = resolveStructuredToolEnvelope(JSON.stringify({ tool_calls: [] }), 0);
    expect(result.toolCalls).toHaveLength(0);
    expect(result.structuredFinalMessage).toBeUndefined();
  });
});

describe("tryParseStructuredToolEnvelope (upgraded shapes)", () => {
  it("accepts a tool_calls envelope without a legacy tool field", () => {
    const env = tryParseStructuredToolEnvelope('{"tool_calls":[{"tool":"workspace_read"}]}');
    expect(env?.tool_calls).toHaveLength(1);
  });

  it("still rejects objects with none of tool/tool_calls/final_message", () => {
    expect(tryParseStructuredToolEnvelope('{"answer":"hi"}')).toBeUndefined();
  });
});

describe("buildStructuredToolModeInstruction", () => {
  it("describes the reasoning + tool_calls envelope and lists the tools", () => {
    const instruction = buildStructuredToolModeInstruction(
      [
        {
          type: "function",
          function: { name: "web_search", description: "search", parameters: { type: "object" } }
        }
      ],
      "proactive"
    );
    expect(instruction).toContain("STRUCTURED TOOL MODE");
    expect(instruction).toContain("tool_calls");
    expect(instruction).toContain("reasoning");
    expect(instruction).toContain("web_search");
  });
});

describe("structured envelope tolerates stringified arguments (X1)", () => {
  it("parses arguments the model sent as a JSON string", () => {
    const envelope = JSON.stringify({
      tool_calls: [
        { tool: "workspace_create", arguments: JSON.stringify({ path: "a.ts", content: "x" }) }
      ]
    });
    const resolved = resolveStructuredToolEnvelope(envelope, 1);
    expect(resolved.toolCalls).toHaveLength(1);
    expect(JSON.parse(resolved.toolCalls[0]!.function.arguments)).toEqual({
      path: "a.ts",
      content: "x"
    });
  });

  it("parses the legacy single-call shape the same way", () => {
    const envelope = JSON.stringify({
      tool: "workspace_read",
      arguments: JSON.stringify({ path: "b.ts" })
    });
    const resolved = resolveStructuredToolEnvelope(envelope, 1);
    expect(JSON.parse(resolved.toolCalls[0]!.function.arguments)).toEqual({ path: "b.ts" });
  });

  it("still accepts a real object", () => {
    const envelope = JSON.stringify({
      tool_calls: [{ tool: "workspace_read", arguments: { path: "c.ts" } }]
    });
    const resolved = resolveStructuredToolEnvelope(envelope, 1);
    expect(JSON.parse(resolved.toolCalls[0]!.function.arguments)).toEqual({ path: "c.ts" });
  });

  it("falls back to an empty object for input that is not arguments at all", () => {
    const envelope = JSON.stringify({
      tool_calls: [
        { tool: "workspace_read", arguments: "not json" },
        { tool: "workspace_ls", arguments: ["an", "array"] }
      ]
    });
    const resolved = resolveStructuredToolEnvelope(envelope, 1);
    expect(resolved.toolCalls.map((c) => c.function.arguments)).toEqual(["{}", "{}"]);
  });
});

describe("resolveForcedFinalAnswerTool", () => {
  it("steers instead of silently dropping final_answer beside other tools", () => {
    const result = resolveForcedFinalAnswerTool([
      {
        id: "1",
        type: "function",
        function: { name: "workspace_read", arguments: JSON.stringify({ path: "a.ts" }) }
      },
      {
        id: "2",
        type: "function",
        function: { name: "final_answer", arguments: JSON.stringify({ answer: "done" }) }
      }
    ]);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]!.function.name).toBe("workspace_read");
    expect(result.finalAnswerFromTool).toBeUndefined();
    expect(result.finalAnswerIgnoredNote).toBe(
      "[TOOL OUTCOME] status=not_run code=final_answer_ignored other_tools=1\nOther tools ran in this turn; re-issue final_answer alone when done."
    );
  });
});

describe("structured tool catalog carries usage text, not schemas", () => {
  it("lists names, descriptions and argument notes without the parameter schema", () => {
    const instruction = buildStructuredToolModeInstruction(
      [
        {
          type: "function",
          function: {
            name: "workspace_read",
            description: "Read a file.",
            parameters: {
              type: "object",
              properties: {
                path: { type: "string", description: "Workspace-relative path." },
                ranges: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { start: { type: "number", description: "First line." } }
                  }
                }
              },
              required: ["path"]
            }
          }
        }
      ],
      "reactive",
      "catalog"
    );
    expect(instruction).toContain('"name":"workspace_read"');
    expect(instruction).toContain('"path":"Workspace-relative path."');
    expect(instruction).toContain('"ranges[].start":"First line."');
    expect(instruction).not.toContain('"required"');
    expect(instruction).not.toContain('"properties"');
  });

  it("names the tools only when the request keeps the tool block", () => {
    const specs = [
      {
        type: "function" as const,
        function: {
          name: "workspace_read",
          description: "Read a file.",
          parameters: {
            type: "object",
            properties: { path: { type: "string", description: "Workspace-relative path." } }
          }
        }
      },
      { type: "function" as const, function: { name: "web_search", description: "Search." } }
    ];
    const instruction = buildStructuredToolModeInstruction(specs, "proactive");
    expect(instruction).toContain("workspace_read, web_search");
    expect(instruction).not.toContain("Read a file.");
    expect(instruction).not.toContain("Workspace-relative path.");
    expect(buildStructuredToolCatalogDelta(specs.slice(1))).toContain("web_search");
    expect(buildStructuredToolCatalogDelta(specs.slice(1))).not.toContain("Search.");
  });
});
