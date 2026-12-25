import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { dedupeToolCallsBySignature, StreamAccumulator } from "./stream-accumulator.js";

function toolCall(id: string, name: string, args: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name,
      arguments: args
    }
  };
}

describe("StreamAccumulator", () => {
  it("deduplicates repeated tool call ids before execution", () => {
    const acc = new StreamAccumulator();
    acc.toolCalls = [
      toolCall("tool-1", "workspace_read", '{"path":"a.ts"}'),
      toolCall("tool-1", "workspace_read", '{"path":"a.ts"}'),
      toolCall("tool-2", "workspace_read", '{"path":"b.ts"}')
    ];

    expect(acc.filterValidToolCalls().map((call) => call.id)).toEqual(["tool-1", "tool-2"]);
  });

  it("keeps the first valid duplicate id even when a later duplicate differs", () => {
    const acc = new StreamAccumulator();
    acc.toolCalls = [
      toolCall("tool-1", "workspace_read", '{"path":"first.ts"}'),
      toolCall("tool-1", "workspace_create", '{"path":"second.ts","content":"x"}')
    ];

    expect(acc.filterValidToolCalls()).toEqual([
      toolCall("tool-1", "workspace_read", '{"path":"first.ts"}')
    ]);
  });

  it("extracts orphaned function xml emitted directly in content", () => {
    const acc = new StreamAccumulator();
    acc.content = [
      "<function=workspace_create>",
      "<parameter=path>src/lib/auth.ts</parameter>",
      "<parameter=content>export const secret = 1;</parameter>",
      "</function>"
    ].join("\n");

    const calls = acc.extractXmlToolCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.function.name).toBe("workspace_create");
    expect(JSON.parse(calls[0]?.function.arguments ?? "{}")).toEqual({
      path: "src/lib/auth.ts",
      content: "export const secret = 1;"
    });
    expect(acc.content).toBe("");
  });

  it("coerces JSON array parameters from XML tool calls", () => {
    const acc = new StreamAccumulator();
    acc.content = [
      "<function=project_map>",
      "<parameter=action>plan</parameter>",
      '<parameter=paths>["package.json", "index.html"]</parameter>',
      "</function>"
    ].join("\n");

    const calls = acc.extractXmlToolCalls();
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]?.function.arguments ?? "{}")).toEqual({
      action: "plan",
      paths: ["package.json", "index.html"]
    });
  });

  it("keeps streamed argument bytes when JSON is already valid (KV reuse)", () => {
    const acc = new StreamAccumulator();
    // Valid JSON with a stringified array field — do NOT re-stringify/coerce here;
    // execution coerces via parseNormalizedToolArguments / coerceStringArray.
    const streamed = '{"action":"plan","paths":"[\\"package.json\\",\\"index.html\\"]"}';
    acc.toolCalls = [toolCall("tool-1", "project_map", streamed)];

    const calls = acc.filterValidToolCalls();
    expect(calls[0]?.function.arguments).toBe(streamed);
  });

  it("preserves pretty-printed streamed create args byte-for-byte", () => {
    const acc = new StreamAccumulator();
    const streamed = '{\n  "path": "game.html",\n  "content": "<html></html>"\n}';
    acc.toolCalls = [toolCall("c1", "workspace_create", streamed)];
    expect(acc.filterValidToolCalls()[0]?.function.arguments).toBe(streamed);
  });

  it("collapses duplicate calls with different ids but identical name+args", () => {
    const acc = new StreamAccumulator();
    acc.toolCalls = [
      toolCall("a", "create_artifact", '{"content":"<html></html>","path":"deck"}'),
      toolCall("b", "create_artifact", '{"content":"<html></html>","path":"deck"}')
    ];

    const calls = acc.filterValidToolCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.id).toBe("a");
  });
});

describe("dedupeToolCallsBySignature", () => {
  it("drops exact duplicates regardless of id, keeping the first", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "shell_exec", '{"command":"ls"}'),
      toolCall("x2", "shell_exec", '{"command":"ls"}')
    ]);
    expect(calls.map((c) => c.id)).toEqual(["x1"]);
  });

  it("treats argument key order as identical", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "create_artifact", '{"path":"deck","content":"hi"}'),
      toolCall("x2", "create_artifact", '{"content":"hi","path":"deck"}')
    ]);
    expect(calls).toHaveLength(1);
  });

  it("preserves same-tool calls with different arguments (parallel work)", () => {
    const calls = dedupeToolCallsBySignature([
      toolCall("x1", "workspace_read", '{"path":"a.ts"}'),
      toolCall("x2", "workspace_read", '{"path":"b.ts"}')
    ]);
    expect(calls.map((c) => c.id)).toEqual(["x1", "x2"]);
  });
});

