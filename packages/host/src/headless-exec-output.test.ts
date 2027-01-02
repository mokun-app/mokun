import { PassThrough } from "node:stream";

import type { StoreMessage } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import { refusalLine, unaskedRefusals } from "./headless-exec-refusals.js";
import { commandOutcome, runEnding, runUsage } from "./headless-exec-result.js";
import { captureStderr } from "./headless-exec-stderr.js";

const toolResult = (toolCallId: string, text: string, modelText?: string): StoreMessage => ({
  id: toolCallId,
  order: 1,
  role: "tool",
  toolName: "shell_exec",
  toolCallId,
  createdAt: 1,
  text,
  ...(modelText ? { modelText } : {})
});

describe("mokun exec refusals", () => {
  const asked = [
    {
      text: "shell_exec: runs a command",
      remedy: "allow with --allowed-tools or --dangerously-skip-sandbox",
      toolCallIds: ["call-1"]
    }
  ];

  it("adds the calls refused without a question, each once", () => {
    const found = unaskedRefusals(
      [
        toolResult("call-1", "[permission denied: needs the user's approval]"),
        toolResult(
          "call-2",
          "Refused",
          "[permission denied] matched rule Bash(npm start:*)\nDo the rest."
        ),
        toolResult("call-3", "[permission denied: malformed shell call] no command"),
        toolResult("call-4", "3 boats")
      ],
      asked
    );
    expect(found.map((entry) => entry.text)).toEqual([
      "shell_exec: [permission denied] matched rule Bash(npm start:*)"
    ]);
  });

  it("names what was refused and what allows it on one line", () => {
    expect(refusalLine([...asked, ...asked])).toBe(
      "[mokun exec] refused: shell_exec: runs a command (allow with --allowed-tools or --dangerously-skip-sandbox)"
    );
  });
});

describe("mokun exec usage", () => {
  it("names what the provider reported and leaves the rest out", () => {
    expect(runUsage({ promptTokens: 120, completionTokens: 8, cachedTokens: 0 })).toEqual({
      prompt_tokens: 120,
      completion_tokens: 8,
      cached_tokens: 0
    });
    expect(runUsage({})).toEqual({});
  });
});

describe("mokun exec ending", () => {
  const said = (role: StoreMessage["role"], text: string, isError = false): StoreMessage => ({
    id: text,
    order: 1,
    role,
    createdAt: 1,
    text,
    ...(isError ? { isError } : {})
  });
  const failure = said("system", "Error: The provider took too long to answer.", true);

  it("names why a failed run ended, and no answer where it gave none", () => {
    expect(runEnding([said("user", "count the boats"), failure], 2)).toEqual({
      answers: [],
      error: failure.text
    });
  });

  it("gives the answer without the remarks on the way, and no error once the run completed", () => {
    const answer = said("assistant", "3 boats");
    const remark = {
      ...said("assistant", "Looking"),
      toolCalls: [
        { id: "c1", type: "function" as const, function: { name: "shell_exec", arguments: "{}" } }
      ]
    };
    expect(runEnding([failure, remark, said("assistant", ""), answer], 0)).toEqual({
      answers: [answer]
    });
  });

  it("keeps the report a later check only added to", () => {
    const report = said("assistant", "Renamed it everywhere. 8 tests fail.");
    const addition = said("assistant", "All tests pass now.");
    expect(runEnding([report, toolResult("call-1", "ok"), addition], 0).answers).toEqual([
      report,
      addition
    ]);
  });
});

describe("mokun exec stderr", () => {
  const stream = () => {
    const sink = new PassThrough();
    let text = "";
    sink.on("data", (chunk: Buffer) => void (text += chunk.toString()));
    return { sink: sink as unknown as NodeJS.WriteStream, read: () => text };
  };

  it("holds log lines of a good run and keeps what the caller has to read", () => {
    const { sink, read } = stream();
    const stderr = captureStderr(false, sink);
    sink.write("[mcp] server ready\n");
    stderr.say("[mokun exec] refused: one");
    stderr.release(false);
    sink.write("after\n");
    expect(read()).toBe("[mokun exec] refused: one\nafter\n");
  });

  it("prints the held lines of a failed run, and everything when verbose", () => {
    const failed = stream();
    const quiet = captureStderr(false, failed.sink);
    failed.sink.write("[provider] 401 from the server\n");
    quiet.release(true);
    expect(failed.read()).toBe("[provider] 401 from the server\n");

    const loud = stream();
    captureStderr(true, loud.sink).release(false);
    loud.sink.write("[mcp] server ready\n");
    expect(loud.read()).toContain("server ready");
  });
});

describe("mokun exec with a command outside any turn", () => {
  const row = (id: string, extra: Partial<StoreMessage>): StoreMessage => ({
    id,
    order: 1,
    role: "system",
    createdAt: 1,
    text: "",
    ...extra
  });
  const earlier = [row("old", { noticeKind: "compaction_done" })];

  it("reads how the command ended from its own notice", () => {
    const after = (noticeKind: NonNullable<StoreMessage["noticeKind"]>) => [
      ...earlier,
      row("new", { noticeKind })
    ];
    expect(commandOutcome(earlier, after("compaction_done"))).toBe("completed");
    expect(commandOutcome(earlier, after("compaction_failed"))).toBe("failed");
  });

  it("answers with that notice", () => {
    const notice = row("new", { noticeKind: "compaction_done", text: "Context compacted." });
    expect(runEnding([notice], 0).answers).toEqual([notice]);
  });

  it("says nothing about a prompt that was none", () => {
    expect(commandOutcome(earlier, earlier)).toBeUndefined();
    const asked = row("new", { role: "user", text: "count the boats" });
    const notice = row("newer", { noticeKind: "compaction_done" });
    expect(commandOutcome(earlier, [...earlier, asked, notice])).toBeUndefined();
  });
});
