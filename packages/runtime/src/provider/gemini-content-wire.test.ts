import { describe, expect, it } from "vitest";

import {
  GEMINI_SKIP_THOUGHT_SIGNATURE,
  GeminiPartsLayout,
  synthesizeGeminiCallId,
  toGeminiContents,
  toGeminiTools
} from "./gemini-content-wire.js";
import { buildGeminiRequest } from "./gemini-gateway.js";
import type { ProviderMessage } from "./openai-provider-types.js";

const ORIGIN = "https://generativelanguage.googleapis.com/v1beta|gemini-3-pro-preview";

describe("toGeminiContents", () => {
  it("lifts leading system rows into systemInstruction and folds later ones into the user turn", () => {
    const { systemInstruction, contents } = toGeminiContents([
      { role: "system", content: "Be brief." },
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "system", content: "[notice] budget low" },
      { role: "user", content: "next" }
    ]);
    expect(systemInstruction).toEqual({ parts: [{ text: "Be brief." }] });
    expect(contents[0]).toEqual({ role: "user", parts: [{ text: "hi" }] });
    expect(contents[1]).toEqual({ role: "model", parts: [{ text: "hello" }] });
    expect(contents[2]!.role).toBe("user");
    const folded = JSON.stringify(contents[2]);
    expect(folded).toContain("budget low");
    expect(folded).toContain("next");
    expect(contents).toHaveLength(3);
  });

  it("renders tool calls and results as functionCall / functionResponse parts", () => {
    const messages: ProviderMessage[] = [
      { role: "user", content: "read both" },
      {
        role: "assistant",
        content: null as unknown as string,
        tool_calls: [
          { id: "gcall_a", type: "function", function: { name: "read", arguments: '{"p":"a"}' } },
          { id: "native-7", type: "function", function: { name: "read", arguments: '{"p":"b"}' } }
        ]
      },
      { role: "tool", tool_call_id: "gcall_a", content: "A" },
      { role: "tool", tool_call_id: "native-7", content: "B" }
    ];
    const { contents } = toGeminiContents(messages);
    expect(contents[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: { name: "read", args: { p: "a" } },
          thoughtSignature: GEMINI_SKIP_THOUGHT_SIGNATURE
        },
        { functionCall: { name: "read", args: { p: "b" }, id: "native-7" } }
      ]
    });
    // Parallel responses share one content; synthesized ids never reach the wire.
    expect(contents[2]).toEqual({
      role: "user",
      parts: [
        { functionResponse: { name: "read", response: { output: "A" } } },
        { functionResponse: { name: "read", response: { output: "B" }, id: "native-7" } }
      ]
    });
  });

  it("applies the skip signature only to current-turn calls", () => {
    const call = (id: string) => ({
      id,
      type: "function" as const,
      function: { name: "ls", arguments: "{}" }
    });
    const { contents } = toGeminiContents([
      { role: "user", content: "one" },
      { role: "assistant", tool_calls: [call("gcall_1")] },
      { role: "tool", tool_call_id: "gcall_1", content: "x" },
      { role: "assistant", content: "done" },
      { role: "user", content: "two" },
      { role: "assistant", tool_calls: [call("gcall_2")] },
      { role: "tool", tool_call_id: "gcall_2", content: "y" }
    ]);
    expect(contents[1]!.parts[0]!.thoughtSignature).toBeUndefined();
    expect(contents[5]!.parts[0]!.thoughtSignature).toBe(GEMINI_SKIP_THOUGHT_SIGNATURE);
  });

  it("sends images as inlineData and remote URLs as fileData", () => {
    const { contents } = toGeminiContents([
      {
        role: "user",
        content: [
          { type: "text", text: "what is this" },
          { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0K" } },
          { type: "image_url", image_url: { url: "https://example.com/cat.webp" } }
        ]
      }
    ]);
    expect(contents[0]!.parts).toEqual([
      { text: "what is this" },
      { inlineData: { mimeType: "image/png", data: "iVBORw0K" } },
      { fileData: { mimeType: "image/webp", fileUri: "https://example.com/cat.webp" } }
    ]);
  });

  it("decodes a data URL without ;base64 instead of sending it as a file URI", () => {
    const { contents } = toGeminiContents([
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: "data:text/plain,hello%20there" } }]
      }
    ]);
    expect(contents[0]!.parts).toEqual([
      {
        inlineData: { mimeType: "text/plain", data: Buffer.from("hello there").toString("base64") }
      }
    ]);
  });

  it("replays the recorded part layout verbatim to the same origin only", () => {
    const layout = new GeminiPartsLayout();
    layout.text({ text: "Need ", thought: true });
    layout.text({ text: "files.", thought: true, thoughtSignature: "SIG_T" });
    layout.functionCall("gcall_x", "SIG_C");
    const continuation = layout.finish()!.map((segment) => ({ ...segment, origin: ORIGIN }));
    const assistant: ProviderMessage = {
      role: "assistant",
      reasoning_content: "Need files.",
      tool_calls: [{ id: "gcall_x", type: "function", function: { name: "ls", arguments: "{}" } }],
      continuation
    };
    const history: ProviderMessage[] = [
      { role: "user", content: "list" },
      assistant,
      { role: "tool", tool_call_id: "gcall_x", content: "a.ts" }
    ];
    const same = toGeminiContents(history, { origin: ORIGIN }).contents[1];
    expect(same).toEqual({
      role: "model",
      parts: [
        { text: "Need files.", thought: true, thoughtSignature: "SIG_T" },
        { functionCall: { name: "ls", args: {} }, thoughtSignature: "SIG_C" }
      ]
    });
    const other = toGeminiContents(history, { origin: "https://x/v1beta|gemini-2.5-pro" })
      .contents[1];
    expect(JSON.stringify(other)).not.toContain("SIG_");
    expect(JSON.stringify(other)).not.toContain('"continuation"');
  });
});

