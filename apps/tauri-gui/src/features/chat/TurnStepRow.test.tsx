// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ChatStepView } from "../../domain/presentation.js";
import { TurnStepRow } from "./TurnStepRow.js";

const thought = {
  id: "t1",
  kind: "thinking",
  phase: "completed",
  title: "Thought",
  summary: "I have what I need",
  icon: "memory"
} as unknown as ChatStepView;

describe("TurnStepRow thought", () => {
  it("prints the thought once: no summary beside the title above its own text", () => {
    render(
      <ul>
        <TurnStepRow
          mode="light"
          step={thought}
          chatFontSize={14}
          reasoning="I have what I need to answer."
        />
      </ul>
    );
    expect(screen.getAllByText(/I have what I need/)).toHaveLength(1);
  });

  it("keeps the summary as the row's detail while no thought text is loaded", () => {
    render(
      <ul>
        <TurnStepRow mode="light" step={thought} chatFontSize={14} />
      </ul>
    );
    expect(screen.getAllByText(/I have what I need/)).toHaveLength(1);
  });
});
