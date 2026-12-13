// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatDeleteDialog } from "./ChatDeleteDialog.js";
import { ChatDeleteFilesProvider, type ChatDeleteFilesPort } from "./ChatDeleteFilesContext.js";

afterEach(cleanup);

const plain = {
  title: "Delete this chat?",
  message: "“Plan” will be deleted.",
  cancel: "Cancel",
  confirm: "Delete"
};

function show(port: ChatDeleteFilesPort | null, onConfirm = vi.fn()) {
  render(
    <ChatDeleteFilesProvider value={port}>
      <ChatDeleteDialog
        mode="light"
        sessionId="s1"
        title="Delete chat"
        plain={plain}
        onDismiss={vi.fn()}
        onConfirm={onConfirm}
      />
    </ChatDeleteFilesProvider>
  );
  return onConfirm;
}

const files = [
  {
    id: "artifacts/plan",
    name: "plan",
    ref: "artifacts/plan/index.html",
    kept: false,
    canKeep: true
  },
  { id: "library/deck", name: "deck", ref: "library/deck/deck.pptx", kept: true, canKeep: false }
];

describe("delete chat", () => {
  it("keeps the plain confirmation for a chat without files", async () => {
    const onConfirm = show({ list: async () => [], keep: vi.fn() });
    await screen.findByRole("alertdialog", { name: "Delete this chat?" });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("keeps the plain confirmation when the runtime cannot list the files", async () => {
    show({ list: async () => null, keep: vi.fn() });
    await screen.findByRole("alertdialog", { name: "Delete this chat?" });
  });

  it("lists what stays and what goes, and keeps a file before the chat is deleted", async () => {
    const keep = vi.fn().mockResolvedValue(null);
    const onConfirm = show({ list: async () => files, keep });
    const dialog = await screen.findByRole("dialog", { name: "Delete chat" });
    expect(within(dialog).getByText("will be deleted with this chat")).toBeDefined();
    expect(within(dialog).getByText("stays in the project")).toBeDefined();
    expect(within(dialog).getByRole("button", { name: "Delete chat and 1 file" })).toBeDefined();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save to project" }));
    await waitFor(() => expect(keep).toHaveBeenCalledWith("s1", "artifacts/plan/index.html"));
    const confirm = await within(dialog).findByRole("button", { name: "Delete chat" });
    expect(within(dialog).getAllByText("stays in the project")).toHaveLength(2);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalled();
  });

  it("shows the runtime's reason when a keep is refused and leaves the file to be deleted", async () => {
    show({ list: async () => files, keep: vi.fn().mockResolvedValue("The chat is busy.") });
    const dialog = await screen.findByRole("dialog", { name: "Delete chat" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save to project" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("The chat is busy.");
    expect(within(dialog).getByText("will be deleted with this chat")).toBeDefined();
  });
});
