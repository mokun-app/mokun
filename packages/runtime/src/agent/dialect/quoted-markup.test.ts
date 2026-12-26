import { describe, expect, it } from "vitest";

import { stripXmlToolCallMarkup } from "../presentation/formatters/xml-tool-markup.js";
import { StreamAccumulator } from "./stream-accumulator.js";
import { getDialectDefinition } from "./dialect-registry.js";
import type { Dialect } from "./dialect-types.js";
import { normalizeForeignThinkingMarkup } from "./foreign-markup.js";
import { outsideQuotes } from "./quoted-markup.js";

const FORMS = [
  {
    form: "JSON tool_call",
    call: '<tool_call>{"name":"run_shell","arguments":{"command":"echo demo"}}</tool_call>'
  },
  {
    form: "invoke element",
    call: '<invoke name="run_shell"><parameter name="command">echo demo</parameter></invoke>'
  },
  {
    form: "function element",
    call: "<function=run_shell><parameter=command>echo demo</parameter></function>"
  },
  {
    form: "ReAct block",
    call: '[tools]\n---\naction: run_shell\naction_input: {"command":"echo demo"}\n---\n[/tools]'
  },
  {
    form: "DSML invoke",
    call: '<｜DSML｜invoke name="run_shell"><｜DSML｜parameter name="command">echo demo</｜DSML｜parameter></｜DSML｜invoke>'
  }
];

const fenced = (body: string) => "```xml\n" + body + "\n```";

/** What the loop does with a turn that carries no native calls. */
function extract(content: string) {
  const acc = new StreamAccumulator();
  acc.content = content;
  const xml = acc.extractXmlToolCalls();
  const calls = xml.length > 0 ? xml : acc.extractReactTextToolCalls();
  return { names: calls.map((call) => call.function.name), content: acc.content };
}

describe.each(FORMS)("quoted markup, $form", ({ call }) => {
  const quoted = [
    ["a fence with prose around it", `An example:\n\n${fenced(call)}\n\nNothing runs.`],
    ["a fence that ends the answer", `The format is:\n${fenced(call)}`],
    ["a fence still open", `The format is:\n\`\`\`\n${call}`],
    ["a fence in a list item", `1. Send this:\n\n    ${fenced(call)}\n\n2. Read the reply.`]
  ];
  if (!call.includes("\n")) {
    quoted.push(["inline code", `The file holds \`${call}\` as a sample.`]);
    quoted.push(["inline code alone", `\`${call}\``]);
  }

  it.each(quoted)("is text in %s", (_where, answer) => {
    expect(extract(answer)).toEqual({ names: [], content: answer });
    expect(stripXmlToolCallMarkup(answer)).toBe(answer);
  });

  it("runs when written bare after prose", () => {
    const result = extract(`Running it now.\n${call}`);
    expect(result).toEqual({ names: ["run_shell"], content: "Running it now." });
  });

  it("runs when a fence is the whole message", () => {
    expect(extract(fenced(call)).names).toEqual(["run_shell"]);
  });

  it("keeps a quoted example beside a real call", () => {
    const answer = `The shape:\n${fenced(call)}\nNow for real:\n${call}`;
    const result = extract(answer);
    expect(result.names).toEqual(["run_shell"]);
    expect(result.content).toBe(`The shape:\n${fenced(call)}\nNow for real:`);
  });
});

describe("quoted markup", () => {
  it("is not created by a fence inside a call's arguments", () => {
    const answer = [
      "<function=workspace_create>",
      "<parameter=content>",
      "```",
      "unclosed sample",
      "</parameter>",
      "</function>",
      "<function=workspace_read>",
      "<parameter=path>a.md</parameter>",
      "</function>"
    ].join("\n");
    expect(extract(answer).names).toEqual(["workspace_create", "workspace_read"]);
  });

  it("applies to the dialect path", () => {
    const answer = `Hermes calls look like this:\n${fenced(FORMS[0]!.call)}`;
    const acc = new StreamAccumulator();
    acc.content = answer;
    expect(acc.extractInbandToolCalls("hermes")).toEqual([]);
    expect(acc.content).toBe(answer);
  });

  it("leaves reasoning that only mentions a tag", () => {
    const acc = new StreamAccumulator();
    acc.append({
      choices: [{ index: 0, delta: { reasoning_content: "Explain the `<tool_call>` tag." } }]
    });
    acc.extractXmlToolCalls();
    expect(acc.reasoningContent).toBe("Explain the `<tool_call>` tag.");
  });

  it.each([
    'Pass it like this:\n\n```xml\n<parameter name="port" value="8080"/>\n```\n\nThen restart.',
    "The JSP tag `<invoke>` calls a method. Here is the rest.",
    "TypeScript: `const cb: Array<Function> = [];` then call each one.",
    "Use `<tool_call>` tags for Hermes models. The rest matters.",
    'Config:\n```toml\n[tools]\nnode = "22"\n```\nRun the install afterwards.',
    '```toml\n[tools]\nnode = "22"\n```',
    "```html\n<channel>\n<title>Feed</title>\n</channel>\n```",
    "Send `<message>hi</message>` to the queue, or `[TOOL_CALLS]`:\n~~~\n<|python_tag|>\n~~~",
    '```xml\n<parameter name="port" value="8080"/>\n```',
    "While streaming: the `<invoke"
  ])("survives the display pass byte for byte: %s", (answer) => {
    expect(stripXmlToolCallMarkup(answer)).toBe(answer);
  });

  it.each([
    "Mistral marks reasoning with `[THINK]` and `[/THINK]`.",
    "Delimiters:\n```\n<seed:think>\nplan\n</seed:think>\n[THINK]plan[/THINK]\n```\nDone."
  ])("keeps quoted thinking delimiters as written: %s", (answer) => {
    expect(outsideQuotes(answer, normalizeForeignThinkingMarkup)).toBe(answer);
  });

  it("lets a channel marker end a fence left open in the thought channel", () => {
    expect(stripXmlToolCallMarkup("<|channel|>thought\n```\ndraft\n<|channel|>final\nDone.")).toBe(
      "Done."
    );
  });
});

