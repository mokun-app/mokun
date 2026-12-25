import { describe, expect, it } from "vitest";
import { getDialectDefinition, preferredDialect } from "./dialect-registry.js";
import { dialectFromChatTemplate } from "../../models/chat-template-dialect.js";
import { extractInbandCalls, extractLeakedInbandCalls } from "./inband-extract.js";
import {
  applyInbandDialectToRequest,
  encodeInbandToolHistory,
  renderInbandToolPrompt,
  toInbandTools
} from "../orchestrator/inband-render.js";
import type { InbandScanEvent, InbandTool } from "./dialect-types.js";
import {
  FabricationGuard,
  findFabricatedToolResult,
  truncateAtFabrication
} from "./fabrication-guard.js";
import { demoteReasoningInMessages, renderDemotedThinking } from "./demoted-thinking.js";

const TOOLS: InbandTool[] = [
  {
    name: "workspace_read",
    description: "Read a file.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        offset: { type: "number" },
        include: { type: "array", items: { type: "string" } }
      },
      required: ["path"]
    }
  }
];

function collect(
  dialect: "hermes" | "glm" | "xml" | "qwen_xml",
  chunks: string[]
): InbandScanEvent[] {
  const scanner = getDialectDefinition(dialect).createScanner(TOOLS);
  const events: InbandScanEvent[] = [];
  for (const chunk of chunks) events.push(...scanner.feed(chunk));
  events.push(...scanner.flush());
  return events;
}

function calls(events: InbandScanEvent[]) {
  return events.filter((event) => event.type === "toolCall");
}

function malformed(events: InbandScanEvent[]) {
  return events.filter(
    (event): event is Extract<InbandScanEvent, { type: "malformedCall" }> =>
      event.type === "malformedCall"
  );
}

function text(events: InbandScanEvent[]): string {
  return events
    .filter((event): event is Extract<InbandScanEvent, { type: "text" }> => event.type === "text")
    .map((event) => event.text)
    .join("");
}

describe("preferredDialect", () => {
  it("maps model families onto the syntax they were trained on", () => {
    expect(preferredDialect("qwen3.6-30b-a3b")).toBe("qwen_xml");
    expect(preferredDialect("local/Qwen3.6-35B-A3B-Q8_0")).toBe("qwen_xml");
    expect(preferredDialect("unsloth/Qwen4-35B-A3B-GGUF")).toBe("qwen_xml");
    expect(preferredDialect("Qwen3-32B")).toBe("hermes");
    expect(preferredDialect("devstral-2-small")).toBe("hermes");
    expect(preferredDialect("local/Inkling-2-Mini-Unbound-Q4_K_M")).toBe("hermes");
    expect(preferredDialect("glm-4.6-air")).toBe("glm");
    expect(preferredDialect("llama-3.3-70b")).toBe("xml");
  });

  it("keeps gpt-oss off harmony so template control tokens cannot nest", () => {
    expect(preferredDialect("gpt-oss-20b")).toBe("xml");
  });

  it("prefers the syntax the served template teaches over the family table", () => {
    expect(preferredDialect("my-finetune-7b", "qwen_xml")).toBe("qwen_xml");
    expect(preferredDialect("qwen3.6-30b-a3b", "hermes")).toBe("hermes");
  });
});

describe("dialectFromChatTemplate", () => {
  it("reads the call syntax from the template text", () => {
    expect(
      dialectFromChatTemplate("<tool_call>\n<function=example_function_name>\n<parameter=a>")
    ).toBe("qwen_xml");
    expect(dialectFromChatTemplate("<tool_call>{{ tool_call.name }}<arg_key>")).toBe("glm");
    expect(dialectFromChatTemplate('<tool_call>\n{"name": {{ tool_call.name | tojson }}}')).toBe(
      "hermes"
    );
  });

  it("leaves control-token templates to the family table", () => {
    expect(dialectFromChatTemplate("<|start|>assistant<|channel|>commentary")).toBeUndefined();
    expect(dialectFromChatTemplate(undefined)).toBeUndefined();
  });
});

