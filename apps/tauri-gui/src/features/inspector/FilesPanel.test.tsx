// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { changesStub, uncommittedFiles } from "../chat/uncommitted-test-fixtures.js";
import { FilesPanel } from "./FilesPanel.js";

const listed = () => changesStub({ files: uncommittedFiles() });

describe("FilesPanel", () => {
  it("lists the files with their count and shows the clicked one elsewhere", () => {
    const onShowFile = vi.fn();
    render(
      <FilesPanel
        mode="light"
        changes={listed()}
        shownPath={null}
        onShowFile={onShowFile}
        onShowCommits={() => {}}
      />
    );
    expect(screen.getByText("2 changed files")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Show changes in src/a.ts"));
    expect(onShowFile).toHaveBeenCalledWith("src/a.ts");
    // The list stays the list: no diff, no discard here.
    expect(screen.getByLabelText("Show changes in new.md")).toBeDefined();
    expect(screen.queryByText("@@ -1,2 +1,2 @@")).toBeNull();
    expect(screen.queryByLabelText("Discard src/a.ts")).toBeNull();
  });

  it("leads to the commits with nothing left to commit, and not outside a repository", () => {
    const onShowCommits = vi.fn();
    const panel = (changes: ReturnType<typeof changesStub>) => (
      <FilesPanel
        mode="light"
        changes={changes}
        shownPath={null}
        onShowFile={() => {}}
        onShowCommits={onShowCommits}
      />
    );
    const { rerender } = render(panel(changesStub()));
    fireEvent.click(screen.getByRole("button", { name: "Commits" }));
    expect(onShowCommits).toHaveBeenCalledTimes(1);
    rerender(panel(changesStub({ notRepo: true })));
    expect(screen.queryByRole("button", { name: "Commits" })).toBeNull();
  });

  it("marks the row of the file the column stands at", () => {
    render(
      <FilesPanel
        mode="light"
        changes={listed()}
        shownPath="new.md"
        onShowFile={() => {}}
        onShowCommits={() => {}}
      />
    );
    expect(screen.getByLabelText("Show changes in new.md").getAttribute("aria-current")).toBe(
      "true"
    );
    expect(
      screen.getByLabelText("Show changes in src/a.ts").getAttribute("aria-current")
    ).toBeNull();
  });

  it("reports errors with a way on and emptiness without error", () => {
    const failed = changesStub({ error: "no repo here" });
    const { rerender } = render(
      <FilesPanel
        mode="light"
        changes={failed}
        shownPath={null}
        onShowFile={() => {}}
        onShowCommits={() => {}}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load the changes.");
    expect(screen.queryByLabelText("Reload")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(failed.reload).toHaveBeenCalledTimes(1);
    rerender(
      <FilesPanel
        mode="light"
        changes={changesStub()}
        shownPath={null}
        onShowFile={() => {}}
        onShowCommits={() => {}}
      />
    );
    expect(screen.queryByText("0 changed files")).toBeNull();
    expect(screen.getByText("No local changes.")).toBeDefined();
    rerender(
      <FilesPanel
        mode="light"
        changes={changesStub({ stashes: 2 })}
        shownPath={null}
        onShowFile={() => {}}
        onShowCommits={() => {}}
      />
    );
    expect(screen.getByText("No local changes.")).toBeDefined();
    expect(screen.getByText("2 stashes keep work put aside.")).toBeDefined();
  });

  it("shows the loading state while the first load is in flight", () => {
    const loading = changesStub({ loading: true });
    render(
      <FilesPanel
        mode="light"
        changes={loading}
        shownPath={null}
        onShowFile={() => {}}
        onShowCommits={() => {}}
      />
    );
    expect(screen.getByText("Checking project changes")).toBeDefined();
    expect((screen.getByLabelText("Reload") as HTMLButtonElement).disabled).toBe(true);
  });
});
