// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportDeps, ImportManageDeps } from "./import-deps.js";
import { ImportedAssistantsSettings } from "./ImportedAssistantsSettings.js";

afterEach(cleanup);

const batch = {
  batchId: "b1",
  app: "chatgpt" as const,
  createdAt: "2026-12-01T10:00:00Z",
  counts: { memories: 3, projects: 2, chats: 9 }
};

function manageDeps(over: Partial<ImportManageDeps> = {}): ImportManageDeps {
  return {
    status: vi.fn(async () => ({
      batches: [batch],
      learning: { batchId: "b1", done: 2, total: 9 }
    })),
    undo: vi.fn(async () => ({ success: true, removed: { memories: 3, chats: 9, projects: 2 } })),
    ...over
  };
}

describe("ImportedAssistantsSettings", () => {
  it("lists a batch with its learning progress and undoes it after asking", async () => {
    const manage = manageDeps();
    render(<ImportedAssistantsSettings mode="light" deps={null} manage={manage} />);
    await screen.findByText("3 memories, 2 projects and 9 chats");
    expect(screen.getByText("Learning from your chats: 2 of 9")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo import" }));
    expect(screen.getByText("Undo this import?")).toBeTruthy();
    expect(
      screen.getByText(
        "Mokun removes the 3 memories, 2 projects and 9 chats it brought in. Your own chats stay."
      )
    ).toBeTruthy();
    expect(manage.undo).not.toHaveBeenCalled();

    const buttons = screen.getAllByRole("button", { name: "Undo import" });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(manage.undo).toHaveBeenCalledWith("b1"));
    await screen.findByText("Import undone.");
  });

  it("shows no list when nothing was imported yet and opens the flow in a dialog", async () => {
    const manage = manageDeps({ status: vi.fn(async () => ({ batches: [] })) });
    const deps = {
      previewPaste: vi.fn(),
      pick: null,
      drop: null,
      commit: vi.fn(),
      context: vi.fn(async () => ({ model: null, chatSpaceMemory: false })),
      openUrl: vi.fn(),
      forget: vi.fn()
    } as unknown as ImportDeps;
    render(<ImportedAssistantsSettings mode="light" deps={deps} manage={manage} />);
    await waitFor(() => expect(manage.status).toHaveBeenCalled());
    expect(screen.queryByText("Imported from other assistants")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import…" }));
    expect(
      await screen.findByRole("heading", { name: "Bring what other assistants know" })
    ).toBeTruthy();
  });
});