describe("hermes dialect", () => {
  it("parses a call split across arbitrary chunk boundaries", () => {
    const events = collect("hermes", [
      "I will read it.\n<tool_c",
      'all>\n{"name": "workspace_read", "arg',
      'uments": {"path": "src/a.ts"}}\n</tool_',
      "call>\ndone"
    ]);
    const parsed = calls(events);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      name: "workspace_read",
      arguments: { path: "src/a.ts" }
    });
    expect(text(events)).toBe("I will read it.\n\ndone");
  });

  it("does not release a partial opening delimiter as text", () => {
    const scanner = getDialectDefinition("hermes").createScanner(TOOLS);
    expect(text(scanner.feed("hello <tool_c"))).toBe("hello ");
  });

  it("unwraps stringified argument objects", () => {
    const parsed = calls(
      collect("hermes", [
        '<tool_call>{"name":"workspace_read","arguments":"{\\"path\\":\\"a.ts\\"}"}</tool_call>'
      ])
    );
    expect(parsed[0]).toMatchObject({ arguments: { path: "a.ts" } });
  });

  it("reports an unparseable block as an attempted call, never as prose", () => {
    const events = collect("hermes", ["<tool_call>not json at all</tool_call>"]);
    expect(calls(events)).toHaveLength(0);
    expect(text(events)).toBe("");
    expect(malformed(events)).toEqual([
      { type: "malformedCall", unterminated: false, raw: "<tool_call>not json at all</tool_call>" }
    ]);
  });

  it("salvages name and raw arguments of broken JSON for the shared repair", () => {
    const events = collect("hermes", [
      '<tool_call>\n{"name": "workspace_read", "arguments": {"path": "a.ts",}}\n</tool_call>'
    ]);
    expect(malformed(events)[0]).toMatchObject({
      name: "workspace_read",
      rawArguments: '{"path": "a.ts",}',
      unterminated: false
    });
  });

  it("reports a cut block from flush as unterminated", () => {
    const events = collect("hermes", [
      '<tool_call>\n{"name":"workspace_read","arguments":{"path":"a'
    ]);
    expect(text(events)).toBe("");
    expect(malformed(events)[0]).toMatchObject({ name: "workspace_read", unterminated: true });
  });

  it("runs an unterminated block whose JSON body is whole", () => {
    const events = collect("hermes", [
      '<tool_call>\n{"name":"workspace_read","arguments":{"path":"a.ts"}}'
    ]);
    expect(calls(events)[0]).toMatchObject({ name: "workspace_read", arguments: { path: "a.ts" } });
  });

  it("round-trips a rendered call", () => {
    const rendered = getDialectDefinition("hermes").renderToolCall(
      "workspace_read",
      { path: "src/a.ts", offset: 5 },
      TOOLS
    );
    expect(calls(collect("hermes", [rendered]))[0]).toMatchObject({
      name: "workspace_read",
      arguments: { path: "src/a.ts", offset: 5 }
    });
  });
});

describe("qwen_xml dialect", () => {
  it("parses the template shape with verbatim, schema-typed values", () => {
    const parsed = calls(
      collect("qwen_xml", [
        "<tool_call>\n<function=workspace_read>\n<parameter=path>\nC:\\new\\tab.ts\n</parameter>\n",
        '<parameter=offset>\n5\n</parameter>\n<parameter=include>\n["a","b"]\n</parameter>\n</function>\n</tool_call>'
      ])
    );
    expect(parsed[0]).toMatchObject({
      name: "workspace_read",
      arguments: { path: "C:\\new\\tab.ts", offset: 5, include: ["a", "b"] }
    });
  });

  it("accepts a Hermes JSON body inside the shared tag", () => {
    const parsed = calls(
      collect("qwen_xml", [
        '<tool_call>{"name":"workspace_read","arguments":{"path":"a.ts"}}</tool_call>'
      ])
    );
    expect(parsed[0]).toMatchObject({ name: "workspace_read", arguments: { path: "a.ts" } });
  });

  it("round-trips a rendered call", () => {
    const rendered = getDialectDefinition("qwen_xml").renderToolCall(
      "workspace_read",
      { path: "src/a.ts", offset: 5, include: ["x"] },
      TOOLS
    );
    expect(rendered).toBe(
      '<tool_call>\n<function=workspace_read>\n<parameter=path>\nsrc/a.ts\n</parameter>\n<parameter=offset>\n5\n</parameter>\n<parameter=include>\n["x"]\n</parameter>\n</function>\n</tool_call>'
    );
    expect(calls(collect("qwen_xml", [rendered]))[0]).toMatchObject({
      name: "workspace_read",
      arguments: { path: "src/a.ts", offset: 5, include: ["x"] }
    });
  });

  it("reports a block cut inside a parameter as unterminated, never runs it narrowed", () => {
    const events = collect("qwen_xml", [
      "<tool_call>\n<function=workspace_read>\n<parameter=path>\nsrc/a"
    ]);
    expect(calls(events)).toHaveLength(0);
    expect(malformed(events)[0]).toMatchObject({ name: "workspace_read", unterminated: true });
  });
});

