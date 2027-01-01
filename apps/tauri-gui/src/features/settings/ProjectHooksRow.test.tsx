// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ProjectHooksRow } from "./ProjectHooksRow.js";

const hooksJson = (event: string, command: string): string =>
  JSON.stringify({ hooks: { [event]: [{ hooks: [{ type: "command", command }] }] } });

function row(trust: "trusted" | "untrusted" = "trusted") {
  const actions = {
    load: vi.fn().mockResolvedValue({
      path: "/work/.mokun/hooks.json",
      json: hooksJson("PreToolUse", "./check.sh"),
      trust: { state: trust }
    }),
    save: vi.fn(),
    trustImported: vi.fn(),
    loadSkillApprovals: vi
      .fn()
      .mockResolvedValueOnce([{ skillId: "format-guard", trustHash: "sha256:0" }])
      .mockResolvedValue([]),
    revokeSkillApproval: vi.fn().mockResolvedValue(true)
  };
  render(<ProjectHooksRow mode="light" actions={actions} />);
  return actions;
}

describe("ProjectHooksRow", () => {
  it("counts what runs and lists each command with who declared it", async () => {
    row();
    expect(await screen.findByText("2 active")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Hooks/ }));
    const lines = within(screen.getByRole("list", { name: "Hooks" })).getAllByRole("listitem");
    expect(lines[0]!.textContent).toContain("./check.sh");
    expect(lines[1]!.textContent).toContain("format-guard");
  });

  it("does not count a hooks file that is not approved, and says so", async () => {
    row("untrusted");
    expect(await screen.findByText("1 active")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Hooks/ }));
    expect(screen.getByText(/Not approved/)).toBeTruthy();
  });

  it("leads from the closed row to the approval of imported hooks", async () => {
    const actions = row();
    actions.load.mockResolvedValue({
      path: "/work/.mokun/hooks.json",
      json: "{}",
      imported: {
        sources: ["/work/.claude/settings.json"],
        json: hooksJson("Stop", "./tests.sh"),
        trust: { state: "untrusted", hooksHash: "sha256:1" },
        skipped: ["PreToolUse (Task)"]
      }
    });
    cleanup();
    render(<ProjectHooksRow mode="light" actions={actions} />);
    expect(await screen.findByText("Not approved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Hooks/ }));
    expect(screen.getByText(/never run: PreToolUse \(Task\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review and approve…" }));
    expect(
      await within(screen.getByRole("dialog")).findByRole("button", {
        name: /Approve imported hooks/
      })
    ).toBeTruthy();
  });

  it("takes a skill's consent back after asking", async () => {
    const actions = row();
    await screen.findByText("2 active");
    fireEvent.click(screen.getByRole("button", { name: /Hooks/ }));
    const list = screen.getByRole("list", { name: "Hooks" });
    fireEvent.click(within(list).getByRole("button"));
    expect(actions.revokeSkillApproval).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Revoke" })
    );
    await waitFor(() => expect(actions.revokeSkillApproval).toHaveBeenCalledWith("format-guard"));
    expect(await screen.findByText("1 active")).toBeTruthy();
  });

  it("opens the project's file for editing", async () => {
    row();
    await screen.findByText("2 active");
    fireEvent.click(screen.getByRole("button", { name: /Hooks/ }));
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));
    expect(await screen.findByLabelText("Project hooks JSON")).toBeTruthy();
  });
});
