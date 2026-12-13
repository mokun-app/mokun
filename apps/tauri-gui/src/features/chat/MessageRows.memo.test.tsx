// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MessageRows } from "./MessageRows.js";

const rendered = vi.hoisted(() => ({ ids: [] as string[] }));

vi.mock("./AssistantMessageRow.js", () => ({
  AssistantRow: ({ message }: { message: { id: string } }) => {
    rendered.ids.push(message.id);
    return <div data-role="assistant" />;
  }
}));
vi.mock("./UserMessageRow.js", () => ({
  MAX_USER_RENDERED_LENGTH: 12_000,
  UserRow: ({ message }: { message: { id: string } }) => {
    rendered.ids.push(message.id);
    return <div data-role="user" />;
  }
}));

function wire(): Record<string, unknown>[] {
  return [
    { id: "u1", order: 1, role: "user", text: "one" },
    { id: "a1", order: 2, role: "assistant", text: "first" },
    { id: "u2", order: 3, role: "user", text: "two" },
    { id: "a2", order: 4, role: "assistant", text: "second" }
  ];
}

describe("MessageRows memoization", () => {
  beforeEach(() => {
    rendered.ids = [];
  });

  it("renders every row once and skips them when nothing changed", () => {
    const messages = wire();
    const { rerender } = render(<MessageRows mode="light" messages={messages} />);
    expect(rendered.ids.sort()).toEqual(["a1", "a2", "u1", "u2"]);
    rendered.ids = [];
    rerender(<MessageRows mode="light" messages={[...messages]} />);
    expect(rendered.ids).toEqual([]);
  });

  it("re-renders only the row whose message changed", () => {
    const messages = wire();
    const { rerender } = render(<MessageRows mode="light" messages={messages} />);
    rendered.ids = [];
    const edited = [...messages];
    edited[3] = { ...messages[3]!, text: "second, revised" };
    rerender(<MessageRows mode="light" messages={edited} />);
    expect(rendered.ids).toEqual(["a2"]);
  });

  it("re-renders the previous latest assistant when a newer answer arrives", () => {
    const messages = wire();
    const { rerender } = render(<MessageRows mode="light" messages={messages} />);
    rendered.ids = [];
    rerender(
      <MessageRows
        mode="light"
        messages={[...messages, { id: "a3", order: 5, role: "assistant", text: "third" }]}
      />
    );
    expect(rendered.ids.sort()).toEqual(["a2", "a3"]);
  });

  it("wraps each row in an addressable, size-contained wrapper typed by role", () => {
    const { container } = render(<MessageRows mode="light" messages={wire()} />);
    const wrappers = [...container.querySelectorAll(".cx-message-row")];
    expect(wrappers.map((el) => [el.id, el.getAttribute("data-row")])).toEqual([
      ["message-u1", "user"],
      ["message-a1", "assistant"],
      ["message-u2", "user"],
      ["message-a2", "assistant"]
    ]);
  });
});
