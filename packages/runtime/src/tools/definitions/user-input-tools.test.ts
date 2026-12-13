import { describe, expect, it } from "vitest";
import { normalizeRequestUserInputArgs } from "../user-input-request.js";
import { USER_INPUT_TOOLS } from "./user-input-tools.js";
import { handleUserInputTool } from "./handlers/user-input-tool-handlers.js";

describe("request_user_input schema (T5)", () => {
  it("declares kind as an enum and lets structure decide when it is absent", () => {
    const parameters = USER_INPUT_TOOLS[0]?.function.parameters as {
      properties: { questions: { items: { properties: { kind: { enum: string[] } } } } };
    };
    expect(parameters.properties.questions.items.properties.kind.enum).toContain("treeSelect");
    const result = normalizeRequestUserInputArgs({
      questions: [
        {
          id: "a",
          kind: "single_choice",
          question: "Pick",
          options: [{ label: "X" }, { label: "Y" }]
        },
        { id: "b", question: "Where?", tree: [{ name: "src" }] }
      ]
    });
    expect(result.ok && result.steps.map((step) => step.kind)).toEqual(["choice", "treeSelect"]);
  });

  it("offers one question shape on the wire; the single-question form is host-side only", () => {
    const parameters = USER_INPUT_TOOLS[0]?.function.parameters as {
      properties: Record<string, unknown>;
    };
    expect(Object.keys(parameters.properties)).toEqual(["questions", "reason"]);
    const legacy = normalizeRequestUserInputArgs({
      question: "SQLite or Postgres?",
      options: [{ label: "SQLite" }, { label: "Postgres" }],
      reason: "Changes the schema"
    });
    expect(legacy.ok && legacy.steps[0]).toMatchObject({
      kind: "choice",
      question: "SQLite or Postgres?",
      reason: "Changes the schema"
    });
  });
});

describe("request_user_input result", () => {
  it("lists the ticked options and the typed text for a multi-select step", async () => {
    const raw = await handleUserInputTool(
      "request_user_input",
      {
        questions: [
          {
            id: "colours",
            question: "Which colours?",
            options: [
              { id: "red", label: "Red" },
              { id: "blue", label: "Blue" }
            ],
            multi_select: true
          }
        ]
      },
      {
        requestUserInput: async (request) => {
          expect(request.steps[0]).toMatchObject({ multiSelect: true, allowFreeform: true });
          return {
            answers: [
              {
                stepId: "colours",
                answer: "Red, Blue; teal",
                optionIds: ["red", "blue"],
                customText: "teal"
              }
            ]
          };
        }
      }
    );
    const result = JSON.parse(raw ?? "{}");
    expect(result.success).toBe(true);
    expect(result.answers[0]).toEqual({
      step_id: "colours",
      answer: "Red, Blue; teal",
      selected_options: [
        { option_id: "red", label: "Red" },
        { option_id: "blue", label: "Blue" }
      ],
      custom_text: "teal"
    });
  });

  it("keeps the single-choice result shape", async () => {
    const raw = await handleUserInputTool(
      "request_user_input",
      { question: "Pick", options: ["A", "B"] },
      {
        requestUserInput: async () => ({
          answers: [{ stepId: "step_1", answer: "A", optionId: "option_1" }]
        })
      }
    );
    expect(JSON.parse(raw ?? "{}")).toMatchObject({
      success: true,
      answer: "A",
      option_id: "option_1",
      answers: [{ step_id: "step_1", answer: "A", option_id: "option_1" }]
    });
  });
});
