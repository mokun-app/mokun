// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MessageRows, type MessageActionHandlers } from "./MessageRows.js";

const row = (id: string): HTMLElement => document.getElementById(`message-${id}`)!;

afterEach(cleanup);

const base = { createdAt: 0 };
const full = "Der ganze Beitrag, Absatz für Absatz.\n".repeat(30);
const preview = full.slice(0, 120);

const conversation = [
  {
    ...base,
    id: "u1",
    order: 1,
    role: "user",
    text: preview,
    textDeferred: true,
    actions: ["edit", "fork"]
  },
  { ...base, id: "a1", order: 2, role: "assistant", text: preview, textDeferred: true }
];

function handlers(overrides: Partial<MessageActionHandlers> = {}): MessageActionHandlers {
  return {
    onCopy: vi.fn(),
    onRegenerate: vi.fn(),
    onEdit: vi.fn(),
    onRewind: vi.fn(),
    onFork: vi.fn(),
    fetchMessageDetails: vi.fn().mockResolvedValue({ text: full }),
    ...overrides
  };
}

describe("a user / assistant body the wire cut short", () => {
  it("shows the preview with a control that loads the whole answer", async () => {
    const actions = handlers();
    const { container } = render(
      <MessageRows mode="light" messages={[conversation[1]!]} actions={actions} />
    );
    const paragraphs = () => container.textContent?.split("Der ganze Beitrag").length ?? 0;
    expect(paragraphs()).toBeLessThan(10);
    fireEvent.click(screen.getByText("Show full message"));
    await waitFor(() => expect(screen.queryByText("Show full message")).toBeNull());
    expect(actions.fetchMessageDetails).toHaveBeenCalledWith("a1");
    expect(paragraphs()).toBeGreaterThan(25);
  });

  it("says so when the whole body could not be loaded, and offers it again", async () => {
    const fetchMessageDetails = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ text: full });
    render(
      <MessageRows
        mode="light"
        messages={[conversation[1]!]}
        actions={handlers({ fetchMessageDetails })}
      />
    );
    fireEvent.click(screen.getByText("Show full message"));
    await screen.findByText("Could not load the full message");
    fireEvent.click(screen.getByText("Could not load the full message"));
    await waitFor(() => expect(screen.queryByText(/Could not load/)).toBeNull());
  });

  it("copies the whole body, not the preview", async () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={[conversation[1]!]} actions={actions} />);
    fireEvent.click(within(row("a1")).getByLabelText("Copy response"));
    await waitFor(() => expect(actions.onCopy).toHaveBeenCalledWith(full));
  });

  it("starts an edit from the whole user message", async () => {
    const onBeginEdit = vi.fn();
    const actions = handlers({ onBeginEdit });
    render(<MessageRows mode="light" messages={[conversation[0]!]} actions={actions} />);
    fireEvent.click(within(row("u1")).getByLabelText("Edit message"));
    await waitFor(() => expect(onBeginEdit).toHaveBeenCalledWith("u1", full));
  });

  it("falls back to the plain deferred note when no loader is wired", () => {
    render(<MessageRows mode="light" messages={[conversation[1]!]} />);
    expect(screen.getByText("Full text on expand")).toBeDefined();
    expect(screen.queryByText("Show full message")).toBeNull();
  });
});
