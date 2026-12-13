// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { FilesPanel, type FilesPanelProps } from "./FilesPanel.js";

const files = [
  {
    id: "src/a.ts",
    path: "src/a.ts",
    status: " M",
    patch: "@@ -1,2 +1,2 @@\n ctx\n-old\n+new",
    hunks: [
      {
        id: "hunk-0",
        header: "@@ -1,2 +1,2 @@",
        lines: [
          { raw: " ctx", kind: "context" as const },
          { raw: "-old", kind: "removed" as const },
          { raw: "+new", kind: "added" as const }
        ]
      }
    ],
    insertions: 1,
    deletions: 1,
    isUntracked: false
  },
  {
    id: "new.md",
    path: "new.md",
    status: "??",
    patch: "@@ -0,0 +1 @@\n+hello",
    hunks: [
      { id: "hunk-0", header: "@@ -0,0 +1 @@", lines: [{ raw: "+hello", kind: "added" as const }] }
    ],
    insertions: 1,
    deletions: 0,
    isUntracked: true
  }
];

function props(overrides: Partial<FilesPanelProps> = {}): FilesPanelProps {
  return {
    mode: "light",
    files,
    error: null,
    selectedFileId: "src/a.ts",
    onSelectFile: () => {},
    onDiscardFile: () => {},
    onDiscardHunk: () => {},
    onReload: () => {},
    ...overrides
  };
}

function confirmDiscard(): void {
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" }));
}

describe("FilesPanel", () => {
  it("lists files with status counts and expands hunks on selection", () => {
    const onSelect = vi.fn();
    render(<FilesPanel {...props({ selectedFileId: null, onSelectFile: onSelect })} />);
    expect(screen.getByText("2 changed files")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Show changes in src/a.ts"));
    expect(onSelect).toHaveBeenCalledWith("src/a.ts");
  });

  it("shows hunk lines with headers for the selected file", () => {
    render(<FilesPanel {...props()} />);
    expect(screen.getByText("@@ -1,2 +1,2 @@")).toBeDefined();
    expect(screen.getByText("-old")).toBeDefined();
    expect(screen.getByText("+new")).toBeDefined();
    // Untracked file offers file discard but no hunk discard.
    expect(screen.queryByLabelText("Discard hunk in new.md")).toBeNull();
  });

  it("drills from the list into one file at the full panel width and back", () => {
    const onSelect = vi.fn();
    render(<FilesPanel {...props({ selectedFileId: null, onSelectFile: onSelect })} />);
    expect(screen.queryByLabelText("Copy patch")).toBeNull();
    fireEvent.click(screen.getByLabelText("Show changes in src/a.ts"));
    // The list gives way to the detail: no second column beside it.
    expect(screen.queryByLabelText("Show changes in new.md")).toBeNull();
    expect(screen.getByLabelText("Copy patch")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Back to all changes"));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(screen.getByLabelText("Show changes in new.md")).toBeDefined();
  });

  it("scrolls diff lines inside their own box", () => {
    render(<FilesPanel {...props()} />);
    const line = screen.getByText("+new");
    expect(line.parentElement?.style.overflowX).toBe("auto");
  });

  it("opens the selected changed file through the workspace editor owner", () => {
    const onOpenFile = vi.fn();
    render(<FilesPanel {...props({ onOpenFile })} />);
    fireEvent.click(screen.getByLabelText("Open src/a.ts"));
    expect(onOpenFile).toHaveBeenCalledWith("src/a.ts");
  });

  it("discards hunks with exact reverse-apply bodies on confirm", () => {
    const onDiscardHunk = vi.fn();
    render(<FilesPanel {...props({ onDiscardHunk })} />);
    fireEvent.click(screen.getByLabelText("Discard hunk in src/a.ts"));
    expect(onDiscardHunk).not.toHaveBeenCalled();
    confirmDiscard();
    expect(onDiscardHunk).toHaveBeenCalledWith("src/a.ts", "@@ -1,2 +1,2 @@\n ctx\n-old\n+new");
  });

  it("discards files with the untracked flag on confirm", () => {
    const onDiscardFile = vi.fn();
    render(<FilesPanel {...props({ onDiscardFile, selectedFileId: null })} />);
    // Drill-down: select each file, discard from its detail, go back for the next.
    fireEvent.click(screen.getByLabelText("Show changes in new.md"));
    fireEvent.click(screen.getByLabelText("Discard new.md"));
    confirmDiscard();
    expect(onDiscardFile).toHaveBeenCalledWith("new.md", true);
    fireEvent.click(screen.getByLabelText("Back to all changes"));
    fireEvent.click(screen.getByLabelText("Show changes in src/a.ts"));
    fireEvent.click(screen.getByLabelText("Discard src/a.ts"));
    confirmDiscard();
    expect(onDiscardFile).toHaveBeenCalledWith("src/a.ts", false);
  });

  it("reports errors with reload and emptiness without error", () => {
    const onReload = vi.fn();
    const { rerender } = render(
      <FilesPanel
        {...props({ files: [], error: "no repo here", selectedFileId: null, onReload })}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load the changes.");
    expect(screen.queryByLabelText("Reload")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onReload).toHaveBeenCalledTimes(1);
    rerender(<FilesPanel {...props({ files: [], error: null, selectedFileId: null })} />);
    expect(screen.queryByText("0 changed files")).toBeNull();
    expect(screen.queryByText("Git working tree")).toBeNull();
    expect(screen.queryByText("Working tree clean")).toBeNull();
    expect(screen.getByText("No local changes.")).toBeDefined();
  });

  it("shows the Swift loading empty state while the first load is in flight", () => {
    render(<FilesPanel {...props({ files: [], error: null, loading: true })} />);
    expect(screen.getByText("Checking project changes")).toBeDefined();
    expect((screen.getByLabelText("Reload") as HTMLButtonElement).disabled).toBe(true);
  });
});
