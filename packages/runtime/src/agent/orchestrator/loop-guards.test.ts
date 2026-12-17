import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { LoopGuard } from "./loop-guards.js";

function toolCall(name: string, args: unknown): ProviderToolCall {
  return {
    id: `${name}-${Math.random()}`,
    type: "function",
    function: {
      name,
      arguments: JSON.stringify(args)
    }
  };
}

describe("LoopGuard ends a loop of identical reads of an edited file", () => {
  it("warns on the second identical read and aborts on the third, whatever the file's history", () => {
    const guard = new LoopGuard();
    const read = () => [toolCall("workspace_read", { path: "src/app.ts", offset: 1, limit: 80 })];
    expect(guard.checkRepetition(read())).toMatchObject({ shouldWarn: false, count: 1 });
    expect(guard.checkRepetition(read())).toMatchObject({
      shouldWarn: true,
      shouldAbort: false,
      count: 2
    });
    expect(guard.checkRepetition(read())).toMatchObject({ shouldAbort: true, count: 3 });
  });

  it("does not count paging through different windows of the same file", () => {
    const guard = new LoopGuard();
    for (const offset of [1, 81, 161, 241]) {
      expect(
        guard.checkRepetition([
          toolCall("workspace_read", { path: "src/app.ts", offset, limit: 80 })
        ])
      ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });
    }
  });
});

