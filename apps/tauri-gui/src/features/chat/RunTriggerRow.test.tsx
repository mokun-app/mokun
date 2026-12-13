// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MessageRow } from "./MessageRows.js";
import { RunTriggerRow, type RunTriggerPort } from "./RunTriggerRow.js";
import type { ChatMessage } from "../../domain/presentation.js";
import type { RowScope } from "./row-scope.js";

function port(overrides: Partial<RunTriggerPort> = {}): RunTriggerPort {
  return {
    messageId: "m1",
    agent: "morning",
    glyph: "clock",
    summary: "Weekdays at 8:00 AM",
    detail: "caught up at 8:12 AM",
    onOpenAgent: vi.fn(),
    ...overrides
  };
}

describe("RunTriggerRow", () => {
  it("labels the trigger, words it, and links to the agent's instructions", () => {
    const trigger = port();
    const { container } = render(<RunTriggerRow mode="light" trigger={trigger} />);
    expect(screen.getByText("Trigger")).toBeDefined();
    expect(container.textContent).toContain("Weekdays at 8:00 AM · caught up at 8:12 AM");
    fireEvent.click(screen.getByRole("button", { name: "View instructions from @morning" }));
    expect(trigger.onOpenAgent).toHaveBeenCalledTimes(1);
  });

  it("omits the separator when nothing was caught up", () => {
    const { container } = render(
      <RunTriggerRow mode="light" trigger={port({ detail: null, summary: "@morning hello" })} />
    );
    expect(container.textContent).toContain("@morning hello");
    expect(container.textContent).not.toContain("·");
  });
});

describe("MessageRow with a run trigger", () => {
  const message = {
    id: "m1",
    order: 1,
    role: "user",
    text: "Summarize my tickets.",
    createdAt: 1,
    audience: "user"
  } as ChatMessage;
  const scope = {} as RowScope;
  const actions = { runTrigger: port() } as never;

  it("draws the trigger bubble in place of the matching user message", () => {
    const { container } = render(
      <MessageRow mode="light" message={message} scope={scope} actions={actions} />
    );
    expect(screen.getByText("Trigger")).toBeDefined();
    expect(container.textContent).not.toContain("Summarize my tickets.");
  });

  it("keeps any other user message as it is", () => {
    render(
      <MessageRow
        mode="light"
        message={{ ...message, id: "m2", text: "Thanks" }}
        scope={scope}
        actions={actions}
      />
    );
    expect(screen.queryByText("Trigger")).toBeNull();
    expect(screen.getByText("Thanks")).toBeDefined();
  });
});
