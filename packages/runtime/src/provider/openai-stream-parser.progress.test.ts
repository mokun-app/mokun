import { expect, it } from "vitest";
import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";

const chunk = (progress: Record<string, number>) =>
  JSON.stringify({
    object: "chat.completion.chunk",
    choices: [{ index: 0, finish_reason: null, delta: { role: "assistant", content: null } }],
    prompt_progress: progress
  });

it("reads how much of the new part of a prompt llama.cpp has read", () => {
  const seen: number[] = [];
  const state = createSseParseState();
  const steps = [
    { total: 9000, cache: 1000, processed: 1000, time_ms: 0 },
    { total: 9000, cache: 1000, processed: 3000, time_ms: 1500 },
    { total: 9000, cache: 1000, processed: 9000, time_ms: 6000 }
  ];
  for (const step of steps) {
    const chunks = parseSseEventToChunks("", chunk(step), state, {
      onPromptProgress: (progress) => seen.push(progress)
    });
    expect(chunks).toEqual([]);
  }
  expect(seen).toEqual([0.25, 1]);
});

it("does not mention a prompt that is read at once", () => {
  const seen: number[] = [];
  parseSseEventToChunks(
    "",
    chunk({ total: 200, cache: 0, processed: 200, time_ms: 300 }),
    createSseParseState(),
    { onPromptProgress: (progress) => seen.push(progress) }
  );
  expect(seen).toEqual([]);
});
