import { describe, expect, it } from "vitest";
import { prepareToolCallThroughAirlock } from "../airlock/tool-airlock.js";
import type { Dialect, InbandTool } from "./dialect-types.js";
import { inbandCallNotes } from "./inband-call-notes.js";
import { extractInbandCalls } from "./inband-extract.js";

/**
 * A model may write an opener that carries no value before the real one —
 * often the name of a tool — so the lazy close match reads
 * `{ <stray>: "<parameter=query>\n…" }`. The value belongs to the inner key.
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
    name: "workspace_create",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } }
    }
  }
];

function qwen(name: string, body: string): string {
  return `<tool_call>\n<function=${name}>\n${body}</function>\n</tool_call>`;
}

function xml(name: string, body: string): string {
  return `<invoke name="${name}">\n${body}</invoke>`;
}

function argsOf(dialect: Dialect, text: string) {
  const out = extractInbandCalls(text, dialect, TOOLS);
  expect(out.malformed).toEqual([]);
  expect(out.calls).toHaveLength(1);
  const call = out.calls[0]!;
  return { call, args: JSON.parse(call.function.arguments) as Record<string, unknown> };
}

describe("stray in-band parameter openers", () => {
  it("qwen_xml: re-keys the value to the inner parameter and notes the repair", () => {
    const { call, args } = argsOf(
      "qwen_xml",
      qwen(
        "web_fetch",
        "<parameter=web_search>\n<parameter=url>\nhttps://example.org/team\n</parameter>\n" +
          "<parameter=goal>\nWho runs the bakery\n</parameter>\n"
      )
    );
    expect(args).toEqual({ url: "https://example.org/team", goal: "Who runs the bakery" });
    expect(inbandCallNotes(call.id)).toEqual(["stray_parameter_open:web_search"]);
  });

  it("qwen_xml: follows several stray openers to the declared key", () => {
    const { args } = argsOf(
      "qwen_xml",
      qwen(
        "workspace_create",
        "<parameter=path>\nnotes.md\n</parameter>\n" +
          "<parameter=web_search>\n<parameter=body>\n<parameter=content>\n# Notes\n\nline two\n</parameter>\n"
      )
    );
    expect(args).toEqual({ path: "notes.md", content: "# Notes\n\nline two" });
  });

  it("qwen_xml: a declared string that starts with markup stays verbatim", () => {
    const content = "<parameter=demo>\nexample markup in a doc";
    const { call, args } = argsOf(
      "qwen_xml",
      qwen(
        "workspace_create",
        `<parameter=path>\ndoc.md\n</parameter>\n<parameter=content>\n${content}\n</parameter>\n`
      )
    );
    expect(args).toEqual({ path: "doc.md", content });
    expect(inbandCallNotes(call.id)).toEqual([]);
  });

  it("xml: re-keys the value to the inner parameter and notes the repair", () => {
    const { call, args } = argsOf(
      "xml",
      xml(
        "web_fetch",
        '<parameter name="web_search"><parameter name="url">https://example.org/menu</parameter>\n'
      )
    );
    expect(args).toEqual({ url: "https://example.org/menu" });
    expect(inbandCallNotes(call.id)).toEqual(["stray_parameter_open:web_search"]);
  });

  it("hands the repair to the airlock as a shape note", () => {
    const { call } = argsOf(
      "qwen_xml",
      qwen(
        "web_fetch",
        "<parameter=web_fetch>\n<parameter=url>\nhttps://example.org\n</parameter>\n"
      )
    );
    const prepared = prepareToolCallThroughAirlock(call, TOOLS[0]!.parameters, "enforce");
    expect(prepared.input.normalizations).toContain("stray_parameter_open:web_fetch");
  });
});