describe("StreamAccumulator provider continuation", () => {
  it("appends continuation segments in order and hands them off once", () => {
    const acc = new StreamAccumulator();
    const segment = (id: string) => ({
      wire: "anthropic-messages" as const,
      origin: "o",
      items: [{ type: "thinking", signature: id }]
    });
    acc.append({ choices: [{ index: 0, delta: { continuation: [segment("a")] } }] });
    acc.append({ choices: [{ index: 0, delta: { content: "x" } }] });
    acc.append({ choices: [{ index: 0, delta: { continuation: [segment("b")] } }] });
    expect(acc.takeContinuation()).toEqual([
      {
        wire: "anthropic-messages",
        origin: "o",
        items: [
          { type: "thinking", signature: "a" },
          { type: "thinking", signature: "b" }
        ]
      }
    ]);
    expect(acc.takeContinuation()).toBeUndefined();
  });

  it("clears continuation on reset", () => {
    const acc = new StreamAccumulator();
    acc.append({
      choices: [
        {
          index: 0,
          delta: { continuation: [{ wire: "openai-responses", origin: "o", items: [{}] }] }
        }
      ]
    });
    acc.reset();
    expect(acc.continuation).toBeUndefined();
  });
});

describe("StreamAccumulator reasoning fidelity", () => {
  it("keeps a long chain verbatim (providers replay it — DeepSeek thinking + tools)", () => {
    const acc = new StreamAccumulator();
    const piece = "x".repeat(1_000);
    for (let i = 0; i < 200; i += 1) {
      acc.append({ choices: [{ index: 0, delta: { reasoning_content: `${i}:${piece}` } }] });
    }
    expect(acc.reasoningContent.startsWith("0:")).toBe(true);
    expect(acc.reasoningSize).toBeGreaterThan(200_000);
  });
});

describe("StreamAccumulator incremental reasoning reads", () => {
  function reason(acc: StreamAccumulator, text: string): void {
    acc.append({ choices: [{ index: 0, delta: { reasoning_content: text } }] } as never);
  }

  it("returns only text appended since an absolute offset", () => {
    const acc = new StreamAccumulator();
    reason(acc, "alpha ");
    reason(acc, "beta ");
    expect(acc.reasoningAppendedChars).toBe(11);
    expect(acc.reasoningSince(0)).toBe("alpha beta ");
    expect(acc.reasoningSince(3)).toBe("ha beta ");
    expect(acc.reasoningSince(6)).toBe("beta ");
    expect(acc.reasoningSince(11)).toBe("");
    reason(acc, "gamma");
    expect(acc.reasoningSince(11)).toBe("gamma");
  });

  it("keeps the joined view in sync across appends and body replacement", () => {
    const acc = new StreamAccumulator();
    reason(acc, "one ");
    expect(acc.reasoningContent).toBe("one ");
    reason(acc, "two ");
    reason(acc, "three");
    expect(acc.reasoningContent).toBe("one two three");
    acc.reset();
    expect(acc.reasoningContent).toBe("");
    expect(acc.reasoningAppendedChars).toBe(0);
    reason(acc, "fresh");
    expect(acc.reasoningContent).toBe("fresh");
  });

  it("keeps the joined view exact while the cap drops head chunks", () => {
    const acc = new StreamAccumulator();
    // 4 MiB cap: 460 × ~10 kB forces head drops.
    const piece = "y".repeat(10_000);
    const chunks: string[] = [];
    for (let i = 0; i < 460; i += 1) {
      const chunk = `${i}:${piece}`;
      chunks.push(chunk);
      reason(acc, chunk);
      if (i % 37 === 0) {
        const expected = chunks.join("");
        expect(acc.reasoningContent).toBe(expected.slice(expected.length - acc.reasoningSize));
      }
    }
    const all = chunks.join("");
    expect(acc.reasoningContent).toBe(all.slice(all.length - acc.reasoningSize));
    expect(acc.reasoningAppendedChars).toBe(all.length);
    expect(acc.reasoningSize).toBeLessThan(all.length);
  });
});

