// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PROJECT_HOOKS_TEMPLATE, ProjectHooksDialog } from "./ProjectHooksDialog.js";

describe("ProjectHooksDialog", () => {
  it("loads hooks, inserts the template, and saves JSON", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue({ path: "/ws/.mokun/hooks.json", json: "{}" }),
      save: vi.fn().mockResolvedValue({
        path: "/ws/.mokun/hooks.json",
        json: PROJECT_HOOKS_TEMPLATE
      })
    };
    render(<ProjectHooksDialog mode="light" actions={actions} onClose={vi.fn()} />);
    await waitFor(() => expect(actions.load).toHaveBeenCalled());
    expect(screen.getByTitle("/ws/.mokun/hooks.json")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Insert template/i }));
    const editor = screen.getByLabelText("Project hooks JSON");
    expect((editor as HTMLTextAreaElement).value).toContain("PreToolUse");

    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(actions.save).toHaveBeenCalled());
    expect(actions.save.mock.calls[0]?.[0]).toContain("PreToolUse");
    expect((await screen.findByRole("status")).textContent).toMatch(/Hooks saved/i);
  });
});
