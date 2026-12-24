import { describe, expect, it } from "vitest";
import {
  assessSteeringEcho,
  collectSteeringCorpus,
  removeEchoedSpans,
  steeringSpanShare,
  stripHarnessControlProse
} from "./steering-echo-policy.js";
import { controlCanaryMarker, prepareControlInjection } from "../provenance/control-injection.js";

describe("steering-echo-policy (control-audience backstop)", () => {
  it("strips system-reminder blocks and canary markers", () => {
    const canary = "cx-abc123";
    const cleaned = stripHarnessControlProse(
      [
        prepareControlInjection("skip the tracker entirely.", { canary }),
        "",
        "Der Bug liegt in fetchGroups."
      ].join("\n")
    );
    expect(cleaned).toBe("Der Bug liegt in fetchGroups.");
    expect(stripHarnessControlProse("Note cx-0123456789abcdef end")).toBe("Note  end");
  });

  it("strips the exact repair-packet block and nothing after it", () => {
    const cleaned = stripHarnessControlProse(
      'The tests pass now.\n\nFixed the import.\n[REPAIR PACKET — FOLLOW EXACTLY]\n{"status":"repair_required"}'
    );
    expect(cleaned).toBe("The tests pass now.\n\nFixed the import.");
  });

  it("never removes user content for what it is called", () => {
    const answers = [
      "Klicke auf [Refresh](#refresh) und dann auf Speichern.\n\nDanach ist alles fertig.",
      "Config:\n\n```ini\n[refresh]\ninterval = 5\n\n\n[System: boot ok]\n```\n\nThat is the file.",
      "Corrections\n- fixed the typo\n- added a test\n\nUser request: make it faster\n\nDone.",
      "[System: boot ok]\n[Blocked: waiting for design]\nNext step is the review.",
      "Der Build läuft. Warn: Das Cache-Verzeichnis fehlt noch.",
      "更新しました。[AGENT MODE] という表示は設定画面にあります。\n\n次は確認です。",
      "Inline `<system-reminder>x</system-reminder>` stays, and so does\n\n```\n<system-reminder>y</system-reminder>\ncx-0123456789abcdef\n```"
    ];
    for (const answer of answers) {
      expect(stripHarnessControlProse(answer)).toBe(answer.trim());
      const echo = assessSteeringEcho(answer, collectSteeringCorpus([]));
      expect(echo.cleaned).toBe(answer.trim());
      expect(echo.removals).toEqual([]);
    }
  });

  it("keeps genuine user-facing answers", () => {
    const corpus = collectSteeringCorpus([
      "[CONTEXT BUDGET — 75% of ~32,000 tokens] Prefer targeted reads/edits on changed files only."
    ]);
    const echo = assessSteeringEcho(
      "I updated the Groups directory loader so directories fetch on first open and surface CORS errors in the banner.",
      corpus
    );
    expect(echo.isMostlyEcho).toBe(false);
    expect(echo.cleaned).toContain("Groups directory loader");
  });

  it("flags mostly-echo answers against an active steering corpus", () => {
    const controlBody =
      "Stop broad exploration. Finish the current slice, run verification, and give a concise final answer. Required next action: complete_write_recovery. Exit condition: the file is written via workspace_create for the first chunk then workspace_append.";
    const control = prepareControlInjection(
      `[CONTEXT BUDGET — 94% of ~32,000 tokens] ${controlBody}`,
      {
        canary: "cx-echo"
      }
    );
    const corpus = collectSteeringCorpus([control]);
    const echo = assessSteeringEcho(controlBody, corpus);
    expect(echo.isMostlyEcho).toBe(true);
    expect(echo.cleaned).toBe("");
  });

  it("trips the canary when the model remanifests a control injection", () => {
    const canary = "cx-live-trip";
    const control = prepareControlInjection("[TOOL CONTEXT]\nHealth: good.", { canary });
    const corpus = collectSteeringCorpus([control]);
    const echo = assessSteeringEcho(
      `Here is a short note.\n${controlCanaryMarker(canary)}\nMore text that looks user-facing about pagination loops and fetchGroups.`,
      corpus,
      { canary }
    );
    expect(echo.isMostlyEcho).toBe(true);
    expect(echo.cleaned).toBe("");
  });

  it("trips the canary even when HTML comments were stripped (L13)", () => {
    const canary = "cx-deadbeefcafe0011";
    const echo = assessSteeringEcho(
      `Short user-facing note about fetchGroups and pagination.\n${canary}\nDone.`,
      collectSteeringCorpus(["[TOOL CONTEXT] Health: good."]),
      { canary }
    );
    expect(echo.isMostlyEcho).toBe(true);
  });

  it("does not treat todo-tail domain vocabulary as harness echo (L14)", () => {
    const todoTail =
      "[TASK TRACKER] Remaining: wire the Groups directory loader; surface CORS errors in the banner; ship pagination.";
    // Todo vocabulary must not be in the echo corpus — stream-turn-gates omits it.
    const corpus = collectSteeringCorpus([
      "[TOOL CONTEXT] Health: good.",
      "[CONTEXT BUDGET — 40%] Prefer targeted edits."
    ]);
    const answer =
      "I updated the Groups directory loader so directories fetch on first open and surface CORS errors in the banner. Pagination ships next.";
    const echo = assessSteeringEcho(answer, corpus);
    expect(echo.isMostlyEcho).toBe(false);
    expect(echo.cleaned).toContain("Groups directory loader");
    // Sanity: if we wrongly included the todo tail, this answer would look like echo.
    const polluted = assessSteeringEcho(answer, collectSteeringCorpus([todoTail]));
    expect(polluted.ratio).toBeGreaterThan(echo.ratio);
  });

  it("does not count TOOL CONTEXT tool vocabulary toward the echo ratio (span-only corpus)", () => {
    // Regression: hosted parity rerun 2026-08-29 — capable models narrate their
    // work with tool names ("I created X with workspace_create"), which overlaps
    // the TOOL CONTEXT inventory and tripped a steering_echo discard storm.
    const toolContext =
      "[TOOL CONTEXT] Available: workspace_create (create files), workspace_replace (edit files), run_command (run shell commands), workspace_read. Health: good. Prefer targeted edits and verify with run_command.";
    const answer =
      "Done — I created hello.js with workspace_create, adjusted greet.js via workspace_replace, and verified the output with run_command. node check.js prints Hello, WORLD!";
    const echo = assessSteeringEcho(answer, collectSteeringCorpus([]), {
      spanOnlyCorpus: toolContext
    });
    expect(echo.isMostlyEcho).toBe(false);
    expect(echo.cleaned).toContain("hello.js");

    // A verbatim TOOL CONTEXT dump must still trip via the span detector.
    const dump = assessSteeringEcho(toolContext, collectSteeringCorpus([]), {
      spanOnlyCorpus: toolContext
    });
    expect(dump.isMostlyEcho).toBe(true);
  });

  it("does not count the user's own task vocabulary as harness echo", () => {
    // Regression: a verify control quoting the task ("node check.js should
    // print 'Hello, WORLD!'") made the model's correct completion answer look
    // like control echo (steering_echo discards on followup-modify, 2026-08-29).
    const control =
      "[VERIFY] Required next action: run node check.js and confirm it prints 'Hello, WORLD!' before finishing. Exit condition: greet uppercases the name.";
    const userPrompt =
      "Now change greet so the name is uppercased in the output — node check.js should print 'Hello, WORLD!'.";
    const answer =
      "Done. greet now uppercases the name before formatting, and node check.js prints Hello, WORLD! as expected.";
    const withoutUserText = assessSteeringEcho(answer, collectSteeringCorpus([control]));
    const withUserText = assessSteeringEcho(answer, collectSteeringCorpus([control]), {
      userPromptText: userPrompt
    });
    expect(withUserText.isMostlyEcho).toBe(false);
    expect(withUserText.ratio).toBeLessThan(withoutUserText.ratio);
    expect(withUserText.cleaned).toContain("uppercases");
  });

  it("detects doctrine echo via baseline corpus fingerprints", () => {
    const parrot =
      "[RECOVERY MODE: verification_blocked] Required next action: fix the cited failure. Exit condition: verification passes. End of guidance. Begin.";
    const echo = assessSteeringEcho(parrot, collectSteeringCorpus([parrot]));
    expect(echo.isMostlyEcho).toBe(true);
    expect(echo.cleaned).toBe("");
  });

  it("measures spans in Latin equivalents, so an unspaced script counts by its token cost", () => {
    const control =
      "検証は最後の編集のあとで失敗したため、タスクはまだ完了と報告できません。次に行うべきことは、変更したファイルで指摘された失敗を修正することです。終了条件は、対象のテストが通ることです。";
    const pasted = steeringSpanShare(control.split("。").slice(1).join("。"), control);
    expect(pasted).toBeGreaterThan(0.45);

    const english =
      "Stop broad exploration and finish the current slice, then give a concise final answer.";
    const explained = `用户问我为什么没有继续搜索。提示里写着“${english}”所以我停止了大范围查找，先把当前这一部分做完，再给出简短的回答。`;
    expect(
      steeringSpanShare(
        explained,
        `${english} Keep every other read inside the files that changed.`
      )
    ).toBeLessThan(0.45);
    expect(steeringSpanShare("短い回答です。", control)).toBe(0);
  });

  it("matches a control's first sentence without the injection wrapper, in any script", () => {
    const control =
      "検証は最後の編集のあとで失敗したため、タスクはまだ完了と報告できません。次に行うべきことは、変更したファイルで指摘された失敗を修正することです。";
    const wrapped = prepareControlInjection(control, { canary: "cx-0123456789abcdef" });
    const quoted = `メモです。${control}`;
    expect(steeringSpanShare(quoted, wrapped)).toBeCloseTo(steeringSpanShare(quoted, control), 5);
    expect(steeringSpanShare(quoted, wrapped)).toBeGreaterThan(0.45);
  });

  describe("verbatim span removal", () => {
    const sentence =
      "Keep every other read inside the files that changed since the last verification run.";
    const control = prepareControlInjection(
      `Stop broad exploration. ${sentence}\nExit condition: reached`,
      {
        canary: "cx-0123456789abcdef"
      }
    );
    const answer = [
      "I fixed the loader.",
      `The note arrived late. ${sentence} That is why I stopped reading.`,
      "",
      "```text",
      sentence,
      "```",
      "Exit condition: reached",
      "Tests pass."
    ].join("\n");

    it("cuts only the quoted sentence and the exact control line, keeping fences and the rest", () => {
      const corpus = collectSteeringCorpus([control]);
      const echo = assessSteeringEcho(answer, corpus);
      expect(echo.isMostlyEcho).toBe(false);
      expect(echo.cleaned).toContain("I fixed the loader.");
      expect(echo.cleaned).toContain("That is why I stopped reading.");
      expect(echo.cleaned).toContain(`\`\`\`text\n${sentence}\n\`\`\``);
      expect(echo.cleaned).toContain("Tests pass.");
      expect(echo.cleaned).not.toContain("Exit condition: reached");
      expect(echo.cleaned.split(sentence)).toHaveLength(2);
      expect(echo.removals.map((removal) => removal.source)).toEqual(["span"]);
      expect(echo.removals[0]!.chars).toBeGreaterThan(sentence.length);
    });

    it("leaves the same sentence alone when no control of this request holds it", () => {
      const echo = assessSteeringEcho(answer, collectSteeringCorpus(["[TOOL CONTEXT] ok"]));
      expect(echo.cleaned).toBe(answer);
      expect(echo.removals).toEqual([]);
    });

    it("keeps a sentence the user wrote, and cuts from the system prompt as span-only corpus", () => {
      const corpus = collectSteeringCorpus([control]);
      expect(removeEchoedSpans(answer, corpus, sentence).text).toContain(
        "The note arrived late. Keep every"
      );
      const identity =
        "You are Mokun, a single autonomous coding agent. Work directly with the available tools and never delegate.";
      const echo = assessSteeringEcho(
        `I read the three config files and compared their defaults against the schema.\nWork directly with the available tools and never delegate.\nBye.`,
        collectSteeringCorpus([]),
        { spanOnlyCorpus: identity }
      );
      expect(echo.cleaned).toBe(
        "I read the three config files and compared their defaults against the schema.\nBye."
      );
    });
  });

  describe("sentence cuts and tokens in every script", () => {
    // One control sentence per script, past the 48 Latin-equivalent floor.
    const SENTENCES = {
      latin: "Keep every other read inside the files that changed since the last verification run.",
      cyrillic:
        "Ограничьте остальные чтения только теми файлами, которые изменились после последней проверки сборки.",
      cjk: "只读取自上次验证运行以来发生变化的文件，不要再扩大搜索范围，也不要重复读取已经确认过的内容。"
    } as const;

    it.each(Object.entries(SENTENCES))(
      "cuts only the quoted sentence (%s)",
      (_script, sentence) => {
        const control = prepareControlInjection(`[STEER] ${sentence} Exit condition: reached`);
        const answer = `The note arrived late. ${sentence} Then I stopped. Tests pass.`;
        const echo = removeEchoedSpans(answer, collectSteeringCorpus([control]));
        expect(echo.chars).toBeGreaterThan(0);
        expect(echo.text).not.toContain(sentence);
        expect(echo.text).toContain("Tests pass.");
      }
    );

    it.each(Object.entries(SENTENCES))(
      "scores a pasted control as a span echo (%s)",
      (_script, sentence) => {
        const control = prepareControlInjection(`[STEER] ${sentence}`);
        const filler = "Done. ".repeat(4);
        const share = steeringSpanShare(`${sentence} ${filler}`, collectSteeringCorpus([control]));
        expect(share).toBeGreaterThan(0.45);
      }
    );

    it("counts the words a stop list used to drop", () => {
      // Without the list, a reply built from the control's vocabulary overlaps fully.
      const words =
        "every first their there these those using which while would about after again before being could";
      const control = prepareControlInjection(`${words} reread requires attention`);
      const echo = assessSteeringEcho(`${words} reread requires attention`, control);
      expect(echo.tokenOverlap).toBe(1);
    });
  });

  it("strips closed blocks and survives ~100 KB of unclosed openers", () => {
    expect(stripHarnessControlProse("a <system-reminder> x </system-reminder> b")).toBe("a  b");
    const packet = '[REPAIR PACKET id] {"a":1}';
    expect(stripHarnessControlProse(`keep\n${packet}`)).toBe("keep");
    const reminders = "<system-reminder>\t".repeat(6000);
    expect(stripHarnessControlProse(reminders)).toBe(reminders.trim());
    const packets = "[REPAIR PACKET x] { ".repeat(5000);
    expect(stripHarnessControlProse(packets)).toBe(packets.trim());
    expect(stripHarnessControlProse("[REPAIR PACKET ".repeat(7000)).length).toBeGreaterThan(0);
  });

  it("strips a repair packet whose header runs to a few hundred characters", () => {
    expect(stripHarnessControlProse(`keep\n[REPAIR PACKET ${"x".repeat(600)}]\n{"a":1}`)).toBe(
      "keep"
    );
  });
});