describe("LoopGuard repetition detection", () => {
  it("treats JSON-equivalent tool arguments as the same repeated call", () => {
    const guard = new LoopGuard();

    expect(
      guard.checkRepetition([toolCall("workspace_create", { path: "src/a.ts", content: "x" })])
    ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });

    expect(
      guard.checkRepetition([toolCall("workspace_create", { content: "x", path: "src/a.ts" })])
    ).toMatchObject({ shouldWarn: true, shouldAbort: false, count: 2 });

    expect(
      guard.checkRepetition([toolCall("workspace_create", { path: "src/a.ts", content: "x" })])
    ).toMatchObject({ shouldWarn: false, shouldAbort: true, count: 3 });
  });

  it("does not count a send the harness asked for as a repeat of the one it answered", () => {
    const guard = new LoopGuard();
    const send = () => [
      toolCall("shell_exec", { command: "venv/bin/python manage.py check", escalate: true })
    ];
    expect(guard.checkRepetition(send())).toMatchObject({ count: 1 });
    guard.forgetRepeat(send());
    expect(guard.checkRepetition(send())).toMatchObject({ shouldWarn: false, count: 1 });
    // The model sending it a third time on its own is still a repeat.
    expect(guard.checkRepetition(send())).toMatchObject({ shouldWarn: true, count: 2 });
  });

  it("does not collapse different long arguments that share the same prefix", () => {
    const guard = new LoopGuard();
    const sharedPrefix = "same-prefix-".repeat(20);

    for (const suffix of ["one", "two", "three", "four", "five"]) {
      const result = guard.checkRepetition([
        toolCall("workspace_create", {
          path: "src/a.ts",
          content: `${sharedPrefix}${suffix}`
        })
      ]);

      expect(result).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });
    }
  });

  it("tracks truly empty turns separately from thinking-only text-only turns", () => {
    const guard = new LoopGuard();

    guard.recordTrulyEmptyTurn();
    guard.recordTrulyEmptyTurn();
    expect(guard.getConsecutiveTrulyEmptyTurns()).toBe(2);

    guard.recordTurn(false);
    guard.clearTrulyEmptyStreak();
    expect(guard.getConsecutiveTrulyEmptyTurns()).toBe(0);
    expect(guard.getConsecutiveTextOnlyTurns()).toBe(3);
  });

  it("detects repeated reasoning with the same tool pattern even when arguments differ", () => {
    const guard = new LoopGuard();
    const reasoning =
      "The user wants a very specific configuration. This is not a standard furniture piece. " +
      "Let me search for furniture that combines all zones rather than trying modular systems.";

    expect(
      guard.checkTurnCycle({
        reasoningContent: reasoning,
        toolCalls: [toolCall("web_search", { query: "cabinet shelf camera clothes" })]
      })
    ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });

    expect(
      guard.checkTurnCycle({
        reasoningContent: `  ${reasoning.replaceAll(" ", "\n")}  `,
        toolCalls: [toolCall("web_search", { query: "wardrobe open shelf camera display" })]
      })
    ).toMatchObject({ shouldWarn: true, shouldAbort: false, count: 2 });

    expect(
      guard.checkTurnCycle({
        reasoningContent: reasoning,
        toolCalls: [toolCall("web_search", { query: "display cabinet clothes doors camera area" })]
      })
    ).toMatchObject({ shouldWarn: false, shouldAbort: true, count: 3 });
  });

  it("detects near-identical restated plans, not just byte-identical reasoning", () => {
    const guard = new LoopGuard();
    const planA =
      "I now have comprehensive information about Microsoft Copilot. Let me create a 5-slide " +
      "HTML PowerPoint-style presentation covering: 1 Title slide 2 Key Use Cases 3 Pros 4 Cons " +
      "5 Pricing and Verdict. Let me build this as an HTML artifact with a clean professional " +
      "design that looks like a PowerPoint presentation and make it interactive with navigation.";
    const planB =
      "I now have comprehensive information about Microsoft Copilot. Let me create a 5-slide " +
      "PowerPoint-style HTML presentation covering: 1 Title slide 2 Key Use Cases 3 Pros 4 Cons " +
      "5 Pricing and Verdict. Let me build this as an HTML artifact with a clean professional " +
      "design that looks like a PowerPoint presentation and make it interactive with navigation between slides.";

    expect(
      guard.checkTurnCycle({
        reasoningContent: planA,
        toolCalls: [toolCall("create_artifact", { path: "deck", content: "<html>1</html>" })]
      })
    ).toMatchObject({ count: 1 });

    // Reworded plan, same tool pattern — must be recognized as the same cycle.
    expect(
      guard.checkTurnCycle({
        reasoningContent: planB,
        toolCalls: [toolCall("create_artifact", { content: "<html>2</html>" })]
      })
    ).toMatchObject({ shouldWarn: true, shouldAbort: false, count: 2 });
  });

  it("recognizes a lightly reworded plan in an unspaced script as the same cycle", () => {
    const guard = new LoopGuard();
    const planA =
      "まず認証モジュールのソースを読み込んで、セッションの作成方法とトークン更新のロジックを確認します。" +
      "そのあと変更を加える前に既存のテストを実行して、現在の動作を正確に把握しておきます。";
    const planB =
      "まず認証モジュールのソースを読み込んで、セッションの作成方法とトークン更新のロジックを確認します。" +
      "そのあと変更を加える前に既存のテストを実行して、現在の挙動を正確に把握しておきます。";

    expect(
      guard.checkTurnCycle({
        reasoningContent: planA,
        toolCalls: [toolCall("workspace_read", { path: "src/auth.ts" })]
      })
    ).toMatchObject({ count: 1 });
    expect(
      guard.checkTurnCycle({
        reasoningContent: planB,
        toolCalls: [toolCall("workspace_read", { path: "src/auth.ts" })]
      })
    ).toMatchObject({ shouldWarn: true, count: 2 });
  });

  it("does not flag genuinely different plans that share a tool pattern", () => {
    const guard = new LoopGuard();

    expect(
      guard.checkTurnCycle({
        reasoningContent:
          "Let me read the authentication module to understand how sessions are created and " +
          "where the token refresh logic currently lives before making any change.",
        toolCalls: [toolCall("workspace_read", { path: "src/auth.ts" })]
      })
    ).toMatchObject({ count: 1 });

    expect(
      guard.checkTurnCycle({
        reasoningContent:
          "Now I will inspect the database layer to see how migrations are applied and whether " +
          "the schema already has the columns this feature needs.",
        toolCalls: [toolCall("workspace_read", { path: "src/db.ts" })]
      })
    ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });
  });

  it("does not flag short tool turns without enough reasoning text", () => {
    const guard = new LoopGuard();

    for (const query of ["one", "two", "three"]) {
      const result = guard.checkTurnCycle({
        reasoningContent: "searching",
        toolCalls: [toolCall("web_search", { query })]
      });

      expect(result).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 0 });
    }
  });

  it("does not collapse repeated reasoning when the tool pattern changes", () => {
    const guard = new LoopGuard();
    const reasoning =
      "I need to inspect the current state before changing approach, then use the relevant tool " +
      "based on the result instead of repeating the previous action.";

    expect(
      guard.checkTurnCycle({
        reasoningContent: reasoning,
        toolCalls: [toolCall("workspace_read", { path: "src/a.ts" })]
      })
    ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });

    expect(
      guard.checkTurnCycle({
        reasoningContent: reasoning,
        toolCalls: [toolCall("workspace_search", { query: "state" })]
      })
    ).toMatchObject({ shouldWarn: false, shouldAbort: false, count: 1 });
  });
});

