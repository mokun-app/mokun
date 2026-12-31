// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Composer, type ComposerProps } from "./Composer.js";
import { EMPTY_TOOL_DIAGNOSTICS } from "../../domain/composer-tool-surface.js";

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    mode: "light",
    ready: true,
    generating: false,
    onSend: async () => ({ ok: true, queued: false }),
    onCancel: async () => {},
    toolDiagnostics: EMPTY_TOOL_DIAGNOSTICS,
    ...overrides
  };
}

describe("Composer approval mode", () => {
  it("hides the mode menu when the host cannot switch modes", () => {
    render(<Composer {...props({ approvalMode: "plan" })} />);
    expect(screen.queryByLabelText("Approval mode")).toBeNull();
  });

  it("shows the current mode and switches through the shared menu", async () => {
    const onSetApprovalMode = vi.fn(async () => ({ success: true }));
    const { container } = render(
      <Composer {...props({ approvalMode: "accept-edits", onSetApprovalMode })} />
    );
    const trigger = screen.getByLabelText("Approval mode");
    expect(trigger.textContent).toContain("Accept edits");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    // Sits left, beside "+" and ahead of the model chip.
    const labels = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(labels.indexOf("Add")).toBeLessThan(labels.indexOf("Approval mode"));
    expect(labels.indexOf("Approval mode")).toBeLessThan(labels.indexOf("Model and thinking"));

    fireEvent.click(trigger);
    const menu = screen.getByRole("menu", { name: "Approval mode" });
    const rows = Array.from(menu.querySelectorAll('[role="menuitemradio"]'));
    expect(
      rows.map((row) => row.firstElementChild?.nextElementSibling?.firstElementChild?.textContent)
    ).toEqual(["Ask before edits", "Accept edits", "Full auto", "Plan"]);
    // Every option explains itself on a second line; the menu says what it governs.
    expect(rows[1]?.textContent).toContain(
      "File edits, deletes and sandboxed commands run; riskier actions ask"
    );
    expect(rows[3]?.textContent).toContain("Read-only");
    expect(menu.textContent).toContain("How much the agent may do in this chat without asking.");
    expect(rows[1]?.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(rows[3]!);
    await waitFor(() => expect(onSetApprovalMode).toHaveBeenCalledWith("plan"));
    // A shared menu primitive, never a native select box.
    expect(container.querySelector("select")).toBeNull();
  });

  it("goes one mode on with Shift+Tab in the field", () => {
    const onSetApprovalMode = vi.fn(async () => ({ success: true }));
    const at = (approvalMode: "accept-edits" | "full-auto") => (
      <Composer {...props({ approvalMode, onSetApprovalMode })} />
    );
    const { rerender } = render(at("accept-edits"));
    const press = () =>
      fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Tab", shiftKey: true });
    press();
    expect(onSetApprovalMode).toHaveBeenLastCalledWith("plan");
    rerender(at("full-auto"));
    press();
    expect(onSetApprovalMode).toHaveBeenLastCalledWith("accept-edits");
  });

  it("does not resend the mode that is already active", () => {
    const onSetApprovalMode = vi.fn(async () => ({ success: true }));
    render(<Composer {...props({ approvalMode: "plan", onSetApprovalMode })} />);
    fireEvent.click(screen.getByLabelText("Approval mode"));
    const rows = screen.getAllByRole("menuitemradio");
    fireEvent.click(rows[3]!);
    expect(onSetApprovalMode).not.toHaveBeenCalled();
  });
});
