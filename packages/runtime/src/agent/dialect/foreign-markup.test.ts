import { describe, expect, it } from "vitest";

import {
  gemmaArgumentsToJson,
  hasForeignToolCallMarkup,
  normalizeForeignThinkingMarkup,
  normalizeForeignToolMarkup,
  stripForeignToolCallMarkup
} from "./foreign-markup.js";

describe("foreign markup normalization", () => {
  it("rewrites the pre-v11 Mistral call array into Hermes calls", () => {
    const out = normalizeForeignToolMarkup(
      '[TOOL_CALLS][{"name":"a","arguments":{"x":1}},{"name":"b","arguments":{}}]'
    );
    expect(out).toBe(
      '<tool_call>{"name":"a","arguments":{"x":1}}</tool_call><tool_call>{"name":"b","arguments":{}}</tool_call>'
    );
  });

  it("leaves prose that merely mentions a marker untouched", () => {
    const text = "The [TOOL_CALLS] token starts a Mistral call.";
    expect(normalizeForeignToolMarkup(text)).toBe(text);
    expect(normalizeForeignToolMarkup("plain answer")).toBe("plain answer");
  });

  it("keeps quotes inside Gemma 4 strings intact", () => {
    expect(JSON.parse(gemmaArgumentsToJson('{q:<|"|>say "hi"<|"|>,n:2}'))).toEqual({
      q: 'say "hi"',
      n: 2
    });
  });

  it.each([
    ["colons and commas", '{q:<|"|>a, b: c<|"|>,n:2}', { q: "a, b: c", n: 2 }],
    ["braces", '{code:<|"|>if (x) { y: 1 }<|"|>}', { code: "if (x) { y: 1 }" }],
    ["a backslash", '{p:<|"|>C:\\dir\\new<|"|>}', { p: "C:\\dir\\new" }],
    ["a newline", '{t:<|"|>one\ntwo<|"|>}', { t: "one\ntwo" }],
    ["an empty string", '{t:<|"|><|"|>,u:1}', { t: "", u: 1 }],
    ["a key-like word", '{t:<|"|>{k: 1, j:2}<|"|>}', { t: "{k: 1, j:2}" }],
    [
      "nested values",
      '{opts:{deep:<|"|>x: y<|"|>,list:[1,<|"|>a, b: c<|"|>,true,null]},n:-2.5}',
      { opts: { deep: "x: y", list: [1, "a, b: c", true, null] }, n: -2.5 }
    ]
  ])("keeps Gemma 4 strings with %s intact", (_name, source, expected) => {
    expect(JSON.parse(gemmaArgumentsToJson(source))).toEqual(expected);
  });

  it("is idempotent on canonical text", () => {
    const canonical = '<tool_call>{"name":"a","arguments":{}}</tool_call>';
    expect(normalizeForeignToolMarkup(canonical)).toBe(canonical);
    expect(normalizeForeignThinkingMarkup("<think>x</think>y")).toBe("<think>x</think>y");
  });

  it.each([
    [
      "Inkling",
      '<|message_model|>find<|content_invoke_tool_json|>{"name":"find","args":{"q":"a"}}',
      "<|end_message|>"
    ],
    [
      "Harmony",
      '<|channel|>commentary to=functions.find <|constrain|>json<|message|>{"q":"a"}',
      "<|call|>"
    ],
    ["Gemma 4", '<|tool_call>call:find{q:<|"|>a<|"|>}', "<tool_call|>"]
  ])("reads a %s call whose closing stop token the server consumed", (_name, call, stop) => {
    const withStop = normalizeForeignToolMarkup(call + stop);
    const atEnd = normalizeForeignToolMarkup(call);
    expect(atEnd).toContain("<tool_call>");
    expect(atEnd).toBe(withStop);
  });

  it("does not close an Inkling call early when prose follows it", () => {
    const out = normalizeForeignToolMarkup(
      '<|content_invoke_tool_json|>{"name":"f","arguments":{}}<|end_message|>done'
    );
    expect(out).toBe('<tool_call>{"name":"f","arguments":{}}</tool_call>done');
  });
});

describe("foreign tool-call markup: parse, detect, strip from one table", () => {
  const SAMPLES: Record<string, string> = {
    qwenXml: "<tool_call><function=read><parameter=path>a.ts</parameter></function></tool_call>",
    orphanFunction: "<function=read><parameter=path>a.ts</parameter></function>",
    hermes: '<tool_call>{"name":"read","arguments":{"path":"a.ts"}}</tool_call>',
    functioncall: '<functioncall>{"name":"read","arguments":{}}</functioncall>',
    dsml: '<｜DSML｜tool_calls><｜DSML｜invoke name="read"><｜DSML｜parameter name="path" string="true">a.ts</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜tool_calls>',
    dsmlAscii:
      '<|DSML|tool_calls><|DSML|invoke name="read"><|DSML|parameter name="path">a.ts</|DSML|parameter></|DSML|invoke></|DSML|tool_calls>',
    invoke: '<invoke name="read"><parameter name="path">a.ts</parameter></invoke>',
    minimax:
      '<minimax:tool_call><invoke name="read"><path>a.ts</path></invoke></minimax:tool_call>',
    kimiK3:
      '<|open|>call tool="read"<|sep|><|open|>argument key="path"<|sep|>a.ts<|close|>argument<|sep|><|close|>call<|sep|>',
    kimiK2:
      '<|tool_calls_section_begin|><|tool_call_begin|>functions.read:0<|tool_call_argument_begin|>{"path":"a.ts"}<|tool_call_end|><|tool_calls_section_end|>',
    harmony: 'to=functions.read <|channel|>commentary json<|message|>{"path":"a.ts"}<|call|>',
    gemma: '<|tool_call>call:read{path:<|"|>a.ts<|"|>}<tool_call|>',
    pythonTag: '<|python_tag|>{"name":"read","parameters":{"path":"a.ts"}}<|eom_id|>',
    mistral: '[TOOL_CALLS]read[ARGS]{"path":"a.ts"}',
    mistralArray: '[TOOL_CALLS][{"name":"read","arguments":{"path":"a.ts"}}]',
    hy: "<tool_calls:opensource><tool_call:opensource>read<tool_sep:opensource><arg_key:opensource>path</arg_key:opensource><arg_value:opensource>a.ts</arg_value:opensource></tool_call:opensource></tool_calls:opensource>",
    seed: "<seed:tool_call><function=read><parameter=path>a.ts</parameter></function></seed:tool_call>"
  };

  it.each(Object.entries(SAMPLES))(
    "%s is detected and hidden from display text",
    (_family, markup) => {
      const text = `Reading the file.\n${markup}`;
      expect(hasForeignToolCallMarkup(text)).toBe(true);
      expect(stripForeignToolCallMarkup(text).trim()).toBe("Reading the file.");
    }
  );

  it.each(Object.entries(SAMPLES))(
    "%s stays hidden while the call is still streaming",
    (_family, markup) => {
      const partial = `Reading the file.\n${markup.slice(0, Math.floor(markup.length * 0.7))}`;
      expect(stripForeignToolCallMarkup(partial).startsWith("Reading the file.")).toBe(true);
      expect(stripForeignToolCallMarkup(partial)).not.toContain("a.ts");
    }
  );

  it("leaves prose about a marker visible", () => {
    const text = "The [TOOL_CALLS] token starts a Mistral call.";
    expect(hasForeignToolCallMarkup(text)).toBe(false);
    expect(stripForeignToolCallMarkup(text)).toBe(text);
  });
});
