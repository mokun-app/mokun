// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { WorktreePick } from "../../domain/session-worktree.js";
import { WorktreeStartPicker } from "./WorktreeStartPicker.js";

afterEach(cleanup);

function Picker({ branch }: { branch: string | null }) {
  const [pick, setPick] = useState<WorktreePick | null>(null);
  return (
    <>
      <WorktreeStartPicker mode="light" branch={branch} pick={pick} onPick={setPick} />
      <output>{JSON.stringify(pick)}</output>
    </>
  );
}

const open = (): void => {
  fireEvent.click(screen.getByRole("button", { name: /Where this chat works/ }));
};

describe("WorktreeStartPicker", () => {
  it("starts on the project folder, with no branch field", () => {
    render(<Picker branch="main" />);
    expect(screen.getByRole("button", { name: /Project folder/ })).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
    open();
    expect(screen.getByText("Changes your files directly, on main")).toBeDefined();
  });

  it("leaves the branch out of the line when it is unknown", () => {
    render(<Picker branch={null} />);
    open();
    expect(screen.getByText("Changes your files directly")).toBeDefined();
  });

  it("asks for an optional branch name once a new worktree is picked", () => {
    render(<Picker branch="main" />);
    open();
    fireEvent.click(screen.getByText("New worktree"));
    fireEvent.change(screen.getByRole("textbox", { name: "Branch name (optional)" }), {
      target: { value: "fix-login" }
    });
    expect(screen.getByRole("status").textContent).toBe('{"branchName":"fix-login"}');
  });
});