describe("GeminiPartsLayout", () => {
  it("records nothing when no part carried a signature", () => {
    const layout = new GeminiPartsLayout();
    layout.text({ text: "plain" });
    layout.functionCall("gcall_1", undefined);
    expect(layout.finish()).toBeUndefined();
  });

  it("closes a streamed part on its trailing empty signature chunk", () => {
    const layout = new GeminiPartsLayout();
    layout.text({ text: "Hel" });
    layout.text({ text: "lo" });
    layout.text({ text: "", thoughtSignature: "SIG" });
    layout.text({ text: " again" });
    expect(layout.finish()?.[0]?.items).toEqual([
      { text: "Hello", thoughtSignature: "SIG" },
      { text: " again" }
    ]);
  });
});

describe("synthesizeGeminiCallId", () => {
  it("is deterministic per response and position", () => {
    expect(synthesizeGeminiCallId("resp-1", 0)).toBe(synthesizeGeminiCallId("resp-1", 0));
    expect(synthesizeGeminiCallId("resp-1", 0)).not.toBe(synthesizeGeminiCallId("resp-1", 1));
    expect(synthesizeGeminiCallId("resp-1", 0)).toMatch(/^gcall_[0-9a-f]{24}$/);
  });
});

describe("buildGeminiRequest", () => {
  it("maps tools, tool_choice, generation config and thinking", () => {
    const body = buildGeminiRequest(
      {
        model: "gemini-3-pro-preview",
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "go" }
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "read",
              description: "Read a file",
              parameters: {
                type: "object",
                additionalProperties: false,
                properties: { path: { type: "string" } },
                required: ["path"]
              }
            }
          },
          { type: "function", function: { name: "noop", parameters: { type: "object" } } }
        ],
        tool_choice: "required",
        max_tokens: 4096,
        temperature: 1,
        reasoning_effort: "low",
        enable_thinking: true
      },
      ORIGIN
    );
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: "read",
            description: "Read a file",
            parameters: {
              type: "OBJECT",
              properties: { path: { type: "STRING" } },
              required: ["path"]
            }
          },
          { name: "noop" }
        ]
      }
    ]);
    expect(body.toolConfig).toEqual({ functionCallingConfig: { mode: "ANY" } });
    expect(body.generationConfig).toEqual({
      maxOutputTokens: 4096,
      temperature: 1,
      thinkingConfig: { includeThoughts: true, thinkingLevel: "low" }
    });
    expect(body.systemInstruction).toEqual({ parts: [{ text: "sys" }] });
    expect(JSON.stringify(body)).not.toMatch(/"model"|"messages"|reasoning_effort|max_tokens/);
  });

  it("omits tools when none are offered", () => {
    expect(toGeminiTools([])).toBeUndefined();
    const body = buildGeminiRequest(
      { model: "gemini-2.0-flash", messages: [{ role: "user", content: "x" }] },
      ORIGIN
    );
    expect(body.tools).toBeUndefined();
    expect(body.generationConfig).toBeUndefined();
  });
});