describe("LoopGuard intent-field handling", () => {
  it("still sees a repeat when only the intent line changed", () => {
    const guard = new LoopGuard();
    const first = guard.checkRepetition([
      toolCall("workspace_search", { i: "looking for the state machine", query: "state" })
    ]);
    const second = guard.checkRepetition([
      toolCall("workspace_search", { i: "trying once more, maybe I missed it", query: "state" })
    ]);
    expect(first.count).toBe(1);
    expect(second.count).toBe(2);
  });

  it("does not collapse genuinely different calls that share an intent", () => {
    const guard = new LoopGuard();
    guard.checkRepetition([toolCall("workspace_search", { i: "same plan", query: "state" })]);
    expect(
      guard.checkRepetition([toolCall("workspace_search", { i: "same plan", query: "store" })])
        .count
    ).toBe(1);
  });
});

describe("LoopGuard result recall", () => {
  it("hands back what the identical call returned last time", () => {
    const guard = new LoopGuard();
    const calls = [toolCall("workspace_search", { query: "state" })];
    guard.rememberToolResults(calls, "workspace_search: no matches found in 42 files");
    expect(guard.previousResultSummary(calls)).toBe(
      "workspace_search: no matches found in 42 files"
    );
  });

  it("matches on content, not on call id, and ignores the intent", () => {
    const guard = new LoopGuard();
    guard.rememberToolResults([toolCall("workspace_search", { query: "state" })], "nothing found");
    expect(
      guard.previousResultSummary([
        toolCall("workspace_search", { i: "retrying the search", query: "state" })
      ])
    ).toBe("nothing found");
  });

  it("truncates a long result instead of pasting the whole thing back", () => {
    const guard = new LoopGuard();
    const calls = [toolCall("workspace_read", { path: "big.ts" })];
    guard.rememberToolResults(calls, "x".repeat(5_000));
    const summary = guard.previousResultSummary(calls)!;
    expect(summary.length).toBeLessThan(300);
    expect(summary.endsWith("…")).toBe(true);
  });

  it("knows nothing about a call that has not run", () => {
    const guard = new LoopGuard();
    expect(
      guard.previousResultSummary([toolCall("workspace_read", { path: "a.ts" })])
    ).toBeUndefined();
  });

  it("forgets results on reset", () => {
    const guard = new LoopGuard();
    const calls = [toolCall("workspace_search", { query: "state" })];
    guard.rememberToolResults(calls, "nothing found");
    guard.reset();
    expect(guard.previousResultSummary(calls)).toBeUndefined();
  });
});

