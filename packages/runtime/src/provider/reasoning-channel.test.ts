import { describe, expect, it } from "vitest";

import {
  extractReasoningText,
  foldChunkReasoningAliases,
  reasoningDetailsText,
  visibleContentText
} from "./reasoning-channel.js";
import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";
import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";

describe("extractReasoningText", () => {
  it("keeps native DeepSeek reasoning_content", () => {
    expect(extractReasoningText({ reasoning_content: "step one" })).toBe("step one");
  });

  it("reads OpenRouter delta.reasoning strings", () => {
    expect(extractReasoningText({ reasoning: "Let me think." })).toBe("Let me think.");
  });

  it("reads wrapped reasoning objects", () => {
    expect(extractReasoningText({ reasoning: { text: "wrapped" } })).toBe("wrapped");
  });

  it("reads thinking alias used by some hosts", () => {
    expect(extractReasoningText({ thinking: "inner monologue" })).toBe("inner monologue");
  });

  it("prefers reasoning_content when several aliases are present", () => {
    expect(
      extractReasoningText({
        reasoning_content: "canonical",
        reasoning: "duplicate",
        thinking: "also duplicate"
      })
    ).toBe("canonical");
  });

  it("does not double-count reasoning + reasoning_details on the same chunk", () => {
    expect(
      extractReasoningText({
        reasoning: "Let me think.",
        reasoning_details: [{ type: "reasoning.text", text: "Let me think." }]
      })
    ).toBe("Let me think.");
  });

  it("falls back to reasoning_details.text when reasoning is absent", () => {
    expect(
      extractReasoningText({
        reasoning_details: [{ type: "reasoning.text", text: "detail only" }]
      })
    ).toBe("detail only");
  });

  it("skips encrypted and redacted reasoning_details", () => {
    expect(
      reasoningDetailsText([
        { type: "reasoning.encrypted", data: "abc" },
        { type: "reasoning.redacted", text: "[REDACTED]" },
        { type: "reasoning.text", text: "visible" }
      ])
    ).toBe("visible");
  });

  it("reads reasoning content-parts used by some OpenAI-compat hosts", () => {
    expect(
      extractReasoningText({
        content: [
          { type: "reasoning", text: "plan A" },
          { type: "text", text: "answer" }
        ]
      })
    ).toBe("plan A");
  });

  it("flattens mixed content-parts into visible answer text", () => {
    expect(
      visibleContentText([
        { type: "reasoning", text: "plan A" },
        { type: "text", text: "hello " },
        { type: "output_text", text: "world" }
      ])
    ).toBe("hello world");
  });
});

describe("foldChunkReasoningAliases", () => {
  it("stamps reasoning_content on an OpenRouter-style delta", () => {
    const chunk = foldChunkReasoningAliases({
      choices: [{ delta: { reasoning: "Flash thought." } }]
    });
    expect(extractReasoningText(chunk.choices[0]?.delta)).toBe("Flash thought.");
  });

  it("lifts message.reasoning when the last chunk has no delta body", () => {
    const chunk = foldChunkReasoningAliases({
      choices: [{ delta: {}, message: { reasoning: "final thought" } }]
    });
    expect(extractReasoningText(chunk.choices[0]?.delta)).toBe("final thought");
  });

  it("splits mixed content-parts onto the canonical channels", () => {
    const chunk = foldChunkReasoningAliases({
      choices: [
        {
          delta: {
            content: [
              { type: "reasoning", text: "plan A" },
              { type: "text", text: "answer" }
            ]
          }
        }
      ]
    });
    expect(extractReasoningText(chunk.choices[0]?.delta)).toBe("plan A");
    expect(visibleContentText(chunk.choices[0]?.delta?.content)).toBe("answer");
  });
});

describe("parseSseEventToChunks + StreamAccumulator", () => {
  it("surfaces OpenRouter reasoning through the live thinking channel", () => {
    const state = createSseParseState();
    const chunks = parseSseEventToChunks(
      "",
      JSON.stringify({
        choices: [{ index: 0, delta: { reasoning: "OpenRouter CoT" }, finish_reason: null }]
      }),
      state
    );
    expect(chunks[0]?.choices[0]?.delta?.reasoning_content).toBe("OpenRouter CoT");

    const acc = new StreamAccumulator();
    for (const chunk of chunks) acc.append(chunk);
    expect(acc.reasoningContent).toBe("OpenRouter CoT");
  });

  it("lifts last-chunk message.reasoning onto the live thinking channel", () => {
    const state = createSseParseState();
    const chunks = parseSseEventToChunks(
      "",
      JSON.stringify({
        choices: [{ index: 0, message: { reasoning: "final thought" }, finish_reason: "stop" }]
      }),
      state
    );
    expect(chunks[0]?.choices[0]?.delta?.reasoning_content).toBe("final thought");
  });

  it("accumulates reasoning_details when reasoning_content is absent", () => {
    const acc = new StreamAccumulator();
    acc.append({
      choices: [
        {
          index: 0,
          delta: {
            reasoning_details: [{ type: "reasoning.text", text: "detail CoT" }]
          },
          finish_reason: null
        }
      ]
    });
    expect(acc.reasoningContent).toBe("detail CoT");
  });
});
