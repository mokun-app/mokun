// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MessageRows } from "./MessageRows.js";
import { TalkSessionDivider } from "./TalkSessionDivider.js";

const START = 1_700_000_000_000;

function row(id: string, role: "user" | "assistant", at: number, stamp?: number) {
  return {
    id,
    order: at,
    role,
    text: id,
    createdAt: at,
    ...(stamp === undefined ? {} : { talk: { startedAt: stamp } })
  };
}

describe("TalkSessionDivider", () => {
  it("names the minutes", () => {
    render(<TalkSessionDivider mode="light" minutes={3} />);
    expect(screen.getByText("Conversation · 3 min.")).toBeTruthy();
  });

  it("stands once above the first message of a session", () => {
    const { container } = render(
      <MessageRows
        mode="light"
        messages={[
          row("before", "user", START - 1000),
          row("u1", "user", START + 1000, START),
          row("a1", "assistant", START + 100_000, START)
        ]}
      />
    );
    const dividers = container.querySelectorAll("[data-talk-divider]");
    expect(dividers).toHaveLength(1);
    const rows = [...container.querySelectorAll("[data-talk-divider], [data-row]")];
    expect(rows.map((el) => el.getAttribute("data-row") ?? "divider")).toEqual([
      "user",
      "divider",
      "user",
      "assistant"
    ]);
    expect(screen.getByText("Conversation · 2 min.")).toBeTruthy();
  });
});
