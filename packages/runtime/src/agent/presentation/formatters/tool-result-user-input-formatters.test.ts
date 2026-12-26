import { describe, expect, it } from "vitest";

import { formatToolResult } from "./tool-results.js";

const ARGS = {
  questions: [
    {
      id: "audience",
      question: "Who will read the handout?",
      options: [
        { id: "kids", label: "Schoolchildren" },
        { id: "adults", label: "Adults" }
      ]
    },
    { id: "topic", question: "Which topic comes first?", kind: "text" }
  ]
};

const OUTPUT = JSON.stringify({
  success: true,
  answers: [
    { step_id: "audience", answer: "Schoolchildren", option_id: "kids" },
    { step_id: "topic", answer: "Tide pools, then reefs" }
  ],
  answer: "Schoolchildren",
  option_id: "kids"
});

describe("formatToolResult request_user_input", () => {
  it("recaps each question the user saw with their answer and drops ids", () => {
    const text = formatToolResult({
      toolName: "request_user_input",
      rawOutput: OUTPUT,
      args: ARGS
    });
    expect(text).toBe(
      "Who will read the handout?\n→ Schoolchildren\n\nWhich topic comes first?\n→ Tide pools, then reefs"
    );
  });

  it("reads a legacy single-question call the same way", () => {
    const text = formatToolResult({
      toolName: "request_user_input",
      rawOutput: JSON.stringify({
        success: true,
        answers: [{ step_id: "step_1", answer: "Adults", option_id: "adults" }],
        answer: "Adults"
      }),
      args: {
        question: "Who will read the handout?",
        options: [
          { id: "adults", label: "Adults" },
          { id: "kids", label: "Schoolchildren" }
        ]
      }
    });
    expect(text).toBe("Who will read the handout?\n→ Adults");
  });

  it("shows bare answers when the call's arguments are unknown", () => {
    const text = formatToolResult({ toolName: "request_user_input", rawOutput: OUTPUT });
    expect(text).toBe("Schoolchildren\n\nTide pools, then reefs");
  });

  it("falls back to the selected labels when the answer text is empty", () => {
    const text = formatToolResult({
      toolName: "request_user_input",
      rawOutput: JSON.stringify({
        success: true,
        answers: [
          {
            step_id: "audience",
            answer: "",
            selected_options: [
              { option_id: "kids", label: "Schoolchildren" },
              { option_id: "adults", label: "Adults" }
            ]
          }
        ]
      }),
      args: ARGS
    });
    expect(text).toBe("Who will read the handout?\n→ Schoolchildren, Adults");
  });

  it("leaves a cancelled ask to the generic summary", () => {
    const text = formatToolResult({
      toolName: "request_user_input",
      rawOutput: JSON.stringify({ success: false, cancelled: true, message: "Cancelled." }),
      args: ARGS
    });
    expect(text).toContain("cancelled: true");
    expect(text).not.toContain("→");
  });
});
