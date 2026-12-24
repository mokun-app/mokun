import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  findRecentSubstantialAssistantAnswer,
  isSubstantialAssistantAnswer,
  isThinkingOnlyTurn,
  resolveGracefulStopAnswer,
  resolveExecuteReturnAnswer,
  splitThinkingContent,
  synthesizeWriteOnlyCompletionAnswer
} from "./empty-turn-policy.js";

describe("empty turn policy", () => {
  it("detects thinking-only turns", () => {
    expect(isThinkingOnlyTurn("", "Analyzing dependencies…")).toBe(true);
    expect(isThinkingOnlyTurn("  ", "  reasoning  ")).toBe(true);
    expect(isThinkingOnlyTurn("<think>reasoning</think>")).toBe(true);
    expect(isThinkingOnlyTurn("reasoning only</think>")).toBe(true);
    expect(isThinkingOnlyTurn("done", "reasoning")).toBe(false);
    expect(isThinkingOnlyTurn("<think>reasoning</think>\nvisible")).toBe(false);
    expect(isThinkingOnlyTurn("", "")).toBe(false);
  });

  it("leaves a foreign thinking delimiter quoted as code as it was written", () => {
    const answer = "Seed models open with `<seed:think>` and close with `</seed:think>`.";
    expect(splitThinkingContent(answer)).toEqual({
      visibleContent: answer,
      reasoningContent: "",
      hadThinkingMarkup: false
    });
    expect(splitThinkingContent("<seed:think>plan</seed:think>Done")).toMatchObject({
      visibleContent: "Done",
      reasoningContent: "plan"
    });
  });

  it.each([
    ["a fenced block", "Template:\n\n```jinja\n<think>\n{{ plan }}\n</think>\n```\n\nThat is it."],
    ["an inline span", "Wrap it in `<think>` and `</think>`, then answer."],
    ["a lone opener in a span", "The tag `<think>` opens the block."],
    ["a fence still being written", "Example:\n```\n<think>plan</think>\nmore"],
    ["an inline span naming a channel marker", "The marker `<|channel|>final<|message|>` ends it."]
  ])("keeps reasoning tags quoted by %s as content", (_where, answer) => {
    expect(splitThinkingContent(answer)).toEqual({
      visibleContent: answer,
      reasoningContent: "",
      hadThinkingMarkup: false
    });
  });

  it("splits the real block and leaves quoted tags in the answer after it", () => {
    const answer = "Use `</think>` to close:\n```\n<think>x</think>\n```";
    expect(splitThinkingContent(`<think>plan</think>\n${answer}`)).toEqual({
      visibleContent: answer,
      reasoningContent: "plan",
      hadThinkingMarkup: true
    });
  });

  it("closes a reasoning block whose own text leaves a fence open or quotes the closer", () => {
    expect(splitThinkingContent("<think>draft:\n```py\nx = 1\n</think>\nDone")).toMatchObject({
      visibleContent: "Done",
      reasoningContent: "draft:\n```py\nx = 1"
    });
    expect(splitThinkingContent("<think>the `</think>` tag</think>Done")).toMatchObject({
      visibleContent: "Done",
      reasoningContent: "the `</think>` tag"
    });
  });

  it("never splits an answer while a quoted tag arrives chunk by chunk", () => {
    const answer = "Write `<think>` first:\n```\n</think>\n```\nDone.";
    for (let end = 1; end <= answer.length; end++) {
      expect(splitThinkingContent(answer.slice(0, end)).hadThinkingMarkup, `${end}`).toBe(false);
    }
  });

  it("splits Qwen-style thinking markup from visible content", () => {
    expect(splitThinkingContent("<think>first pass</think>\nAnswer now")).toEqual({
      visibleContent: "Answer now",
      reasoningContent: "first pass",
      hadThinkingMarkup: true
    });
    expect(splitThinkingContent("first pass</think>\nAnswer now")).toEqual({
      visibleContent: "Answer now",
      reasoningContent: "first pass",
      hadThinkingMarkup: true
    });
  });

  it("splits gpt-oss Harmony analysis and final channels", () => {
    expect(
      splitThinkingContent(
        "<|channel|>analysis<|message|>work it out<|end|><|start|>assistant<|channel|>final<|message|>Answer"
      )
    ).toEqual({
      visibleContent: "Answer",
      reasoningContent: "work it out",
      hadThinkingMarkup: true
    });
    expect(isThinkingOnlyTurn("<|channel|>analysis<|message|>still thinking<|end|>")).toBe(true);
  });

  it("splits Gemma-style XML-ish thought and final channels", () => {
    expect(
      splitThinkingContent("<channel>thought\nNeed sources\n<channel>final\nHere you go")
    ).toEqual({
      visibleContent: "Here you go",
      reasoningContent: "Need sources",
      hadThinkingMarkup: true
    });
    expect(
      splitThinkingContent(
        "<channel>analysis<message>Need sources</message></channel><channel>final<message>Here you go</message></channel>"
      )
    ).toEqual({
      visibleContent: "Here you go",
      reasoningContent: "Need sources",
      hadThinkingMarkup: true
    });
    expect(isThinkingOnlyTurn("<channel>thought\nNeed sources")).toBe(true);
  });

  it("splits Gemma's asymmetric channel-token leak", () => {
    expect(splitThinkingContent("<|channel>thought\n<channel|>Na klar!")).toEqual({
      visibleContent: "Na klar!",
      reasoningContent: "",
      hadThinkingMarkup: true
    });
    expect(splitThinkingContent("<|channel>thought\nNeed sources\n<channel|>Antwort")).toEqual({
      visibleContent: "Antwort",
      reasoningContent: "Need sources",
      hadThinkingMarkup: true
    });
  });

  it("preserves visible prose before leaked XML-ish channel markers", () => {
    const content = [
      "Ja, ich weiß das sehr genau. Ich bin Mokun.",
      "",
      "<channel>analysis<message>Need sources</message></channel><channel>final<message></message></channel>"
    ].join("\n");

    expect(splitThinkingContent(content)).toEqual({
      visibleContent: "Ja, ich weiß das sehr genau. Ich bin Mokun.",
      reasoningContent: "Need sources",
      hadThinkingMarkup: true
    });
    expect(isThinkingOnlyTurn(content)).toBe(false);
  });

  it("requires substantial length for final answers", () => {
    expect(isSubstantialAssistantAnswer("x".repeat(199))).toBe(false);
    expect(isSubstantialAssistantAnswer("x".repeat(200))).toBe(true);
    expect(isSubstantialAssistantAnswer("Maximum turn limit reached (50).")).toBe(false);
  });

  it("finds recent substantial assistant answer after last user turn", () => {
    const answer = "Ready to run:\n" + "npm run dev\n".repeat(30);
    const messages: ProviderMessage[] = [
      { role: "user", content: "build neon drift" },
      { role: "assistant", content: answer },
      { role: "system", content: "[QA GATE] run checks" }
    ];
    expect(findRecentSubstantialAssistantAnswer(messages)).toBe(answer);
  });

  it("falls back to accumulated run output when history dropped the final turn", () => {
    const output = "Neon Drift is ready.\n" + "details ".repeat(40);
    expect(resolveGracefulStopAnswer([{ role: "user", content: "build" }], output)).toBe(
      output.trim()
    );
  });

  it("ignores tool-call assistant rows and pre-user answers", () => {
    const messages: ProviderMessage[] = [
      { role: "assistant", content: "old answer " + "x".repeat(220) },
      { role: "user", content: "continue" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "1",
            type: "function",
            function: { name: "workspace_read", arguments: "{}" }
          }
        ]
      }
    ];
    expect(findRecentSubstantialAssistantAnswer(messages)).toBeUndefined();
  });

  it("synthesizes a minimal completion line after write-only code runs", () => {
    expect(synthesizeWriteOnlyCompletionAnswer([])).toBeUndefined();
    expect(synthesizeWriteOnlyCompletionAnswer(["notes/2026-07.md", "notes/index.md"])).toContain(
      "notes/2026-07.md"
    );
    expect(
      resolveExecuteReturnAnswer({
        totalOutput: "",
        filesModifiedThisSession: ["notes/index.md"],
        responseMode: "code"
      })
    ).toMatch(/^Done — updated notes\/index\.md\.$/);
    expect(
      resolveExecuteReturnAnswer({
        totalOutput: "",
        filesModifiedThisSession: ["a.js"],
        responseMode: "chat"
      })
    ).toBe("");
  });
});