describe("StreamAccumulator malformed in-band calls", () => {
  function accWith(content: string): StreamAccumulator {
    const acc = new StreamAccumulator();
    acc.append({ choices: [{ index: 0, delta: { content } }] });
    return acc;
  }

  it("runs a broken JSON block the shared repair can fix", () => {
    const acc = accWith(
      '<tool_call>\n{"name":"workspace_read","arguments":{"path":"a.ts",}}\n</tool_call>'
    );
    const calls = acc.extractInbandToolCalls("hermes");
    expect(calls.map((call) => [call.function.name, JSON.parse(call.function.arguments)])).toEqual([
      ["workspace_read", { path: "a.ts" }]
    ]);
    expect(acc.toolCalls).toHaveLength(0);
    expect(acc.content).toBe("");
  });

  it("turns one block holding two function elements into two calls", () => {
    const acc = accWith(
      "<tool_call>\n<function=web_fetch>\n<parameter=url>\nhttps://example.test/a\n</parameter>\n</function>\n<function=web_fetch>\n<parameter=url>\nhttps://example.test/b\n</parameter>\n</function>\n</tool_call>"
    );
    const calls = acc.extractInbandToolCalls("qwen_xml");
    expect(calls.map((call) => JSON.parse(call.function.arguments))).toEqual([
      { url: "https://example.test/a" },
      { url: "https://example.test/b" }
    ]);
    expect(new Set(calls.map((call) => call.id)).size).toBe(2);
    expect(acc.content).toBe("");
  });

  it("books an unrepairable attempt as a raw call and strips it from the answer", () => {
    const acc = accWith(
      'Ich erstelle das Dashboard.\n<tool_call>\n{"name":"create_spreadsheet","arguments":{"title": x y z}}\n</tool_call>'
    );
    // A cut call is never completed by repair, however repairable it looks.
    const cut = accWith('<tool_call>\n{"name":"create_spreadsheet","arguments":{"title":"Lizenz');
    expect(cut.extractInbandToolCalls("hermes")).toEqual([]);
    expect(cut.toolCalls.map((call) => call.function.name)).toEqual(["create_spreadsheet"]);
    expect(cut.content).toBe("");

    acc.extractInbandToolCalls("hermes");
    expect(acc.content).toBe("Ich erstelle das Dashboard.");
  });

  it("books a leaked malformed block in native mode the same way", () => {
    const acc = accWith('<tool_call>\n{"name":"create_spreadsheet","arguments":{"a":');
    expect(acc.extractXmlToolCalls()).toEqual([]);
    expect(acc.toolCalls.map((call) => call.function.name)).toEqual(["create_spreadsheet"]);
    expect(acc.content).toBe("");
  });

  it("treats a broken block in reasoning as the attempt only when nothing was said", () => {
    const silent = new StreamAccumulator();
    silent.append({
      choices: [
        {
          index: 0,
          delta: {
            reasoning_content: 'Plan.\n<tool_call>\n{"name":"workspace_read","arguments":{"path":"a'
          }
        }
      ]
    });
    expect(silent.extractInbandToolCalls("hermes")).toEqual([]);
    expect(silent.toolCalls).toHaveLength(1);

    const answered = new StreamAccumulator();
    answered.append({
      choices: [
        {
          index: 0,
          delta: {
            reasoning_content: 'Draft <tool_call>{"name":"workspace_read","arguments":{"path":"a'
          }
        }
      ]
    });
    answered.append({ choices: [{ index: 0, delta: { content: "Hier ist die Antwort." } }] });
    expect(answered.extractInbandToolCalls("hermes")).toEqual([]);
    expect(answered.toolCalls).toHaveLength(0);
  });
});

