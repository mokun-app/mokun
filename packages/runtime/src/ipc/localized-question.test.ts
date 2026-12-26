import { describe, expect, it } from "vitest";

import type { AgentState, PendingUserInputStep } from "../contracts/agent-state.js";
import { buildMcpConnectQuestion } from "../agent/composer/mcp-capability-tools.js";
import { phrasedQuestion } from "../display-catalog/user-input-phrases.js";
import type { McpConnectorCatalogEntry } from "../mcp/connector-catalog.js";
import { elicitationToUserInputSteps } from "../mcp/mcp-elicitation.js";
import {
  SKILL_HOOK_APPROVE_OPTION,
  SKILL_HOOK_DENY_OPTION,
  buildSkillHookConsentQuestion,
  skillHookConsentQuestionPhrase
} from "../skills/skill-hook-consent-question.js";
import { localizeStateSnapshot, snapshotDisplayPhrases } from "./localized-state.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

const NO_FIELDS = { type: "object" as const, properties: {} };

/** The wire projection of a shown step (state-broadcaster picks these fields). */
function wireOf(step: PendingUserInputStep): NonNullable<StateSnapshot["pendingUserInput"]> {
  return {
    id: "q1",
    question: step.question,
    ...(step.reason ? { reason: step.reason } : {}),
    options: step.options,
    allowFreeform: step.allowFreeform,
    ...(step.placeholder ? { placeholder: step.placeholder } : {}),
    stepIndex: 0,
    stepCount: 1
  };
}

function shown(step: PendingUserInputStep, locale: string) {
  const shared = { uiLocale: "en", messages: [], pendingUserInput: wireOf(step) };
  return localizeStateSnapshot(shared as unknown as StateSnapshot, locale, undefined, {
    pendingUserInput: step.phrases
  }).pendingUserInput;
}

function askStep(): PendingUserInputStep {
  const owner = { id: "lint", sourceDir: "/u/skills/lint", source: "user" };
  const plan = [{ event: "PreToolUse", matcher: "Bash", command: "npm run lint", runs: true }];
  return {
    id: "skill-hooks",
    kind: "choice",
    allowFreeform: false,
    ...phrasedQuestion({
      question: skillHookConsentQuestionPhrase(owner, plan),
      options: [{ ...SKILL_HOOK_APPROVE_OPTION }, { ...SKILL_HOOK_DENY_OPTION }]
    })
  };
}

describe("questions the runtime authors, per UI language", () => {
  it("keeps the base text and puts no phrases on the wire", () => {
    const step = askStep();
    expect(shown(step, "en")).toEqual(wireOf(step));
    expect(JSON.stringify(shown(step, "de"))).not.toContain("phrases");
  });

  it("wraps an MCP server's own words without translating them", () => {
    const [step] = elicitationToUserInputSteps(
      { message: "Pick an account", requestedSchema: NO_FIELDS },
      "github"
    );
    const question = shown(step!, "fr");
    expect(question?.question).toBe("[Serveur MCP : github] Pick an account");
    expect(question?.options.map((option) => option.label)).toEqual(["Continuer", "Refuser"]);
    const connector = {
      title: "Linear",
      subtitle: "Issues and projects",
      vendor: "Linear"
    } as McpConnectorCatalogEntry;
    const connect = shown(
      {
        id: "c",
        kind: "choice",
        allowFreeform: false,
        ...phrasedQuestion({ question: buildMcpConnectQuestion(connector) })
      },
      "zh-Hans"
    );
    expect(connect?.question).toBe(
      "连接 Linear？\n\n智能体想使用 Linear（Issues and projects）。连接后它会添加到你的连接器中，并打开浏览器登录 Linear。"
    );
  });

  it("asks for skill-hook consent in the connection's language, commands kept verbatim", () => {
    const owner = { id: "lint", sourceDir: "/u/skills/lint", source: "user" };
    const plan = [{ event: "PreToolUse", matcher: "Bash", command: "npm run lint", runs: true }];
    const step: PendingUserInputStep = {
      id: "skill-hooks",
      kind: "choice",
      allowFreeform: false,
      ...phrasedQuestion({
        question: skillHookConsentQuestionPhrase(owner, plan),
        options: [{ ...SKILL_HOOK_APPROVE_OPTION }, { ...SKILL_HOOK_DENY_OPTION }]
      })
    };
    expect(step.question).toBe(buildSkillHookConsentQuestion(owner, plan));
    expect(step.options.map((option) => option.label)).toEqual([
      "Allow these hooks",
      "Don't run them"
    ]);
    const german = shown(step, "de");
    expect(german?.question).toMatch(/^Der Skill „lint“ definiert Hooks/);
    expect(german?.question).toContain(
      "Hook 1 – `PreToolUse` mit Matcher `Bash` → jedes Tool:\n```\nnpm run lint\n```"
    );
    expect(german?.options.map((option) => option.label)).toEqual([
      "Diese Hooks erlauben",
      "Nicht ausführen"
    ]);
  });

  it("keeps a question whose text no longer matches its phrase (a cut server message)", () => {
    const [step] = elicitationToUserInputSteps({
      message: "x".repeat(1_200),
      requestedSchema: NO_FIELDS
    });
    expect(step!.question).toHaveLength(1_000);
    expect(shown(step!, "de")?.question).toBe(step!.question);
    expect(shown(step!, "de")?.options[0]?.label).toBe("Weiter");
  });

  it("hands each language the same localized object while the question stays", () => {
    const step = askStep();
    const shared = { uiLocale: "en", messages: [], pendingUserInput: wireOf(step) };
    const render = () =>
      localizeStateSnapshot(shared as unknown as StateSnapshot, "es", undefined, {
        pendingUserInput: step.phrases
      }).pendingUserInput;
    expect(render()).toBe(render());
  });

  it("reads the shown step's phrases from the store", () => {
    const first = askStep();
    const second = askStep();
    const state = {
      pendingUserInput: { steps: [first, second], stepIndex: 1 }
    } as unknown as AgentState;
    expect(snapshotDisplayPhrases(state).pendingUserInput).toBe(second.phrases);
  });
});