/** A file body with inline code, a closed fence and one left open. */
const FILE = "Run `x` first.\n```js\nconst a = 1;\n```\nThen:\n```\nopen";
const JSON_ARGS = JSON.stringify({ content: FILE });
const TOOL = {
  name: "workspace_create",
  parameters: { type: "object", properties: { content: { type: "string" } } }
};
/** A new dialect fails to compile here until it is listed, and then must pass. */
const DIALECTS: Record<Dialect, true> = { hermes: true, glm: true, xml: true, qwen_xml: true };

function argumentOf(content: string, dialect?: Dialect): unknown {
  const acc = new StreamAccumulator();
  acc.inbandTools = [TOOL];
  acc.content = `Writing it.\n${content}`;
  let calls = dialect ? acc.extractInbandToolCalls(dialect) : acc.extractXmlToolCalls();
  if (calls.length === 0 && !dialect) calls = acc.extractReactTextToolCalls();
  expect(calls.map((call) => call.function.name)).toEqual(["workspace_create"]);
  return (JSON.parse(calls[0]!.function.arguments) as { content?: unknown }).content;
}

const FENCED = "# Title\n\n```sh\nnpm i `pkg`\n```\nend";
const UNCOVERED = (body: string): Array<[string, string]> => {
  const json = JSON.stringify({ name: "workspace_create", arguments: { content: body } });
  const param = `<parameter=content>\n${body}\n</parameter>`;
  const attr = `<parameter name="content">${body}</parameter>`;
  return [
    ["prose before parameter", `<function=workspace_create>\nok\n${param}\n</function>`],
    [
      "backticked prose before parameter",
      `<function=workspace_create>\n\`ok\`\n${param}\n</function>`
    ],
    [
      "prose before the element",
      `<tool_call>\nwrite it\n<function=workspace_create>\n${param}\n</function>\n</tool_call>`
    ],
    ["prose inside invoke", `<invoke name="workspace_create">\nwriting\n${attr}</invoke>`],
    ["backticked prose inside invoke", `<invoke name="workspace_create">\n\`a\`\n${attr}</invoke>`],
    ["extra invoke attribute", `<invoke name="workspace_create" id="1">\n${attr}</invoke>`],
    ["prose before the JSON", `<tool_call>\nwrite\n${json}\n</tool_call>`],
    ["backticked prose before the JSON", `<tool_call>\n\`w\`\n${json}\n</tool_call>`],
    [
      "prose before action",
      `[tools]\nI will\naction: workspace_create\naction_input: ${JSON.stringify({ content: body })}\n[/tools]`
    ]
  ];
};
const HIDDEN = /[\uE000\uE001\uFDD0-\uFDD2]/;

describe("values a call takes from code", () => {
  const cases = UNCOVERED(FENCED);

  it.each(cases)("are byte-identical with %s", (_shape, call) => {
    expect(argumentOf(call)).toBe(FENCED);
  });

  it.each(cases)("leave no mask character behind with %s", (_shape, call) => {
    const acc = new StreamAccumulator();
    acc.inbandTools = [TOOL];
    acc.content = call;
    const calls = acc.extractXmlToolCalls();
    const all = [...calls, ...acc.extractReactTextToolCalls(), ...acc.toolCalls];
    expect(JSON.stringify([all, acc.content, [...acc.bookedMalformed]])).not.toMatch(HIDDEN);
  });

  it.each(Object.keys(DIALECTS) as Dialect[])(
    "are restored by the %s dialect scanner",
    (dialect) => {
      for (const [, call] of UNCOVERED(FENCED)) {
        const acc = new StreamAccumulator();
        acc.inbandTools = [TOOL];
        acc.content = call;
        const calls = acc.extractInbandToolCalls(dialect);
        expect(JSON.stringify([calls, acc.content, [...acc.bookedMalformed]])).not.toMatch(HIDDEN);
      }
    }
  );

  it("are restored from reasoning", () => {
    const acc = new StreamAccumulator();
    const call = UNCOVERED(FENCED).at(-1)![1];
    acc.append({ choices: [{ index: 0, delta: { reasoning_content: call } }] });
    const [first] = acc.extractReactTextToolCalls();
    expect(JSON.parse(first!.function.arguments)).toEqual({ content: FENCED });
  });

  it.each(["see </tool_call> here\n```sh\nls\n```\n```\nopen"])(
    "survive a wrapper closer inside the value",
    (body) => {
      const call = `<tool_call>\n<function=workspace_create>\n<parameter=content>\n${body}\n</parameter>\n</function>\n</tool_call>`;
      expect(argumentOf(call)).toBe(body);
    }
  );
});