describe("malformed blocks in extraction", () => {
  it("removes an attempted call from the text and reports it", () => {
    const result = extractInbandCalls(
      'Ich erstelle das Dashboard.\n<tool_call>\n{"name":"create_spreadsheet","arguments":{"title":"x" "y"}}\n</tool_call>',
      "hermes",
      TOOLS
    );
    expect(result.calls).toHaveLength(0);
    expect(result.cleaned).toBe("Ich erstelle das Dashboard.");
    expect(result.malformed[0]).toMatchObject({ name: "create_spreadsheet" });
  });

  it("keeps a quoted example of the syntax as prose", () => {
    const answer =
      'So sieht das Format aus:\n```\n<tool_call>{"name": <tool>, ...}</tool_call>\n```';
    const fenced = extractLeakedInbandCalls(answer, TOOLS);
    expect(fenced.malformed).toHaveLength(0);
    expect(fenced.cleaned).toBe(answer);
    const inline = extractLeakedInbandCalls("Der Tag `<tool_call>` leitet ihn ein.", TOOLS);
    expect(inline.malformed).toHaveLength(0);
  });
});

describe("glm dialect", () => {
  it("reads string values verbatim, without quotes", () => {
    const parsed = calls(
      collect("glm", [
        "<tool_call>workspace_read\n<arg_key>path</arg_key>\n<arg_value>C:\\new\\tab.ts</arg_value>\n</tool_call>"
      ])
    );
    expect(parsed[0]!.arguments).toEqual({ path: "C:\\new\\tab.ts" });
  });

  it("keeps a numeric-looking string a string when the schema says so", () => {
    const parsed = calls(
      collect("glm", [
        "<tool_call>workspace_read\n<arg_key>path</arg_key>\n<arg_value>4</arg_value>\n</tool_call>"
      ])
    );
    expect(parsed[0]!.arguments.path).toBe("4");
  });

  it("JSON-coerces non-string parameters", () => {
    const parsed = calls(
      collect("glm", [
        '<tool_call>workspace_read\n<arg_key>path</arg_key>\n<arg_value>a.ts</arg_value>\n<arg_key>offset</arg_key>\n<arg_value>50</arg_value>\n<arg_key>include</arg_key>\n<arg_value>["x","y"]</arg_value>\n</tool_call>'
      ])
    );
    expect(parsed[0]!.arguments).toEqual({ path: "a.ts", offset: 50, include: ["x", "y"] });
  });

  it("round-trips a rendered call including multi-line content", () => {
    const rendered = getDialectDefinition("glm").renderToolCall(
      "workspace_read",
      { path: "a.ts\nwith newline" },
      TOOLS
    );
    expect(calls(collect("glm", [rendered]))[0]!.arguments).toEqual({
      path: "a.ts\nwith newline"
    });
  });

  it("emits two calls for two consecutive blocks", () => {
    const events = collect("glm", [
      "<tool_call>workspace_read\n<arg_key>path</arg_key>\n<arg_value>a.ts</arg_value>\n</tool_call>\n",
      "<tool_call>workspace_read\n<arg_key>path</arg_key>\n<arg_value>b.ts</arg_value>\n</tool_call>"
    ]);
    expect(calls(events).map((call) => call.arguments.path)).toEqual(["a.ts", "b.ts"]);
  });
});

describe("xml dialect", () => {
  it("parses invoke/parameter blocks", () => {
    const parsed = calls(
      collect("xml", [
        '<invoke name="workspace_read">\n<parameter name="path">src/a.ts</parameter>\n<parameter name="offset">12</parameter>\n</invoke>'
      ])
    );
    expect(parsed[0]).toMatchObject({
      name: "workspace_read",
      arguments: { path: "src/a.ts", offset: 12 }
    });
  });

  it("treats repeated parameters as an array", () => {
    const parsed = calls(
      collect("xml", [
        '<invoke name="workspace_read">\n<parameter name="include">a</parameter>\n<parameter name="include">b</parameter>\n</invoke>'
      ])
    );
    expect(parsed[0]!.arguments.include).toEqual(["a", "b"]);
  });

  it("round-trips a rendered call", () => {
    const rendered = getDialectDefinition("xml").renderToolCall(
      "workspace_read",
      { path: "src/a.ts" },
      TOOLS
    );
    expect(calls(collect("xml", [rendered]))[0]!.arguments).toEqual({ path: "src/a.ts" });
  });
});

