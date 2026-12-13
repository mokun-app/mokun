import { describe, expect, it, vi } from "vitest";
import { chatProjectMenuEntries } from "./chat-project-menu.js";

function labels(entries: ReturnType<typeof chatProjectMenuEntries>): string[] {
  return entries.map((entry) =>
    entry.kind === "separator" ? "-" : (entry as { label: string }).label
  );
}

function actions() {
  return {
    newChat: vi.fn(),
    newAutomation: vi.fn(),
    moveUp: vi.fn(),
    moveDown: vi.fn(),
    settings: vi.fn(),
    togglePin: vi.fn(),
    reveal: vi.fn(),
    copyPath: vi.fn(),
    archive: vi.fn(),
    remove: vi.fn()
  };
}

describe("chatProjectMenuEntries", () => {
  it("lists the project actions, then Archive and Delete behind one divider", () => {
    expect(labels(chatProjectMenuEntries({ name: "Alpha" }, actions()))).toEqual([
      "New chat in Alpha",
      "New automation in Alpha",
      "Project settings…",
      "Pin to top",
      "Move up",
      "Move down",
      "Reveal project storage",
      "Copy project storage path",
      "-",
      "Archive project",
      "Delete project…"
    ]);
  });

  it("offers a move only where the project has room to move", () => {
    const { moveUp: _up, moveDown: _down, ...rest } = actions();
    const entries = labels(chatProjectMenuEntries({ name: "Alpha" }, rest));
    expect(entries).not.toContain("Move up");
    expect(entries).not.toContain("Move down");
  });

  it("offers no Archive for a project that cannot be archived", () => {
    const { archive: _archive, ...rest } = actions();
    expect(labels(chatProjectMenuEntries({ name: "Alpha" }, rest))).not.toContain(
      "Archive project"
    );
  });

  it("offers Unpin for a pinned project and no Delete when the project must stay", () => {
    const { remove: _remove, ...rest } = actions();
    const entries = chatProjectMenuEntries({ name: "Alpha", pinned: true }, rest);
    expect(labels(entries)).toContain("Unpin");
    expect(labels(entries)).not.toContain("Delete project…");
  });

  it("runs the action of the picked item", () => {
    const given = actions();
    const entries = chatProjectMenuEntries({ name: "Alpha" }, given);
    for (const entry of entries) if (entry.kind === "item") entry.onSelect();
    expect(given.newChat).toHaveBeenCalledOnce();
    expect(given.newAutomation).toHaveBeenCalledOnce();
    expect(given.moveUp).toHaveBeenCalledOnce();
    expect(given.moveDown).toHaveBeenCalledOnce();
    expect(given.togglePin).toHaveBeenCalledOnce();
    expect(given.archive).toHaveBeenCalledOnce();
    expect(given.remove).toHaveBeenCalledOnce();
  });
});
