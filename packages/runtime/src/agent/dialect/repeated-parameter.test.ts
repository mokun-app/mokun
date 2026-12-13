import { describe, expect, it } from "vitest";
import { prepareToolCallThroughAirlock } from "../airlock/tool-airlock.js";
import type { Dialect, InbandTool } from "./dialect-types.js";
import { inbandCallNotes } from "./inband-call-notes.js";
import { extractInbandCalls } from "./inband-extract.js";

/**
 * A model may write the same parameter twice in one call (the 2026-10-05 eval:
 * `<parameter=ops>` twice in one `edit_document`). An array parameter only
 * gains items, so its values concatenate and the repair is noted. A scalar
 * with a declared plural twin (`url` → `urls`) asked for several values. Any
 * other declared type is ambiguous and the block is malformed, so it is re-asked.
 * A repeat is never resolved by keeping the last value.
 */
const TOOLS: InbandTool[] = [
  {
    name: "edit_document",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        ops: { type: "array", items: { type: "object" } },
        dry_run: { type: "boolean" },
        limit: { type: ["number", "null"] }
      }
    }
  }
];

const OP_A = '[{"op":"replace_text","find":"bis Ende","replace":"bis Mitte"}]';
const OP_B = '[{"op":"replace_text","find":"alt","replace":"neu"}]';

function qwen(params: Array<[string, string]>): string {
  const body = params
    .map(([key, value]) => `<parameter=${key}>\n${value}\n</parameter>\n`)
    .join("");
  return `<tool_call>\n<function=edit_document>\n${body}</function>\n</tool_call>`;
}

function xml(params: Array<[string, string]>): string {
  const body = params
    .map(([key, value]) => `<parameter name="${key}">${value}</parameter>`)
    .join("\n");
  return `<invoke name="edit_document">\n${body}\n</invoke>`;
}

function glm(params: Array<[string, string]>): string {
  const body = params
    .map(([key, value]) => `<arg_key>${key}</arg_key>\n<arg_value>${value}</arg_value>`)
    .join("\n");
  return `<tool_call>edit_document\n${body}\n</tool_call>`;
}

function extract(dialect: Dialect, text: string) {
  return extractInbandCalls(text, dialect, TOOLS);
}

