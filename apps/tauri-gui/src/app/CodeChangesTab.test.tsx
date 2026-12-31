// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { changesStub, uncommittedFiles } from "../features/chat/uncommitted-test-fixtures.js";
import { CodeChangesTab } from "./CodeHomeTabs.js";

function show() {
  const changes = changesStub({ files: uncommittedFiles() });
  const onOpenFile = vi.fn();
  render(<CodeChangesTab mode="light" changes={changes} onOpenFile={onOpenFile} />);
  return { changes, onOpenFile };
}

function confirmDiscard(): void {
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" }));
}

describe("the home's Changes tab", () => {
  it("unfolds a file in place, without comments", () => {
    const { changes } = show();
    expect(changes.follow).toHaveBeenCalledWith("project");
    expect(screen.queryByText("new")).toBeNull();
    fireEvent.click(screen.getByTitle("src/a.ts"));
    expect(screen.getByRole("region", { name: "a.ts" }).textContent).toContain("new");
    expect(screen.queryByRole("button", { name: "Comment on line 2" })).toBeNull();
    expect(screen.queryByText("hello")).toBeNull();
    fireEvent.click(screen.getByTitle("src/a.ts"));
    expect(screen.queryByText("new")).toBeNull();
  });

  it("discards a hunk with the exact reverse-apply body, after asking", () => {
    const { changes } = show();
    fireEvent.click(screen.getByTitle("src/a.ts"));
    fireEvent.click(screen.getByLabelText("Discard hunk in src/a.ts"));
    expect(changes.discardHunk).not.toHaveBeenCalled();
    confirmDiscard();
    expect(changes.discardHunk).toHaveBeenCalledWith(
      "src/a.ts",
      "@@ -1,2 +1,2 @@\n ctx\n-old\n+new"
    );
  });

  it("offers no hunk discard for an untracked file, and discards it whole", () => {
    const { changes } = show();
    fireEvent.click(screen.getByTitle("new.md"));
    expect(screen.queryByLabelText("Discard hunk in new.md")).toBeNull();
    fireEvent.click(screen.getByLabelText("Discard new.md"));
    expect(screen.getByRole("alertdialog").textContent).toContain("It will be deleted");
    confirmDiscard();
    expect(changes.discardFile).toHaveBeenCalledWith("new.md", true);
  });

  it("copies a file's patch and opens it in the editor", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { onOpenFile } = show();
    fireEvent.click(screen.getAllByLabelText("Copy patch")[1]!);
    expect(writeText).toHaveBeenCalledWith("@@ -0,0 +1 @@\n+hello\n");
    expect(await screen.findByRole("status")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Open src/a.ts"));
    expect(onOpenFile).toHaveBeenCalledWith("src/a.ts");
  });
});
