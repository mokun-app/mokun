// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SkillHookApprovalsSettings } from "./SkillHookApprovalsSettings.js";
import { readSkillHookApprovals, shortSkillHookHash } from "../../domain/settings-extras.js";

const HASH = `sha256:${"ab12cd34ef56".padEnd(64, "0")}`;

const APPROVALS = [
  { skillId: "format-guard", trustHash: HASH, sourceDir: "/ws/.mokun/skills/format-guard" },
  { skillId: "lint-on-save", trustHash: HASH }
];

describe("SkillHookApprovalsSettings", () => {
  it("lists approvals with skill id, package path and short hash", async () => {
    const actions = { load: vi.fn().mockResolvedValue(APPROVALS), revoke: vi.fn() };
    render(<SkillHookApprovalsSettings mode="light" actions={actions} />);

    const list = await screen.findByRole("list", { name: "Approved skill hooks" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("format-guard");
    expect(rows[0]?.textContent).toContain("/ws/.mokun/skills/format-guard");
    expect(rows[0]?.textContent).toContain("sha256 ab12cd34ef56");
    expect(rows[1]?.textContent).toContain("Package path not recorded");
  });

  it("revokes with skillId after confirming in an alert, then refreshes", async () => {
    const actions = {
      load: vi.fn().mockResolvedValueOnce(APPROVALS).mockResolvedValueOnce(APPROVALS.slice(1)),
      revoke: vi.fn().mockResolvedValue(true)
    };
    render(<SkillHookApprovalsSettings mode="light" actions={actions} />);

    fireEvent.click(await screen.findByRole("button", { name: "Revoke format-guard" }));
    expect(actions.revoke).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Revoke" })
    );

    await waitFor(() => expect(actions.revoke).toHaveBeenCalledWith("format-guard"));
    await waitFor(() => expect(actions.load).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("format-guard")).toBeNull());
    expect((await screen.findByRole("status")).textContent).toMatch(/revoked/i);
  });

  it("shows the empty state when nothing is approved", async () => {
    const actions = { load: vi.fn().mockResolvedValue([]), revoke: vi.fn() };
    render(<SkillHookApprovalsSettings mode="dark" actions={actions} />);
    expect(await screen.findByText(/No skill hooks approved/i)).toBeTruthy();
  });

  it("shows a load error", async () => {
    const actions = {
      load: vi.fn().mockRejectedValue(new Error("Skill hooks are not available in this runtime")),
      revoke: vi.fn()
    };
    render(<SkillHookApprovalsSettings mode="light" actions={actions} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/not available/i);
    expect(screen.queryByText(/No skill hooks approved/i)).toBeNull();
  });

  it("shows a revoke error and keeps the row", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue(APPROVALS),
      revoke: vi.fn().mockRejectedValue(new Error("Method not allowed"))
    };
    render(<SkillHookApprovalsSettings mode="light" actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke lint-on-save" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Revoke" })
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/Method not allowed/);
    expect(screen.getByText("lint-on-save")).toBeTruthy();
  });
});

describe("readSkillHookApprovals", () => {
  it("reads the runtime SkillHookApproval rows and drops malformed ones", () => {
    expect(
      readSkillHookApprovals([
        { skillId: "a", trustHash: HASH, sourceDir: "/pkg/a" },
        { skillId: "b", trustHash: HASH, sourceDir: "" },
        { trustHash: HASH },
        "junk"
      ])
    ).toEqual([
      { skillId: "a", trustHash: HASH, sourceDir: "/pkg/a" },
      { skillId: "b", trustHash: HASH }
    ]);
    expect(readSkillHookApprovals({ approvals: [] })).toEqual([]);
    expect(shortSkillHookHash(HASH)).toBe("ab12cd34ef56");
  });
});