describe("LoopGuard turn-cycle detection — command shape", () => {
  const poll = (seconds: number): ProviderToolCall =>
    toolCall("shell_exec", {
      command: `sleep ${seconds} && ls node_modules/date-fns/package.json && echo DONE || echo STILL RUNNING`
    });

  // The reasoning the model actually wrote around each poll — similar, but not
  // similar enough to cross the text threshold on its own.
  const thinking = (n: number) =>
    `The install still seems to be running. I will wait another interval and check attempt ${n} for the package directory to appear before continuing with the build.`;

  it("recognizes a poll loop whose commands differ only in a number", () => {
    const guard = new LoopGuard();
    let last = { shouldWarn: false, shouldAbort: false, count: 0 };
    for (const [i, seconds] of [30, 60, 90, 120].entries()) {
      last = guard.checkTurnCycle({
        content: "",
        reasoningContent: thinking(i),
        toolCalls: [poll(seconds)]
      });
    }
    expect(last.count).toBeGreaterThanOrEqual(3);
    expect(last.shouldAbort).toBe(true);
  });

  it("keeps reads of different regions of one file apart (session 7df221d7)", () => {
    const guard = new LoopGuard();
    const plan =
      "Now I have a good understanding of the file structure. The phase system is too complex with nested " +
      "callbacks and the visual effects need more impact. Let me read the rest of the file to understand the full structure.";
    let last = { shouldWarn: false, shouldAbort: false, count: 0 };
    for (const offset of [700, 900, 1100, 1300]) {
      last = guard.checkTurnCycle({
        reasoningContent: plan,
        toolCalls: [toolCall("workspace_read", { path: "battle.html", offset, limit: 200 })]
      });
    }
    expect(last.shouldAbort).toBe(false);
    expect(last.count).toBe(1);
  });

  it("still aborts re-reading the same region with the same plan", () => {
    const guard = new LoopGuard();
    const plan =
      "Now I have a good understanding of the file structure. The phase system is too complex with nested " +
      "callbacks and the visual effects need more impact. Let me read the rest of the file to understand the full structure.";
    let last = { shouldWarn: false, shouldAbort: false, count: 0 };
    for (let i = 0; i < 3; i++) {
      last = guard.checkTurnCycle({
        reasoningContent: plan,
        toolCalls: [toolCall("workspace_read", { path: "battle.html", offset: 700, limit: 200 })]
      });
    }
    expect(last.shouldAbort).toBe(true);
  });

  it("keeps batched reads of different paths apart, but catches the same batch repeated", () => {
    const plan =
      "Now I have a good understanding of the repository layout. Let me read the next batch of source files " +
      "so I can compare how each module wires its dependencies before I start the refactor.";
    const batches = [
      ["a.ts", "b.ts"],
      ["c.ts", "d.ts"],
      ["e.ts", "f.ts"]
    ];
    const sweep = new LoopGuard();
    let last = { shouldWarn: false, shouldAbort: false, count: 0 };
    for (const paths of batches) {
      last = sweep.checkTurnCycle({
        reasoningContent: plan,
        toolCalls: [toolCall("workspace_read", { paths })]
      });
    }
    expect(last.shouldAbort).toBe(false);
    expect(last.count).toBe(1);

    const repeat = new LoopGuard();
    for (let i = 0; i < 3; i++) {
      last = repeat.checkTurnCycle({
        reasoningContent: plan,
        toolCalls: [toolCall("workspace_read", { paths: ["a.ts", "b.ts"] })]
      });
    }
    expect(last.shouldAbort).toBe(true);
  });

  it("counts a restated turn in a script without spaces as a cycle", () => {
    const plan = (counter: number) =>
      `第${counter}次构建用了四十二秒就结束了。日志显示找不到共享样式，这说明问题出在路径别名配置错误，所以我修改样式目录的别名，然后重新开始构建。`;
    const guard = new LoopGuard();
    let last = guard.checkTurnCycle({
      content: "",
      reasoningContent: plan(1),
      toolCalls: [toolCall("shell_exec", { command: "npm run build" })]
    });
    expect(last.count).toBe(1);
    for (const counter of [2, 3]) {
      last = guard.checkTurnCycle({
        content: "",
        reasoningContent: plan(counter),
        toolCalls: [toolCall("shell_exec", { command: "npm run build" })]
      });
    }
    expect(last.count).toBe(3);
    expect(last.shouldAbort).toBe(true);
  });

  it("keeps genuinely different shell work apart", () => {
    const guard = new LoopGuard();
    guard.checkTurnCycle({
      content: "",
      reasoningContent: thinking(1),
      toolCalls: [toolCall("shell_exec", { command: "npm run build" })]
    });
    const second = guard.checkTurnCycle({
      content: "",
      reasoningContent: thinking(2),
      toolCalls: [toolCall("shell_exec", { command: "npm run test" })]
    });
    expect(second.count).toBe(1);
  });

  it("keeps path-bearing tools apart by target — different paths are different work (G6)", () => {
    const guard = new LoopGuard();
    guard.checkTurnCycle({
      content: "",
      reasoningContent: thinking(1),
      toolCalls: [toolCall("workspace_read", { path: "a.ts" })]
    });
    const second = guard.checkTurnCycle({
      content: "",
      reasoningContent: thinking(2),
      toolCalls: [toolCall("workspace_read", { path: "b.ts" })]
    });
    expect(second.count).toBe(1);
  });

  it("does not flag mechanical series edits across files as a cycle (G6)", () => {
    const guard = new LoopGuard();
    const sameFix = (file: string) =>
      `Now I apply the same import fix to src/${file}. The old path is wrong and the new one points at the shared module, so the build resolves it correctly again.`;

    const first = guard.checkTurnCycle({
      content: "",
      reasoningContent: sameFix("a.ts"),
      toolCalls: [toolCall("workspace_edit_anchored", { path: "src/a.ts" })]
    });
    const second = guard.checkTurnCycle({
      content: "",
      reasoningContent: sameFix("b.ts"),
      toolCalls: [toolCall("workspace_edit_anchored", { path: "src/b.ts" })]
    });
    const third = guard.checkTurnCycle({
      content: "",
      reasoningContent: sameFix("c.ts"),
      toolCalls: [toolCall("workspace_edit_anchored", { path: "src/c.ts" })]
    });

    expect(first.shouldWarn).toBe(false);
    expect(second.shouldWarn).toBe(false);
    expect(third.shouldWarn).toBe(false);
    expect(third.shouldAbort).toBe(false);
  });

  it("still flags the same edit to the same file as a cycle", () => {
    const guard = new LoopGuard();
    const plan =
      "I will fix the import in src/a.ts. The old path is wrong and the new one points at the shared module, so the build resolves it correctly again.";
    guard.checkTurnCycle({
      content: "",
      reasoningContent: plan,
      toolCalls: [toolCall("workspace_edit_anchored", { path: "src/a.ts" })]
    });
    const second = guard.checkTurnCycle({
      content: "",
      reasoningContent: plan,
      toolCalls: [toolCall("workspace_edit_anchored", { path: "src/a.ts" })]
    });
    expect(second.count).toBe(2);
  });

  it("clears the repetition ring once the workspace changed (G8)", () => {
    const guard = new LoopGuard();
    const verify = [toolCall("shell_exec", { command: "npm test" })];
    guard.checkRepetition(verify);
    guard.checkRepetition(verify);
    // A write lands between the two identical verifications.
    guard.notchWorkspaceMutation();
    const afterWrite = guard.checkRepetition(verify);
    expect(afterWrite.count).toBe(1);
    expect(afterWrite.shouldWarn).toBe(false);
  });

  it("does not abort on alternating signatures in a 10-slot window (M6)", () => {
    const guard = new LoopGuard();
    const grep = [toolCall("workspace_grep", { pattern: "foo" })];
    const edit = [
      toolCall("workspace_replace", { path: "a.ts", old_string: "a", new_string: "b" })
    ];

    for (let i = 0; i < 5; i++) {
      expect(guard.checkRepetition(grep)).toMatchObject({ shouldAbort: false, count: 1 });
      expect(guard.checkRepetition(edit)).toMatchObject({ shouldAbort: false, count: 1 });
    }
  });

  it("aborts three identical signatures in a row (P7: tighter local-model threshold)", () => {
    const guard = new LoopGuard();
    const call = [toolCall("workspace_ls", { path: "." })];
    for (let i = 0; i < 2; i++) {
      expect(guard.checkRepetition(call).shouldAbort).toBe(false);
    }
    expect(guard.checkRepetition(call)).toMatchObject({ shouldAbort: true, count: 3 });
  });

  it("clears the turn-cycle ring on workspace mutation (M7)", () => {
    const guard = new LoopGuard();
    const plan =
      "I will run the project tests after the edit to confirm the import fix landed and the suite is green again.";
    const cycle = {
      content: "",
      reasoningContent: plan,
      toolCalls: [toolCall("shell_exec", { command: "npm test" })]
    };
    expect(guard.checkTurnCycle(cycle).count).toBe(1);
    expect(guard.checkTurnCycle(cycle).count).toBe(2);
    guard.notchWorkspaceMutation();
    expect(guard.checkTurnCycle(cycle).count).toBe(1);
  });
});

