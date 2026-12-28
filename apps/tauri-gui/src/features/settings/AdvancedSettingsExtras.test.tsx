// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdvancedSettingsExtras } from "./AdvancedSettingsExtras.js";

describe("AdvancedSettingsExtras", () => {
  it("resets after confirming in an alert", async () => {
    const actions = { reset: vi.fn().mockResolvedValue({ maxTurns: 1 }) };
    render(<AdvancedSettingsExtras mode="light" actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /Reset settings to defaults/i }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(actions.reset).toHaveBeenCalled());
    expect((await screen.findByRole("status")).textContent).toMatch(/reset to defaults/i);
  });
});
