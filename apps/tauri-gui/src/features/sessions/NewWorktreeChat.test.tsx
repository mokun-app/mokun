// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { uiText } from "../../i18n/ui-text.js";
import { NewWorktreeChat } from "./NewWorktreeChat.js";

afterEach(cleanup);

function open(onCreate = vi.fn(() => Promise.resolve(null))) {
  const view = render(
    <div data-testid="sidebar" style={{ position: "relative", zIndex: 1 }}>
      <NewWorktreeChat mode="light" onCreate={onCreate} />
    </div>
  );
  fireEvent.click(screen.getByRole("button", { name: uiText("sessions.worktree.newChat") }));
  return { onCreate, view };
}

describe("NewWorktreeChat", () => {
  it("renders the dialog through the body, outside the sidebar's stacking context", () => {
    const { view } = open();
    const dialog = screen.getByRole("dialog");
    expect(view.getByTestId("sidebar").contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it("focuses the branch field on open so Enter creates the chat", async () => {
    const { onCreate } = open();
    const field = screen.getByRole("textbox", { name: uiText("sessions.worktree.branchName") });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "fix-login" } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith("fix-login"));
  });
});
