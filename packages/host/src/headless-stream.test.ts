import type { StoreMessage } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import { settledMessageLines } from "./headless-stream.js";

const ROOT = "/work/tides";

function msg(
  id: string,
  role: StoreMessage["role"],
  text: string,
  phase?: "running" | "completed"
): StoreMessage {
  return {
    id,
    order: 0,
    role,
    text,
    createdAt: 0,
    ...(phase
      ? {
          toolName: "shell_exec",
          toolCallId: `call-${id}`,
          presentation: { kind: "tool", phase, title: "", summary: "", icon: "terminal" }
        }
      : {})
  } as StoreMessage;
}

describe("mokun exec stream-json", () => {
  it("names files as paths, without the display's links", () => {
    const answer = msg(
      "a",
      "assistant",
      "Fixed in [`tide.ts:4`](file:///work/tides/src/tide.ts#L4)."
    );
    const [line] = settledMessageLines([answer], new Map(), true, ROOT);
    expect(line).toMatchObject({ text: expect.not.stringContaining("file://") });
  });

  it("writes an answer as authored, without the display's citation links", () => {
    const linked = {
      ...msg("a", "assistant", "Tides rise [1](<https://tides.example/a>)."),
      modelText: "Tides rise [1]."
    } as StoreMessage;
    const emitted = new Map<string, string>();
    expect(settledMessageLines([linked], emitted, true, ROOT)).toEqual([
      { type: "message", id: "a", role: "assistant", text: "Tides rise [1]." }
    ]);
    // The same answer before its links were added is no new line.
    const plain = msg("a", "assistant", "Tides rise [1].");
    expect(settledMessageLines([plain], emitted, true, ROOT)).toEqual([]);
  });

  it("holds a parallel tool placeholder until its result is attached", () => {
    const emitted = new Map<string, string>();
    // Two parallel calls: t1 is no longer last, but still running.
    const live = [
      msg("a", "assistant", "running both"),
      msg("t1", "tool", "…", "running"),
      msg("t2", "tool", "…", "running")
    ];
    expect(
      settledMessageLines(live, emitted, false, ROOT).map((line) => (line as { id: string }).id)
    ).toEqual(["a"]);
    const done = [
      live[0]!,
      msg("t1", "tool", "ok 1", "completed"),
      msg("t2", "tool", "ok 2", "completed")
    ];
    expect(settledMessageLines(done, emitted, false, ROOT)).toEqual([
      expect.objectContaining({ id: "t1", text: "ok 1", tool_call_id: "call-t1" }),
      expect.objectContaining({ id: "t2", text: "ok 2" })
    ]);
    expect(settledMessageLines(done, emitted, true, ROOT)).toEqual([]);
  });

  it("writes the last message at run end and re-emits a changed message by id", () => {
    const emitted = new Map<string, string>();
    const first = [msg("u", "user", "hi"), msg("a", "assistant", "partial")];
    expect(settledMessageLines(first, emitted, false, ROOT)).toHaveLength(1);
    expect(settledMessageLines(first, emitted, true, ROOT)).toEqual([
      expect.objectContaining({ id: "a", text: "partial" })
    ]);
    const edited = [first[0]!, msg("a", "assistant", "final answer")];
    expect(settledMessageLines(edited, emitted, true, ROOT)).toEqual([
      expect.objectContaining({ id: "a", text: "final answer", update: true })
    ]);
  });
});
