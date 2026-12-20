// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SkillsView, type SkillActions } from "./SkillsView.js";

const entries = [
  { id: "plan", name: "Plan", description: "Plans", scope: "global" as const },
  {
    id: "mine",
    name: "Mine",
    description: "Local",
    scope: "project" as const,
    projectEnabled: false
  }
];

describe("SkillsView in a project", () => {
  it("shows origin and a project switch, without registry tabs", async () => {
    const setEnabled = vi.fn(async () => true);
    const actions: SkillActions = {
      list: async () => entries,
      deleteSkill: async () => true,
      setEnabled
    };
    render(
      <SkillsView
        mode="light"
        actions={actions}
        registryActions={{} as never}
        projectScope
        initialInstallScope="project"
      />
    );
    expect(await screen.findByText("In this project")).toBeTruthy();
    expect(screen.queryByText("Browse")).toBeNull();
    const mine = screen.getByRole("switch", { name: "Turn Mine on or off in this project" });
    expect(mine.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(mine);
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith("mine", true));
    await waitFor(() => expect(mine.getAttribute("aria-checked")).toBe("true"));
    expect(screen.queryByLabelText("Delete skill Plan")).toBeNull();
  });
});