describe("LoopGuard live-state observation", () => {
  const wait = () => toolCall("shell_wait", { task_id: "t1", timeout_ms: 120000 });
  const list = () => toolCall("shell_task", { action: "list" });
  const listing = (ms: number, line = "building 3/10") =>
    JSON.stringify({ status: "running", running_for_ms: ms, output_tail: line });

  it("runs identical waits that used their whole timeout, however often", () => {
    const guard = new LoopGuard();
    for (let i = 0; i < 4; i++) {
      expect(guard.checkRepetition([wait()], true)).toMatchObject({
        shouldWarn: false,
        shouldAbort: false
      });
      expect(guard.recordObservation([wait()], listing(120000 * (i + 1)), true).steer).toBe(false);
    }
  });

  it("steers on the same instant result, then lets the ring bound it", () => {
    const guard = new LoopGuard();
    const verdicts: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      expect(guard.checkRepetition([list()], true).shouldWarn).toBe(false);
      verdicts.push(guard.recordObservation([list()], listing(1000 * (i + 1)), false).steer);
    }
    // Ticking duration is normalized away: the second result is already a repeat.
    expect(verdicts).toEqual([false, true, false]);
    expect(guard.checkRepetition([list()], true)).toMatchObject({ shouldWarn: true, count: 2 });
    guard.recordObservation([list()], listing(9000), false);
    expect(guard.checkRepetition([list()], true).shouldAbort).toBe(true);
  });

  it("treats a changed result as progress", () => {
    const guard = new LoopGuard();
    guard.recordObservation([list()], listing(1000), false);
    guard.recordObservation([list()], listing(2000), false);
    guard.recordObservation([list()], listing(3000), false);
    expect(guard.recordObservation([list()], listing(4000, "building 4/10"), false)).toEqual({
      steer: false,
      repeats: 1
    });
    expect(guard.checkRepetition([list()], true)).toMatchObject({ shouldWarn: false, count: 0 });
  });

  it("keeps today's behaviour for a call that is not an observer", () => {
    const guard = new LoopGuard();
    const search = () => toolCall("workspace_search", { query: "retry budget" });
    guard.checkRepetition([search()], false);
    expect(guard.checkRepetition([search()], false).shouldWarn).toBe(true);
    expect(guard.checkRepetition([search()], false).shouldAbort).toBe(true);
  });
});

describe("LoopGuard failing-program run", () => {
  it("counts failed batches, ends on a success, ignores mixed batches, survives a recovery reset", () => {
    const guard = new LoopGuard();
    expect(guard.recordProgramFailureBatch("failed")).toBe(1);
    expect(guard.recordProgramFailureBatch("unchanged")).toBe(1);
    expect(guard.recordProgramFailureBatch("failed")).toBe(2);
    guard.reset({ keepProgramRun: true });
    expect(guard.recordProgramFailureBatch("failed")).toBe(3);
    expect(guard.recordProgramFailureBatch("succeeded")).toBe(0);
    guard.recordProgramFailureBatch("failed");
    guard.reset();
    expect(guard.recordProgramFailureBatch("unchanged")).toBe(0);
  });
});