describe("repeated in-band parameters", () => {
  for (const [dialect, render] of [
    ["qwen_xml", qwen],
    ["glm", glm]
  ] as const) {
    it(`${dialect}: concatenates a repeated array parameter and notes the repair`, () => {
      const out = extract(
        dialect,
        render([
          ["path", "Vertrag.docx"],
          ["ops", OP_A],
          ["ops", OP_B]
        ])
      );
      expect(out.malformed).toEqual([]);
      expect(out.calls).toHaveLength(1);
      const call = out.calls[0]!;
      expect(JSON.parse(call.function.arguments)).toEqual({
        path: "Vertrag.docx",
        ops: [...JSON.parse(OP_A), ...JSON.parse(OP_B)]
      });
      expect(inbandCallNotes(call.id)).toEqual(["merge_repeated_parameter:ops"]);
    });

    it(`${dialect}: reports a repeated scalar parameter as malformed instead of keeping the last value`, () => {
      for (const params of [
        [
          ["path", "a.docx"],
          ["path", "b.docx"],
          ["ops", OP_A]
        ],
        [
          ["path", "a.docx"],
          ["ops", OP_A],
          ["dry_run", "true"],
          ["dry_run", "false"]
        ],
        [
          ["path", "a.docx"],
          ["ops", OP_A],
          ["limit", "1"],
          ["limit", "2"]
        ]
      ] as Array<Array<[string, string]>>) {
        const out = extract(dialect, render(params));
        expect(out.calls).toEqual([]);
        expect(out.malformed).toHaveLength(1);
        expect(out.malformed[0]!.name).toBe("edit_document");
      }
    });

    it(`${dialect}: carries the repeated parameter as a structured defect`, () => {
      const out = extract(
        dialect,
        render([
          ["path", "a.docx"],
          ["path", "b.docx"],
          ["ops", OP_A]
        ])
      );
      expect(out.malformed[0]!.defect).toEqual({
        code: "repeated_parameter",
        tool: "edit_document",
        parameter: "path"
      });
    });

    it(`${dialect}: a call without repeats carries no note`, () => {
      const out = extract(
        dialect,
        render([
          ["path", "a.docx"],
          ["ops", OP_A]
        ])
      );
      expect(out.calls).toHaveLength(1);
      expect(inbandCallNotes(out.calls[0]!.id)).toEqual([]);
    });
  }

  it("xml: repeated parameters stay this shape's array spelling, scalars become malformed", () => {
    const arrays = extract(
      "xml",
      xml([
        ["path", "a.docx"],
        ["ops", OP_A],
        ["ops", OP_B]
      ])
    );
    expect(arrays.malformed).toEqual([]);
    expect(JSON.parse(arrays.calls[0]!.function.arguments).ops).toEqual([
      ...JSON.parse(OP_A),
      ...JSON.parse(OP_B)
    ]);
    for (const params of [
      [
        ["path", "a.docx"],
        ["path", "b.docx"]
      ],
      [
        ["path", "a.docx"],
        ["limit", "1"],
        ["limit", "2"]
      ]
    ] as Array<Array<[string, string]>>) {
      const out = extract("xml", xml(params));
      expect(out.calls).toEqual([]);
      expect(out.malformed).toHaveLength(1);
      expect(out.malformed[0]!.defect).toMatchObject({
        code: "repeated_parameter",
        tool: "edit_document"
      });
    }
  });

  it("hands the dialect's repair to the airlock, so it is not silent", () => {
    const out = extract(
      "qwen_xml",
      qwen([
        ["path", "Vertrag.docx"],
        ["ops", OP_A],
        ["ops", OP_B]
      ])
    );
    const prepared = prepareToolCallThroughAirlock(out.calls[0]!, TOOLS[0]!.parameters, "enforce");
    expect(prepared.input.normalizations).toContain("merge_repeated_parameter:ops");
  });

  describe("a repeated scalar with a declared plural twin", () => {
    const FETCH: InbandTool[] = [
      {
        name: "web_fetch",
        parameters: {
          type: "object",
          properties: {
            url: { type: "string" },
            urls: { type: "array", items: { type: "string" } },
            goal: { type: "string" }
          }
        }
      }
    ];
    const A = "https://example.org/a";
    const B = "https://example.org/b";
    const C = "https://example.org/c";
    const qwenFetch = (params: Array<[string, string]>): string =>
      `<tool_call>\n<function=web_fetch>\n${params
        .map(([key, value]) => `<parameter=${key}>\n${value}\n</parameter>\n`)
        .join("")}</function>\n</tool_call>`;
    const glmFetch = (params: Array<[string, string]>): string =>
      `<tool_call>web_fetch\n${params
        .map(([key, value]) => `<arg_key>${key}</arg_key>\n<arg_value>${value}</arg_value>`)
        .join("\n")}\n</tool_call>`;

    for (const [dialect, render] of [
      ["qwen_xml", qwenFetch],
      ["glm", glmFetch]
    ] as const) {
      it(`${dialect}: runs every repeated value through the plural, once each`, () => {
        const out = extractInbandCalls(
          render([
            ["url", A],
            ["url", B],
            ["goal", "Preise"],
            ["url", C]
          ]),
          dialect,
          FETCH
        );
        expect(out.malformed).toEqual([]);
        expect(out.calls).toHaveLength(1);
        const prepared = prepareToolCallThroughAirlock(
          out.calls[0]!,
          FETCH[0]!.parameters,
          "enforce"
        );
        expect(JSON.parse(prepared.input.canonicalArguments ?? "{}")).toEqual({
          urls: [A, B, C],
          goal: "Preise"
        });
        expect(prepared.input.normalizations).toContain("merge_repeated_parameter:url");
      });

      it(`${dialect}: keeps a written plural beside the repeats`, () => {
        const out = extractInbandCalls(
          render([
            ["urls", JSON.stringify([C])],
            ["url", A],
            ["url", B]
          ]),
          dialect,
          FETCH
        );
        expect(out.calls).toHaveLength(1);
        const prepared = prepareToolCallThroughAirlock(
          out.calls[0]!,
          FETCH[0]!.parameters,
          "enforce"
        );
        const args = JSON.parse(prepared.input.canonicalArguments ?? "{}") as { urls: string[] };
        expect([...args.urls].sort()).toEqual([A, B, C]);
      });
    }

    it("still re-asks a repeated scalar whose tool declares no twin", () => {
      const out = extractInbandCalls(
        qwenFetch([
          ["url", A],
          ["goal", "x"],
          ["goal", "y"]
        ]),
        "qwen_xml",
        FETCH
      );
      expect(out.calls).toEqual([]);
      expect(out.malformed[0]!.defect).toMatchObject({
        code: "repeated_parameter",
        parameter: "goal"
      });
    });
  });
});
