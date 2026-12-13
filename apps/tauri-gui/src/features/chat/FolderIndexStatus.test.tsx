import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { INDEXING_WIRE } from "../../test/fixtures/folder-index.js";
import { ComposerFolderChip } from "./ComposerFolderChip.js";

afterEach(() => cleanup());

/** The index details sit behind the chip's caret menu. */
function openIndexDetails(): void {
  fireEvent.click(screen.getByRole("button", { name: "Working folder options" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /Index and transcription/ }));
}

describe("working-folder chip with index state (Phase 10)", () => {
  it("shows the percentage, expands the details and pauses / opens through callbacks", () => {
    const onPause = vi.fn();
    const onOpen = vi.fn();
    render(
      <ComposerFolderChip
        mode="light"
        path="/Users/me/Projekt"
        indexProgress={INDEXING_WIRE}
        onSetIndexPaused={onPause}
        onOpenFile={onOpen}
      />
    );
    expect(screen.getByText("25 %")).toBeTruthy();
    expect(screen.getByRole("group").getAttribute("aria-label")).toBe(
      "Projekt: 25 percent searchable"
    );
    openIndexDetails();
    expect(screen.getByText("Preparing Projekt")).toBeTruthy();
    expect(screen.getByText("about 21 min left")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(onPause).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("/Users/me/Projekt/archiv/alt.xls");
  });

  it("stays a plain folder chip without a scalar", () => {
    render(<ComposerFolderChip mode="dark" path="/Users/me/Projekt" />);
    expect(screen.getByRole("group").getAttribute("aria-label")).toBe("Working folder");
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("says Index ready explicitly and keeps the skipped-file notices after the pass", () => {
    render(
      <ComposerFolderChip
        mode="light"
        path="/Users/me/Projekt"
        indexProgress={{
          ...INDEXING_WIRE,
          stage: "ready",
          errors: { count: 0, first: [] },
          skipped: { cloudOnlyFiles: 212, cloudOnlyBytes: 1, limitReached: true, maxFiles: 5000 }
        }}
      />
    );
    openIndexDetails();
    expect(screen.getByTestId("folder-index-status").textContent).toBe("Index ready");
    const notices = screen.getByTestId("folder-index-notices");
    expect(notices.textContent).toContain(
      "212 files are only in the cloud and are not downloaded."
    );
    expect(notices.textContent).toContain("Only the first 5,000 files are indexed.");
  });

  it("labels a paused index and offers Resume", () => {
    const onPause = vi.fn();
    render(
      <ComposerFolderChip
        mode="light"
        path="/Users/me/Projekt"
        indexProgress={{ ...INDEXING_WIRE, stage: "paused" }}
        onSetIndexPaused={onPause}
      />
    );
    openIndexDetails();
    expect(screen.getByTestId("folder-index-status").textContent).toBe("Paused");
    expect(screen.queryByTestId("folder-index-notices")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(onPause).toHaveBeenCalledWith(false);
  });
});
