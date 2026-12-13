/**
 * Language-twin probes (Language-Neutral-Harness-Plan WP0.3): deterministic,
 * no model. Every structural decision must come out the same for a request
 * and its translation — the regression net for "one harness for every
 * language". A new decision that reads words fails here first.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { contrastiveQueryLength } from "../embeddings/contrastive-match.js";
import { stripQuotedText } from "./assistant-self-intent.js";
import {
  detectLargeTaskFromMessage,
  detectTaskHarnessContext
} from "./greenfield-task-detection.js";
import { isSubstantialAssistantAnswer } from "./orchestrator/empty-turn-policy.js";
import { buildFinalTurnGateContext } from "./orchestrator/final-turn-gate-context.js";

/** One request in several languages — the decisions must not differ. */
const TWINS: Record<string, readonly string[]> = {
  fix: [
    "The login button does nothing when I click it. Please fix it.",
    "Der Login-Button reagiert nicht, wenn ich klicke. Bitte repariere das.",
    "ログインボタンを押しても何も起きません。直してください。",
    "点击登录按钮没有反应，请修复。",
    "زر تسجيل الدخول لا يستجيب عند النقر عليه. أصلحه من فضلك.",
    "このログインボタンをfixして"
  ],
  question: [
    "What does this function do?",
    "Was macht diese Funktion?",
    "この関数は何をする？",
    "这个函数是做什么的？",
    "ماذا تفعل هذه الدالة؟"
  ],
  pastedFailure: [
    "It crashes:\nTypeError: Cannot read properties of undefined (reading 'id')\n    at load (src/app.ts:12:5)",
    "Es stürzt ab:\nTypeError: Cannot read properties of undefined (reading 'id')\n    at load (src/app.ts:12:5)",
    "落ちます：\nTypeError: Cannot read properties of undefined (reading 'id')\n    at load (src/app.ts:12:5)"
  ]
};

async function existingWorkspace(): Promise<string> {
  const root = await makeTempDir("mokun-twins-");
  for (const name of ["package.json", "src-app.ts", "index.ts", "README.md", "util.ts"]) {
    await writeFile(path.join(root, name), "// file\n", "utf8");
  }
  return root;
}

describe("language twins — submit snapshot without a model", () => {
  for (const [name, twins] of Object.entries(TWINS)) {
    it(`decides "${name}" identically in every language`, async () => {
      const root = await existingWorkspace();
      const snapshots = await Promise.all(
        twins.map(async (userMessage) => {
          const ctx = await detectTaskHarnessContext({ workspaceRoot: root, userMessage });
          return {
            actClass: ctx.actClass,
            runGoal: ctx.runGoal,
            webIntent: ctx.webIntent,
            largeTask: ctx.largeTask,
            researchOnly: ctx.researchOnly,
            qualityPassRequested: ctx.qualityPassRequested,
            deliverableFamily: ctx.deliverableFamily
          };
        })
      );
      for (const snapshot of snapshots) expect(snapshot).toEqual(snapshots[0]);
    });
  }

  it("weighs a long brief by its content, not its UTF-16 length", () => {
    const english = "Build the reporting module with charts, exports and tests. ".repeat(36);
    const japanese = "グラフとエクスポートとテストを備えたレポート機能を作る。".repeat(28);
    expect(english.length).toBeGreaterThanOrEqual(2_000);
    expect(japanese.length).toBeLessThan(1_000);
    expect(detectLargeTaskFromMessage({ userMessage: english })).toBe(true);
    expect(detectLargeTaskFromMessage({ userMessage: japanese })).toBe(true);
  });

  it("gives a short request the same overlay floor in every script", () => {
    const floor = 18;
    expect(contrastiveQueryLength("what does this function do?")).toBeGreaterThanOrEqual(floor);
    for (const twin of TWINS.question!) {
      expect(contrastiveQueryLength(twin), twin).toBeGreaterThanOrEqual(floor);
    }
  });
});

describe("language twins — final-turn structure", () => {
  const gate = (trimmed: string) =>
    buildFinalTurnGateContext({
      responseMode: "code",
      trimmed,
      reasoningContent: "",
      consecutiveText: 1,
      webIntent: "none",
      hasWebSearchTool: false,
      hasWebCollectTool: false,
      webResearchRanInHistory: false,
      preferredEditFormat: "replace",
      offeredToolNames: new Set(),
      runGoal: "change"
    }).signals;

  it("reads a question to the user in every script", () => {
    for (const ending of [
      "Should I also update the tests?",
      "テストも更新しますか？",
      "هل أحدث الاختبارات أيضا؟"
    ]) {
      expect(gate(ending).endsWithQuestion, ending).toBe(true);
      expect(gate(ending).unexecutedImplementation, ending).toBe(false);
    }
  });

  it("weighs an answer by its content in every script", () => {
    const english =
      "The function converts a temperature from Celsius to Fahrenheit: it multiplies the value by nine fifths and adds thirty-two, so 100 degrees Celsius become 212 degrees Fahrenheit. It changes no file and needs no network.";
    const japanese =
      "この関数は摂氏の温度を華氏に変換します。値に五分の九を掛けてから三十二を足すので、摂氏百度は華氏二百十二度になります。ファイルは変更しません。";
    expect(isSubstantialAssistantAnswer(english)).toBe(true);
    expect(isSubstantialAssistantAnswer(japanese)).toBe(true);
    expect(gate(japanese).answerLength).toBeGreaterThan(japanese.length);
  });

  it("reads an introducer in every script", () => {
    for (const ending of ["Here is the plan:", "計画は次のとおりです：", "Voici le plan…"]) {
      expect(gate(ending).endsWithIntroducer, ending).toBe(true);
    }
  });

  it("treats a quoted tool name the same in every script's quote marks", () => {
    for (const quoted of [
      'He wrote "call web_search now".',
      "Il a écrit « appelle web_search » hier.",
      "ユーザーは「web_search を呼んで」と書いた。"
    ]) {
      expect(stripQuotedText(quoted), quoted).not.toContain("web_search");
    }
  });
});