describe("code inside a bare call's arguments", () => {
  it.each(Object.keys(DIALECTS) as Dialect[])("stays intact in the %s dialect", (dialect) => {
    const call = getDialectDefinition(dialect).renderToolCall(
      "workspace_create",
      { content: FILE },
      [TOOL]
    );
    expect(argumentOf(call, dialect)).toBe(FILE);
    expect(argumentOf(call)).toBe(FILE);
  });

  const dsml = (body: string) => `<｜DSML｜invoke name="workspace_create">${body}</｜DSML｜invoke>`;
  const element = `<parameter name="content">${FILE}</parameter>`;
  it.each([
    [
      "functioncall",
      `<functioncall>{"name":"workspace_create","arguments":${JSON_ARGS}}</functioncall>`
    ],
    [
      "bare function",
      `<function=workspace_create><parameter=content>${FILE}</parameter></function>`
    ],
    [
      "wrapped invoke",
      `<tool_call><invoke name="workspace_create">${element}</invoke></tool_call>`
    ],
    ["DSML", dsml(`<｜DSML｜parameter name="content" string="true">${FILE}</｜DSML｜parameter>`)],
    [
      "Kimi K3",
      `<|open|>call tool="workspace_create"<|sep|><|open|>argument key="content"<|sep|>${FILE}<|close|>argument<|sep|><|close|>call<|sep|>`
    ],
    [
      "Kimi K2",
      `<|tool_call_begin|>functions.workspace_create:0<|tool_call_argument_begin|>${JSON_ARGS}<|tool_call_end|>`
    ],
    [
      "Harmony",
      `<|channel|>commentary to=functions.workspace_create <|message|>${JSON_ARGS}<|call|>`
    ],
    ["Gemma 4", `<|tool_call>call:workspace_create{content:<|"|>${FILE}<|"|>}<tool_call|>`],
    [
      "Inkling",
      `<|content_invoke_tool_json|>{"name":"workspace_create","arguments":${JSON_ARGS}}<|end_message|>`
    ],
    ["python tag", `<|python_tag|>{"name":"workspace_create","arguments":${JSON_ARGS}}<|eom_id|>`],
    ["Mistral", `[TOOL_CALLS]workspace_create[ARGS]${JSON_ARGS}`],
    [
      "MiniMax",
      `<minimax:tool_call><invoke name="workspace_create">${element}</invoke></minimax:tool_call>`
    ],
    [
      "Hy",
      `<tool_call:opensource>workspace_create<tool_sep:opensource><arg_key:opensource>content</arg_key:opensource><arg_value:opensource>${FILE}</arg_value:opensource></tool_call:opensource>`
    ],
    [
      "Seed-OSS",
      `<seed:tool_call><function=workspace_create><parameter=content>${FILE}</parameter></function></seed:tool_call>`
    ],
    ["ReAct", `[tools]\n---\naction: workspace_create\naction_input: ${JSON_ARGS}\n---\n[/tools]`]
  ])("stays intact in the %s form", (_family, call) => {
    expect(argumentOf(call)).toBe(FILE);
  });

  it("stays intact in a Hermes block whose JSON body is fenced", () => {
    const call = `<tool_call>\n\`\`\`json\n{"name":"workspace_create","arguments":${JSON_ARGS}}\n\`\`\`\n</tool_call>`;
    expect(argumentOf(call)).toBe(FILE);
  });
});

describe("quoted markup after imperfect text", () => {
  const example =
    '```xml\n<tool_call>{"name":"run_shell","arguments":{"command":"echo demo"}}</tool_call>\n```';

  it("keeps a later example quoted when a call never closes its function", () => {
    const broken =
      "<tool_call>\n<function=workspace_read>\n<parameter=path>\na.md\n</parameter>\n</tool_call>";
    const result = extract(`${broken}\nThe shape is:\n${example}\nDone.`);
    expect(result.names).not.toContain("run_shell");
    expect(result.content).toContain(example);
  });

  it.each(["\uFDD0", "\uFDD1", "\uFDD2"])(
    "keeps an example quoted beside a stray noncharacter %j",
    (stray) => {
      const answer = `Odd ${stray} byte.\n${example}\nDone.`;
      expect(extract(answer)).toEqual({ names: [], content: answer });
      expect(stripXmlToolCallMarkup(answer)).toBe(answer.replace(stray, "\uFFFD"));
    }
  );
});
