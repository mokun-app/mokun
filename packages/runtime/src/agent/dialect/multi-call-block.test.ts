import { describe, expect, it } from "vitest";
import type { InbandTool } from "./dialect-types.js";
import { inbandCallNotes } from "./inband-call-notes.js";
import { extractInbandCalls, extractLeakedInbandCalls } from "./inband-extract.js";

/**
 * A model that means two parallel calls may write them inside ONE
 * `<tool_call>` pair. Each `<function=NAME>` element is a call; parameters left
 * after a closed element are a further call of the same function. A repeat
 * inside one element stays ambiguous and is refused.
 */
const TOOLS: InbandTool[] = [
  {
    name: "web_fetch",
    parameters: {
      type: "object",
      properties: { url: { type: "string" }, goal: { type: "string" } }
    }
  },
  {
    name: "web_search",
    parameters: { type: "object", properties: { query: { type: "string" } } }
  }
];

const A = "https://example.test/alpha";
const B = "https://example.test/beta";

function param(key: string, value: string): string {
  return `<parameter=${key}>\n${value}\n</parameter>\n`;
}

function element(name: string, ...params: string[]): string {
  return `<function=${name}>\n${params.join("")}</function>\n`;
}

function argsOf(call: { function: { arguments: string } }): unknown {
  return JSON.parse(call.function.arguments);
}

describe("several calls in one tool_call block", () => {
  it("reads two function elements as two calls with their own ids and raw text", () => {
    const text = `<tool_call>\n${element("web_fetch", param("url", A))}${element("web_search", param("query", "beta"))}</tool_call>`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.calls.map((call) => [call.function.name, argsOf(call)])).toEqual([
      ["web_fetch", { url: A }],
      ["web_search", { query: "beta" }]
    ]);
    expect(new Set(out.calls.map((call) => call.id)).size).toBe(2);
    expect(out.cleaned).toBe("");
  });

  it("reads a nested opener between two elements as the same two calls", () => {
    const text = `<tool_call>\n${element("web_fetch", param("url", A), param("goal", "one"))}<tool_call>\n${element("web_fetch", param("url", B), param("goal", "two"))}</tool_call>`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.calls.map(argsOf)).toEqual([
      { url: A, goal: "one" },
      { url: B, goal: "two" }
    ]);
  });

  it("reads parameters after a closed element as a further call and notes the repair", () => {
    const text = `<tool_call>\n<function=web_fetch>\n${param("url", A)}</function>\n${param("url", B)}${param("goal", "two")}</function>\n</tool_call>`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.calls.map((call) => [call.function.name, argsOf(call)])).toEqual([
      ["web_fetch", { url: A }],
      ["web_fetch", { url: B, goal: "two" }]
    ]);
    expect(inbandCallNotes(out.calls[0]!.id)).toEqual([]);
    expect(inbandCallNotes(out.calls[1]!.id)).toEqual([
      "parameters_after_function_close:web_fetch"
    ]);
  });

  it("runs the well-formed calls and reports a repeat inside one element", () => {
    const text = `<tool_call>\n${element("web_fetch", param("url", A))}${element("web_fetch", param("url", B), param("goal", "one"), param("goal", "two"))}</tool_call>`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.calls.map(argsOf)).toEqual([{ url: A }]);
    expect(out.malformed).toHaveLength(1);
    expect(out.malformed[0]).toMatchObject({
      name: "web_fetch",
      defect: { code: "repeated_parameter", tool: "web_fetch", parameter: "goal" }
    });
    expect(out.malformed[0]!.raw).toContain(B);
    expect(out.malformed[0]!.raw).not.toContain("<tool_call>");
  });

  it("still refuses a genuine repeat inside a single element", () => {
    const text = `<tool_call>\n${element("web_fetch", param("url", A), param("goal", "one"), param("goal", "two"))}</tool_call>`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.calls).toEqual([]);
    expect(out.malformed).toHaveLength(1);
    expect(out.malformed[0]!.defect).toMatchObject({
      code: "repeated_parameter",
      parameter: "goal"
    });
    expect(out.malformed[0]!.raw).toBe(text);
  });

  it("holds back a cut block whose last element never closed", () => {
    const cut = `<tool_call>\n${element("web_fetch", param("url", A))}<function=web_fetch>\n${param("url", B)}`;
    const out = extractInbandCalls(cut, "qwen_xml", TOOLS);
    expect(out.calls).toEqual([]);
    expect(out.malformed).toHaveLength(1);
    expect(out.malformed[0]).toMatchObject({ name: "web_fetch", unterminated: true });
  });

  it("runs an unterminated block once its last element closed", () => {
    const text = `<tool_call>\n${element("web_fetch", param("url", A))}${element("web_fetch", param("url", B))}`;
    const out = extractInbandCalls(text, "qwen_xml", TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.calls.map(argsOf)).toEqual([{ url: A }, { url: B }]);
  });

  it("splits the same way on the leaked-call path, around prose", () => {
    const text = `Ich lese beide.\n<tool_call>\n${element("web_fetch", param("url", A))}${element("web_fetch", param("url", B))}</tool_call>\nFertig.`;
    const out = extractLeakedInbandCalls(text, TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.calls.map(argsOf)).toEqual([{ url: A }, { url: B }]);
    expect(out.cleaned).toContain("Ich lese beide.");
    expect(out.cleaned).toContain("Fertig.");
  });

  it("keeps a quoted multi-call example in the prose", () => {
    const block = `<tool_call>\n${element("web_fetch", param("url", A), param("goal", "one"), param("goal", "two"))}</tool_call>`;
    const out = extractLeakedInbandCalls(`Beispiel: \`${block}\``, TOOLS);
    expect(out.malformed).toEqual([]);
    expect(out.cleaned).toContain(A);
  });
});
