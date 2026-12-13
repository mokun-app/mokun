// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MessageRows } from "./MessageRows.js";

vi.mock("./AssistantMessageRow.js", () => ({ AssistantRow: () => <div data-role="assistant" /> }));
vi.mock("./UserMessageRow.js", () => ({
  MAX_USER_RENDERED_LENGTH: 12_000,
  UserRow: () => <div data-role="user" />
}));

const row = (id: string, order: number, role: string): Record<string, unknown> => ({
  id,
  order,
  role,
  text: id
});
const entering = (container: HTMLElement): string[] =>
  [...container.querySelectorAll(".cx-row-in")].map((el) => el.id);

describe("MessageRows entrance", () => {
  it("draws nothing in on the first population", () => {
    const { container } = render(
      <MessageRows mode="light" messages={[row("u1", 1, "user"), row("a1", 2, "assistant")]} />
    );
    expect(entering(container)).toEqual([]);
  });

  it("sends the user's new message in on the send spring, once, and leaves answers alone", () => {
    const first = [row("u1", 1, "user"), row("a1", 2, "assistant")];
    const { container, rerender } = render(<MessageRows mode="light" messages={first} />);
    const second = [...first, row("u2", 3, "user")];
    rerender(<MessageRows mode="light" messages={second} />);
    expect(entering(container)).toEqual(["message-u2"]);
    expect(container.querySelector("#message-u2")?.getAttribute("data-arrive")).toBe("send");
    const third = [...second, row("a2", 4, "assistant")];
    rerender(<MessageRows mode="light" messages={third} />);
    expect(entering(container)).toEqual(["message-u2"]);
  });
});