describe("StreamAccumulator cut tool call (finish_reason length)", () => {
  function nativeCall(index: number, id: string, name: string, args: string) {
    return {
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [{ index, id, type: "function", function: { name, arguments: args } }]
          } as never,
          finish_reason: null
        }
      ]
    };
  }
  const LENGTH = { choices: [{ index: 0, delta: {}, finish_reason: "length" as const }] };

  it("names the last call whose streamed arguments never closed (the 2026-10-06 create_document)", () => {
    const acc = new StreamAccumulator();
    acc.append(
      nativeCall(0, "c1", "create_document", '{"title":"Hausarbeit","theme":{"font":"Helvetica"}')
    );
    acc.append(LENGTH);
    expect(acc.cutToolCall()?.id).toBe("c1");
    // Repair would close it — that is exactly what must not decide here.
    expect(acc.filterValidToolCalls().map((call) => call.id)).toEqual(["c1"]);
  });

  it("is empty without a length cut, and for a last call that closed before it", () => {
    const open = new StreamAccumulator();
    open.append(nativeCall(0, "c1", "create_document", '{"title":"x"'));
    expect(open.cutToolCall()).toBeUndefined();

    const closed = new StreamAccumulator();
    closed.append(nativeCall(0, "c1", "create_document", '{"title":"x","blocks":[]}'));
    closed.append(LENGTH);
    expect(closed.cutToolCall()).toBeUndefined();
  });

  it("only the last streamed call can be open", () => {
    const acc = new StreamAccumulator();
    // A repairable slip in an earlier call (trailing comma) is not a cut.
    acc.append(nativeCall(0, "c1", "workspace_read", '{"path":"a.ts",}'));
    acc.append(nativeCall(1, "c2", "create_document", '{"title":"x","blocks":[]}'));
    acc.append(LENGTH);
    expect(acc.cutToolCall()).toBeUndefined();

    acc.append(nativeCall(2, "c3", "web_search", '{"queries":["a'));
    expect(acc.cutToolCall()?.id).toBe("c3");
  });

  it("names an in-band block that never terminated, and resets per turn", () => {
    const acc = new StreamAccumulator();
    acc.append({
      choices: [
        {
          index: 0,
          delta: { content: '<tool_call>\n{"name":"create_document","arguments":{"title":"x"' }
        }
      ]
    });
    acc.append(LENGTH);
    expect(acc.extractInbandToolCalls("hermes")).toEqual([]);
    expect(acc.cutToolCall()?.function.name).toBe("create_document");
    acc.reset();
    expect(acc.cutToolCall()).toBeUndefined();
  });

  it("a server runaway cut leaves the call open without counting as the output limit", () => {
    const acc = new StreamAccumulator();
    acc.append(nativeCall(0, "c1", "workspace_create", '{"path":"a.html","content":"<tr>'));
    acc.append({
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: "length",
          stop_reason: "runaway: tool call repeated a 64-token window 8 times"
        }
      ]
    });
    expect(acc.isTruncated).toBe(false);
    expect(acc.serverRunaway).toBe("tool call repeated a 64-token window 8 times");
    expect(acc.cutToolCall()?.id).toBe("c1");
    acc.reset();
    expect(acc.serverRunaway).toBeUndefined();
  });
});

describe("StreamAccumulator tool-call delta assembly", () => {
  type Delta = {
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  };
  const chunk = (...calls: Delta[]) => ({
    choices: [{ index: 0, delta: { tool_calls: calls } }]
  });

  it("keeps one call when the provider starts its tool indexes at 1", () => {
    const acc = new StreamAccumulator();
    acc.append(chunk({ index: 1, id: "c1", function: { name: "read_file", arguments: "" } }));
    acc.append(chunk({ index: 1, function: { arguments: '{"path":' } }));
    acc.append(chunk({ index: 1, function: { arguments: '"a.ts"}' } }));
    expect(acc.toolCalls).toEqual([toolCall("c1", "read_file", '{"path":"a.ts"}')]);
  });

  it("splits parallel calls that all arrive with index 0 and distinct ids", () => {
    const acc = new StreamAccumulator();
    acc.append(chunk({ index: 0, id: "a", function: { name: "read_file", arguments: '{"p":' } }));
    acc.append(chunk({ index: 0, function: { arguments: "1}" } }));
    acc.append(
      chunk({ index: 0, id: "b", function: { name: "web_search", arguments: '{"q":2}' } })
    );
    expect(acc.toolCalls).toEqual([
      toolCall("a", "read_file", '{"p":1}'),
      toolCall("b", "web_search", '{"q":2}')
    ]);
  });

  it("still merges interleaved fragments of calls on distinct indexes", () => {
    const acc = new StreamAccumulator();
    acc.append(chunk({ index: 0, id: "a", function: { name: "read_file", arguments: "" } }));
    acc.append(chunk({ index: 1, id: "b", function: { name: "web_search", arguments: "" } }));
    acc.append(chunk({ index: 0, function: { arguments: '{"p":1}' } }));
    acc.append(chunk({ index: 1, function: { arguments: '{"q":2}' } }));
    expect(acc.toolCalls).toEqual([
      toolCall("a", "read_file", '{"p":1}'),
      toolCall("b", "web_search", '{"q":2}')
    ]);
  });

  it("a repeated id or a late id does not split a call", () => {
    const acc = new StreamAccumulator();
    acc.append(chunk({ index: 0, function: { name: "read_file", arguments: '{"p":' } }));
    acc.append(chunk({ index: 0, id: "late", function: { arguments: "1}" } }));
    acc.append(chunk({ index: 0, id: "late", function: { arguments: "" } }));
    expect(acc.toolCalls).toEqual([toolCall("late", "read_file", '{"p":1}')]);
  });

  it("reset forgets the provider indexes", () => {
    const acc = new StreamAccumulator();
    acc.append(chunk({ index: 0, id: "a", function: { name: "read_file", arguments: "{}" } }));
    acc.reset();
    acc.append(chunk({ index: 0, id: "b", function: { name: "web_search", arguments: "{}" } }));
    expect(acc.toolCalls).toEqual([toolCall("b", "web_search", "{}")]);
  });
});
