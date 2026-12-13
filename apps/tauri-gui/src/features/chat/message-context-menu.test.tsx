// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MessageRows, type MessageActionHandlers } from "./MessageRows.js";
import { fakeReadAloudController } from "../../application/speech/speech-test-kit.js";
import { stopReadAloud } from "./read-aloud.js";

const kit = vi.hoisted(() => ({ controller: null as unknown }));

vi.mock("../../application/speech/speech-defaults.js", () => ({
  readAloudController: () => kit.controller
}));

beforeEach(() => {
  kit.controller = fakeReadAloudController();
});

afterEach(() => {
  cleanup();
  stopReadAloud();
  vi.unstubAllGlobals();
});

const base = { createdAt: 0 };

// `actions` as the runtime sends them for a chat-surface transcript.
const conversation = [
  { ...base, id: "u1", order: 1, role: "user", text: "First question", actions: ["edit", "fork"] },
  { ...base, id: "a1", order: 2, role: "assistant", text: "First **answer**", actions: ["fork"] },
  { ...base, id: "u2", order: 3, role: "user", text: "Second question", actions: ["edit", "fork"] },
  {
    ...base,
    id: "a2",
    order: 4,
    role: "assistant",
    text: "Second **answer**",
    actions: ["regenerate"]
  }
];

function handlers(): MessageActionHandlers {
  return {
    onCopy: vi.fn(),
    onRegenerate: vi.fn(),
    onEdit: vi.fn(),
    onRewind: vi.fn(),
    onFork: vi.fn()
  };
}

/** The focusable element that owns the menu: the answer's stack, or the user row. */
const rowBody = (id: string, role: "user" | "assistant"): HTMLElement =>
  document
    .getElementById(`message-${id}`)!
    .querySelector<HTMLElement>(
      role === "user" ? '[data-role="user"]' : '[data-role="assistant"] [tabindex="0"]'
    )!;
const labels = (): string[] =>
  screen.queryAllByRole("menuitem").map((item) => item.textContent!.replace(/[-]/g, "").trim());

describe("message context menu", () => {
  it("offers copy, copy as markdown, read aloud and regenerate on the latest answer", () => {
    const actions = handlers();
    render(
      <MessageRows mode="light" messages={conversation} actions={actions} readAloudAvailable />
    );
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    expect(labels()).toEqual([
      "Copy response",
      "Copy as Markdown",
      "Read aloud",
      "Regenerate response"
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: /Regenerate response/ }));
    expect(actions.onRegenerate).toHaveBeenCalledWith("u2", "a2");
  });

  it("offers fork instead of regenerate on an older answer and leaves out read aloud without speech", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.contextMenu(rowBody("a1", "assistant"));
    expect(labels()).toEqual(["Copy response", "Copy as Markdown", "Fork from here"]);
    fireEvent.click(screen.getByRole("menuitem", { name: /Fork from here/ }));
    expect(actions.onFork).toHaveBeenCalledWith("u1");
  });

  it("copies the answer's text and its markdown", async () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy response" }));
    expect(actions.onCopy).toHaveBeenCalledWith("Second **answer**");
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy as Markdown" }));
    await waitFor(() => expect(actions.onCopy).toHaveBeenCalledTimes(2));
    expect(actions.onCopy).toHaveBeenLastCalledWith("Second **answer**");
  });

  it("copies an answer with its formatting where the host offers it", () => {
    const actions = { ...handlers(), onCopyRich: vi.fn() };
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy response" }));
    expect(actions.onCopyRich).toHaveBeenCalledWith("Second **answer**");
    expect(actions.onCopy).not.toHaveBeenCalled();
  });

  it("copies the highlighted text first, and names the whole-message entry", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    const row = rowBody("u2", "user");
    const text = row.querySelector("[data-selectable]")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 6);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.contextMenu(row);
    expect(labels()).toEqual(["Copy", "Copy message", "Fork from here"]);
    fireEvent.click(screen.getAllByRole("menuitem", { name: "Copy" })[0]!);
    expect(actions.onCopy).toHaveBeenCalledWith("Second");
    window.getSelection()!.removeAllRanges();
  });

  it("reads the answer aloud from the menu", () => {
    render(
      <MessageRows mode="light" messages={conversation} actions={handlers()} readAloudAvailable />
    );
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Read aloud" }));
    fireEvent.contextMenu(rowBody("a2", "assistant"));
    expect(screen.getByRole("menuitem", { name: "Stop reading" })).toBeDefined();
  });

  it("offers copy and fork on a user message", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.contextMenu(rowBody("u2", "user"));
    expect(labels()).toEqual(["Copy", "Fork from here"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect(actions.onCopy).toHaveBeenCalledWith("Second question");
    fireEvent.contextMenu(rowBody("u2", "user"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Fork from here/ }));
    expect(actions.onFork).toHaveBeenCalledWith("u2");
  });

  it("stays closed on a row that has no handlers", () => {
    render(<MessageRows mode="light" messages={conversation} />);
    fireEvent.contextMenu(
      document.getElementById("message-a2")!.querySelector('[data-role="assistant"]')!
    );
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens from the keyboard on a focused row", () => {
    render(<MessageRows mode="light" messages={conversation} actions={handlers()} />);
    const target = rowBody("a2", "assistant");
    expect(target.tabIndex).toBe(0);
    fireEvent.keyDown(target, { key: "F10", shiftKey: true });
    expect(screen.getByRole("menu")).toBeDefined();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(target, { key: "ContextMenu" });
    expect(screen.getByRole("menu")).toBeDefined();
  });
});