describe("renderInbandToolPrompt", () => {
  it("carries the syntax and every tool exactly once", () => {
    const prompt = renderInbandToolPrompt(TOOLS, "hermes");
    expect(prompt).toContain("<tool_call>");
    expect(prompt.match(/### workspace_read/g)).toHaveLength(1);
    expect(prompt).toContain("Read a file.");
  });

  it("warns against fabricating results", () => {
    for (const dialect of ["hermes", "glm", "xml"] as const) {
      expect(renderInbandToolPrompt(TOOLS, dialect)).toMatch(/NEVER write a/);
    }
  });
});

describe("encodeInbandToolHistory", () => {
  const history = [
    { role: "system" as const, content: "sys" },
    { role: "user" as const, content: "read it" },
    {
      role: "assistant" as const,
      content: "on it",
      tool_calls: [
        {
          id: "call_1",
          type: "function" as const,
          function: { name: "workspace_read", arguments: '{"path":"a.ts"}' }
        }
      ]
    },
    { role: "tool" as const, content: "file body", tool_call_id: "call_1" }
  ];

  it("removes native tool_calls and renders them as text", () => {
    const encoded = encodeInbandToolHistory(history, "hermes", TOOLS);
    const assistant = encoded.find((message) => message.role === "assistant")!;
    expect(assistant.tool_calls).toBeUndefined();
    expect(assistant.content).toContain("on it");
    expect(assistant.content).toContain('"name":"workspace_read"');
  });

  it("turns tool messages into a user-visible result block", () => {
    const encoded = encodeInbandToolHistory(history, "hermes", TOOLS);
    expect(encoded.some((message) => message.role === "tool")).toBe(false);
    const last = encoded.at(-1)!;
    expect(last.role).toBe("user");
    expect(last.content).toContain("<tool_response>");
    expect(last.content).toContain("workspace_read");
    expect(last.content).toContain("file body");
  });

  it("applyInbandDialectToRequest re-encodes native rebuilds with a catalog (L9)", () => {
    // Compaction rebuilds from buildRequestMessages — native tool history again.
    const rebuilt = applyInbandDialectToRequest(history, "hermes", TOOLS);
    expect(rebuilt.some((message) => message.role === "tool")).toBe(false);
    expect(rebuilt.some((message) => Boolean(message.tool_calls?.length))).toBe(false);
    const catalog = rebuilt.find(
      (message) => message.role === "system" && String(message.content).includes("# Tools")
    );
    expect(catalog).toBeDefined();
    expect(String(catalog?.content)).toContain("workspace_read");
  });

  it("leads the first system message with the catalog, where native templates render tools", () => {
    const catalog = renderInbandToolPrompt(TOOLS, "qwen_xml");
    const request = applyInbandDialectToRequest(history, "qwen_xml", TOOLS);
    // Same message shape as the native request: one leading system message.
    expect(request.filter((message) => message.role === "system")).toHaveLength(1);
    expect(request[0]).toEqual({ role: "system", content: `${catalog}\n\nsys` });
  });

  it("shares the whole catalog across chats whose system prompts differ", () => {
    const chatA = applyInbandDialectToRequest(
      [{ role: "system", content: "Workspace: /a" }, ...history.slice(1)],
      "qwen_xml",
      TOOLS
    );
    const chatB = applyInbandDialectToRequest(
      [{ role: "system", content: "Workspace: /b" }, ...history.slice(1)],
      "qwen_xml",
      TOOLS
    );
    const catalog = renderInbandToolPrompt(TOOLS, "qwen_xml");
    expect(String(chatA[0]!.content).startsWith(`${catalog}\n\n`)).toBe(true);
    expect(String(chatB[0]!.content).startsWith(`${catalog}\n\n`)).toBe(true);
  });

  it("seats the catalog alone when there is no system prompt, and is idempotent", () => {
    const catalog = renderInbandToolPrompt(TOOLS, "hermes");
    const bare = applyInbandDialectToRequest(history.slice(1), "hermes", TOOLS);
    expect(bare[0]).toEqual({ role: "system", content: catalog });
    const once = applyInbandDialectToRequest(history, "hermes", TOOLS);
    expect(applyInbandDialectToRequest(once, "hermes", TOOLS)).toEqual(once);
  });

  it("merges a parallel batch of results into one message", () => {
    const encoded = encodeInbandToolHistory(
      [
        {
          role: "assistant",
          content: "",
          tool_calls: [
            { id: "a", type: "function", function: { name: "workspace_read", arguments: "{}" } },
            { id: "b", type: "function", function: { name: "workspace_read", arguments: "{}" } }
          ]
        },
        { role: "tool", content: "one", tool_call_id: "a" },
        { role: "tool", content: "two", tool_call_id: "b" }
      ],
      "hermes",
      TOOLS
    );
    const results = encoded.filter((message) => message.role === "user");
    expect(results).toHaveLength(1);
    expect(results[0]!.content).toContain("one");
    expect(results[0]!.content).toContain("two");
  });

  it("produces a history the dialect scanner can read back", () => {
    const encoded = encodeInbandToolHistory(history, "glm", TOOLS);
    const assistant = encoded.find((message) => message.role === "assistant")!;
    const parsed = calls(collect("glm", [String(assistant.content)]));
    expect(parsed[0]).toMatchObject({ name: "workspace_read", arguments: { path: "a.ts" } });
  });
});

describe("toInbandTools", () => {
  it("projects provider specs onto the dialect shape", () => {
    const projected = toInbandTools([
      {
        type: "function",
        function: { name: "x", description: "d", parameters: { type: "object" } }
      }
    ]);
    expect(projected).toEqual([{ name: "x", description: "d", parameters: { type: "object" } }]);
  });
});

describe("FabricationGuard", () => {
  it("detects a fabricated result at the start of a line", () => {
    const guard = new FabricationGuard();
    expect(guard.feed("Let me read that.\n")).toBeUndefined();
    const detection = guard.feed("<tool_response>\nfake body\n");
    expect(detection?.marker).toBe("<tool_response>");
  });

  it("ignores result markup inside a fenced code block", () => {
    const detection = findFabricatedToolResult(
      "The protocol looks like this:\n```\n<tool_response>\nbody\n```\nback to prose\n"
    );
    expect(detection).toBeUndefined();
  });

  it("ignores an inline mention mid-sentence", () => {
    expect(
      findFabricatedToolResult("results arrive in a <tool_response> block, so wait for them")
    ).toBeUndefined();
  });

  it("detects wire-shaped native fabrication", () => {
    expect(findFabricatedToolResult('{"role":"tool","content":"made up"}')?.marker).toBe(
      '{"role":"tool"'
    );
  });

  it("truncates to the text before the boundary", () => {
    const full = "Reading now.\n<tool_response>\nfabricated\n</tool_response>\nAll done!";
    const detection = findFabricatedToolResult(full)!;
    expect(truncateAtFabrication(full, detection)).toBe("Reading now.");
  });

  it("reports the detection only once", () => {
    const guard = new FabricationGuard();
    guard.feed("<tool_response>\n");
    expect(guard.feed("more\n")).toBe(guard.detected);
  });
});

describe("renderDemotedThinking", () => {
  it("gives Claude bare prose so the reasoning classifier is not tripped", () => {
    expect(renderDemotedThinking("claude-opus-5", "I checked the config.")).toBe(
      "I checked the config."
    );
  });

  it("wraps for open families in their inline-safe thinking form", () => {
    expect(renderDemotedThinking("qwen3.6-30b-a3b", "step one")).toBe(
      "<think>\nstep one\n</think>"
    );
    expect(renderDemotedThinking("llama-3.3-70b", "step one")).toBe(
      "<thinking>\nstep one\n</thinking>"
    );
  });

  it("returns nothing for empty reasoning", () => {
    expect(renderDemotedThinking("qwen3-32b", "   ")).toBe("");
  });
});

describe("demoteReasoningInMessages", () => {
  it("folds reasoning_content into the content and drops the field", () => {
    const [message] = demoteReasoningInMessages(
      [{ role: "assistant", content: "answer", reasoning_content: "chain" }],
      "qwen3-32b"
    );
    expect(message!.reasoning_content).toBeUndefined();
    expect(message!.content).toBe("<think>\nchain\n</think>\n\nanswer");
  });

  it("leaves messages without reasoning untouched by identity", () => {
    const input = [{ role: "user" as const, content: "hi" }];
    expect(demoteReasoningInMessages(input, "qwen3-32b")[0]).toBe(input[0]);
  });

  it("keeps structured content parts and prepends the chain", () => {
    const [message] = demoteReasoningInMessages(
      [
        {
          role: "assistant",
          content: [{ type: "text", text: "answer" }],
          reasoning_content: "chain"
        }
      ],
      "claude-opus-5"
    );
    expect(message!.content).toEqual([
      { type: "text", text: "chain" },
      { type: "text", text: "answer" }
    ]);
  });
  it("drops native continuation with the demoted chain (never stated twice)", () => {
    const [message] = demoteReasoningInMessages(
      [
        {
          role: "assistant",
          content: "answer",
          reasoning_content: "chain",
          continuation: [{ wire: "anthropic-messages", origin: "o", items: [{ type: "thinking" }] }]
        }
      ],
      "qwen3-32b"
    );
    expect(message!.continuation).toBeUndefined();
    expect(message!.content).toBe("<think>\nchain\n</think>\n\nanswer");
  });
});
