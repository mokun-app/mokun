// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ProjectHooksPayload } from "../../domain/project-hooks.js";
import { ProjectHooksPage } from "./ProjectHooksPage.js";

const hook = (id: string, command: string, on = true) => ({ id, event: "Stop", command, on });
const hooks: ProjectHooksPayload = {
  path: "/work/.mokun/hooks.json",
  json: "{}",
  enabled: true,
  sources: [
    {
      id: "managed",
      kind: "managed",
      path: "/managed.json",
      state: "trusted",
      hooks: [hook("m", "audit")]
    },
    {
      id: "project",
      kind: "project",
      path: "/work/.mokun/hooks.json",
      state: "trusted",
      hooks: [hook("a", "./check.sh"), hook("b", "./format.sh", false)]
    },
    {
      id: "claude-1",
      kind: "claude",
      path: "/home/ada/.claude/settings.json",
      state: "changed",
      hash: "sha256:1",
      hooks: [hook("c", "./notify.sh")]
    }
  ],
  skipped: ["PreToolUse (Task)"]
};

async function page(shown: ProjectHooksPayload = hooks) {
  const actions = {
    load: vi.fn().mockResolvedValue(shown),
    save: vi.fn(),
    allow: vi.fn().mockResolvedValue({
      ...shown,
      sources: shown.sources.map(({ hash: _shown, ...source }) => ({ ...source, state: "trusted" }))
    }),
    turn: vi.fn().mockResolvedValue({ ...shown, enabled: false }),
    loadSkillApprovals: vi
      .fn()
      .mockResolvedValueOnce([{ skillId: "format-guard", trustHash: "sha256:0" }])
      .mockResolvedValue([]),
    revokeSkillApproval: vi.fn().mockResolvedValue(true)
  };
  render(<ProjectHooksPage mode="light" actions={actions} homeDir="/home/ada" />);
  await screen.findByRole("switch", { name: "Run hooks in this project" });
  return actions;
}

describe("ProjectHooksPage", () => {
  it("groups the hooks by who declares them and names what never runs", async () => {
    await page();
    const claude = within(screen.getByRole("region", { name: "Claude Code" }));
    expect(claude.getByText("~/.claude/settings.json")).toBeTruthy();
    expect(claude.getByText(/Changed since you allowed them/)).toBeTruthy();
    expect(screen.getByText(/never run: PreToolUse \(Task\)/)).toBeTruthy();
    // The organization's hooks carry no switch.
    const managed = within(screen.getByRole("region", { name: "From your organization" }));
    expect(managed.queryByRole("switch")).toBeNull();
  });

  it("allows one source exactly as shown", async () => {
    const actions = await page();
    // Nothing that waits for the user looks switched on.
    expect(screen.queryByRole("switch", { name: "./notify.sh" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Allow hooks" }));
    await waitFor(() => expect(actions.allow).toHaveBeenCalledWith("claude-1", "sha256:1"));
    await screen.findByRole("switch", { name: "./notify.sh" });
    expect(screen.queryByRole("button", { name: "Allow hooks" })).toBeNull();
  });

  it("switches one hook, then all of them", async () => {
    const actions = await page();
    fireEvent.click(screen.getByRole("switch", { name: "./format.sh" }));
    await waitFor(() => expect(actions.turn).toHaveBeenCalledWith("b", true));
    const one = screen.getByRole("switch", { name: "./check.sh" }) as HTMLButtonElement;
    await waitFor(() => expect(one.disabled).toBe(true));
    await waitFor(() =>
      expect(
        (screen.getByRole("switch", { name: "Run hooks in this project" }) as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    fireEvent.click(screen.getByRole("switch", { name: "Run hooks in this project" }));
    await waitFor(() => expect(actions.turn).toHaveBeenLastCalledWith(null, true));
  });

  it("shows why an answer was refused and what is on disk now", async () => {
    const actions = await page();
    actions.allow.mockRejectedValue(new Error("These hooks changed"));
    fireEvent.click(screen.getByRole("button", { name: "Allow hooks" }));
    expect((await screen.findByRole("alert")).textContent).toContain("These hooks changed");
    await waitFor(() => expect(actions.load).toHaveBeenCalledTimes(2));
  });

  it("offers the editor where a project has no hooks yet", async () => {
    await page({ ...hooks, sources: [], skipped: [] });
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));
    expect(await screen.findByLabelText("Project hooks JSON")).toBeTruthy();
  });

  it("takes a skill's consent back after asking", async () => {
    const actions = await page();
    const skills = within(await screen.findByRole("region", { name: "Skills" }));
    fireEvent.click(skills.getByRole("button"));
    expect(actions.revokeSkillApproval).not.toHaveBeenCalled();
    const alert = within(screen.getByRole("alertdialog"));
    fireEvent.click(alert.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(actions.revokeSkillApproval).toHaveBeenCalledWith("format-guard"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Skills" })).toBeNull());
  });
});
