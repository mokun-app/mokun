import { describe, expect, it } from "vitest";
import { assessUserInputQuestion, assessUserInputSteps } from "./user-input-question-policy.js";
import { normalizeRequestUserInputArgs } from "./user-input-request.js";

describe("user-input-question-policy", () => {
  it.each([
    "Which visual route should the deck use?",
    "どのデザインを使いますか？",
    "Какой маршрут выбрать?\n1. A\n2. B\n3. C",
    "ما هو الأسلوب؟ **النمط:** أ\n**النوع:** ب"
  ])("accepts any wording of a non-empty question (%s)", (question) => {
    expect(assessUserInputQuestion({ question, optionCount: 3 })).toEqual({ ok: true });
  });

  it("rejects an empty question", () => {
    expect(assessUserInputQuestion({ question: "  ", optionCount: 0 }).ok).toBe(false);
  });

  it("rejects more than four options", () => {
    const result = assessUserInputQuestion({
      question: "Pick a tone",
      optionCount: 5
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/at most 4/i);
  });

  it("allows a short sequential questions list", () => {
    expect(
      assessUserInputSteps([
        { question: "Which route?", optionCount: 3 },
        { question: "Which deck type?", optionCount: 3 }
      ])
    ).toEqual({ ok: true });
  });
});

describe("normalizeRequestUserInputArgs", () => {
  it("normalizes legacy single question form", () => {
    const result = normalizeRequestUserInputArgs({
      question: "Pick a database",
      options: [
        { id: "sqlite", label: "SQLite" },
        { id: "postgres", label: "Postgres" }
      ],
      allow_freeform: false
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.question).toBe("Pick a database");
    expect(result.steps[0]?.allowFreeform).toBe(false);
  });

  it("normalizes questions array for one sequential pause", () => {
    const result = normalizeRequestUserInputArgs({
      questions: [
        {
          id: "route",
          question: "Which route?",
          options: [
            { id: "a", label: "A" },
            { id: "b", label: "B" }
          ]
        },
        {
          id: "type",
          question: "Which type?",
          options: [
            { id: "k", label: "Knowledge" },
            { id: "s", label: "Sales" }
          ]
        }
      ]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps.map((s) => s.id)).toEqual(["route", "type"]);
  });
});

describe("normalizeRequestUserInputArgs bounds", () => {
  it.each(["q", "问", "й", "👩🏽‍💻"])("cuts a long question at a grapheme (%s)", (unit) => {
    const result = normalizeRequestUserInputArgs({ question: unit.repeat(1_500) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const question = result.steps[0]!.question;
    expect(question.endsWith("…")).toBe(true);
    expect(question.slice(0, -1).replaceAll(unit, "")).toBe("");
  });
});
