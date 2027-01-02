import { describe, expect, it } from "vitest";

import { normalizeRequestUserInputArgs, sanitizeFileSelectAnswer } from "./user-input-request.js";

describe("normalizeRequestUserInputArgs kinds (M3)", () => {
  it("defaults to choice when options are present", () => {
    const result = normalizeRequestUserInputArgs({
      question: "Pick one",
      options: ["A", "B"]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("choice");
    expect(result.steps[0]?.options).toHaveLength(2);
  });

  it("defaults to text when there are no options", () => {
    const result = normalizeRequestUserInputArgs({
      question: "What should we call it?"
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("text");
    expect(result.steps[0]?.allowFreeform).toBe(true);
  });

  it("accepts explicit text kind", () => {
    const result = normalizeRequestUserInputArgs({
      kind: "text",
      question: "Name?",
      placeholder: "Acme"
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("text");
    expect(result.steps[0]?.placeholder).toBe("Acme");
  });

  it("normalizes treeSelect with capped nodes", () => {
    const result = normalizeRequestUserInputArgs({
      kind: "treeSelect",
      question: "Which module?",
      tree: [
        { name: "src", children: [{ name: "a.ts", value: "src/a.ts" }] },
        { name: "test", value: "test" }
      ]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("treeSelect");
    expect(result.steps[0]?.tree?.length).toBe(2);
  });

  it("reads an unknown kind from the step's structure", () => {
    const result = normalizeRequestUserInputArgs({
      kind: "voice",
      question: "Say something"
    });
    expect(result.ok && result.steps[0]?.kind).toBe("text");
  });

  it("reads a step with options as a choice whatever kind it names", () => {
    const result = normalizeRequestUserInputArgs({
      kind: "single_choice",
      question: "Precision vs scale?",
      options: ["Offline high-precision", "Scaled orrery"]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("choice");
    expect(result.steps[0]?.options).toHaveLength(2);
  });

  it("reads a bare kind single with options as a choice", () => {
    const result = normalizeRequestUserInputArgs({
      kind: "single",
      question: "Keep the orbits toggle?",
      options: ["Yes", "No"]
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.steps[0]?.kind).toBe("choice");
  });

  it("asks a form field by field, with its question as the reason", () => {
    const result = normalizeRequestUserInputArgs({
      questions: [
        {
          id: "report",
          kind: "form",
          question: "How should the report look?",
          reason: "It is sent out today.",
          fields: [
            { id: "title", kind: "text", label: "Title", placeholder: "Spring" },
            { kind: "choice", label: "Mode", options: ["fast", "careful"], allow_freeform: false }
          ]
        },
        { question: "Send it?", options: ["Yes", "No"] }
      ]
    });
    const reason = "How should the report look?\nIt is sent out today.";
    expect(result.ok && result.steps).toMatchObject([
      { id: "report.title", kind: "text", question: "Title", reason, placeholder: "Spring" },
      { id: "report.field_2", kind: "choice", question: "Mode", reason, allowFreeform: false },
      { id: "step_2", question: "Send it?" }
    ]);
  });

  it("counts a form as one question and refuses one without fields", () => {
    const fields = Array.from({ length: 8 }, (_, i) => ({ label: `Field ${i + 1}` }));
    const form = (list: unknown) =>
      normalizeRequestUserInputArgs({
        questions: [{ kind: "form", question: "Setup", fields: list }]
      });
    const full = form(fields);
    expect(full.ok && full.steps).toHaveLength(8);
    expect(form([]).ok).toBe(false);
  });
});

describe("normalizeRequestUserInputArgs choice steps", () => {
  const options = ["Red", "Green", "Blue"];

  it("offers a typed answer by default and lets the model hide it", () => {
    const on = normalizeRequestUserInputArgs({ question: "Colour?", options });
    const off = normalizeRequestUserInputArgs({
      questions: [{ question: "Colour?", options, allow_freeform: false }]
    });
    expect(on.ok && on.steps[0]?.allowFreeform).toBe(true);
    expect(off.ok && off.steps[0]?.allowFreeform).toBe(false);
  });

  it("marks a choice step multiSelect only when the model asks for it", () => {
    const multi = normalizeRequestUserInputArgs({
      questions: [{ question: "Which colours?", options, multi_select: true }]
    });
    const single = normalizeRequestUserInputArgs({ question: "Colour?", options });
    expect(multi.ok && multi.steps[0]?.multiSelect).toBe(true);
    expect(single.ok && single.steps[0]?.multiSelect).toBeUndefined();
  });

  it("keeps multiple_choice as a pick-one alias and ignores multi_select without a choice", () => {
    const alias = normalizeRequestUserInputArgs({
      kind: "multiple_choice",
      question: "Colour?",
      options
    });
    const lone = normalizeRequestUserInputArgs({
      questions: [{ question: "Colour?", options: ["Red"], multi_select: true }]
    });
    const text = normalizeRequestUserInputArgs({
      questions: [{ kind: "text", question: "Name?", multi_select: true }]
    });
    expect(alias.ok && alias.steps[0]?.multiSelect).toBeUndefined();
    expect(lone.ok && lone.steps[0]?.multiSelect).toBeUndefined();
    expect(text.ok && text.steps[0]?.multiSelect).toBeUndefined();
  });
});

describe("sanitizeFileSelectAnswer (M3)", () => {
  it("accepts workspace-relative paths", () => {
    const result = sanitizeFileSelectAnswer("src/a.ts\nREADME.md", "/Users/me/proj");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer).toBe("src/a.ts\nREADME.md");
  });

  it("rejects paths outside the workspace", () => {
    const result = sanitizeFileSelectAnswer("/etc/passwd", "/Users/me/proj");
    expect(result.ok).toBe(false);
  });

  it("rejects parent escapes", () => {
    const result = sanitizeFileSelectAnswer("../secrets.env", "/Users/me/proj");
    expect(result.ok).toBe(false);
  });
});
