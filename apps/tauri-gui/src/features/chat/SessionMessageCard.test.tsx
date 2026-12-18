// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MessageRows, type MessageActionHandlers } from "./MessageRows.js";
import { readSessionSender } from "../../domain/session-sender.js";

const envelope =
  '[Message from another Mokun session: "Docs sweep" (session sess-a1)]\n\nPlease **rerun** lint.\n\n[Sent by that session\'s agent, not by the user.]';

const row = {
  id: "u1",
  order: 1,
  role: "user",
  text: envelope,
  createdAt: 0,
  fromSession: { sessionId: "sess-a1", title: "Docs sweep", hop: 1, body: "Please **rerun** lint." }
};

describe("session message card", () => {
  it("draws the sender and the body, never the envelope, and opens the sender", () => {
    const openSession = vi.fn();
    const actions = { openSession } as unknown as MessageActionHandlers;
    const { container } = render(<MessageRows mode="light" actions={actions} messages={[row]} />);
    expect(container.querySelector('[data-role="session-message"]')).toBeTruthy();
    expect(container.querySelector('[data-role="user"]')).toBeNull();
    expect(container.textContent).toContain("rerun");
    expect(container.textContent).not.toContain("[Sent by that session");
    fireEvent.click(screen.getByRole("button", { name: /Docs sweep/ }));
    expect(openSession).toHaveBeenCalledWith("sess-a1");
  });
});

describe("readSessionSender", () => {
  it("drops a malformed sender", () => {
    expect(readSessionSender({ title: "x" })).toBeUndefined();
    expect(readSessionSender({ sessionId: "s", title: "T", body: "b" })).toEqual({
      sessionId: "s",
      title: "T",
      body: "b"
    });
  });
});
