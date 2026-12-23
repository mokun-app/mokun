// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AllowedCommandsSettings } from "./AllowedCommandsSettings.js";

describe("AllowedCommandsSettings", () => {
  it("lists commands, adds parsed prefixes, and removes", async () => {
    const load = vi.fn().mockResolvedValue(["git"]);
    const add = vi.fn().mockResolvedValue({ success: true });
    const remove = vi.fn().mockResolvedValue({ success: true });
    render(<AllowedCommandsSettings mode="light" actions={{ load, add, remove }} />);
    expect(await screen.findByText("git")).toBeDefined();

    fireEvent.change(screen.getByLabelText("Add allowed command"), {
      target: { value: "npm, pnpm" }
    });
    fireEvent.click(screen.getByText("Add"));
    await waitFor(() => expect(add).toHaveBeenCalledWith(["npm", "pnpm"]));

    fireEvent.click(screen.getByLabelText("Remove git"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(["git"]));
  });

  it("surfaces a failed add", async () => {
    render(
      <AllowedCommandsSettings
        mode="dark"
        actions={{
          load: vi.fn().mockResolvedValue([]),
          add: vi.fn().mockResolvedValue({ success: false, reason: "blocked" }),
          remove: vi.fn()
        }}
      />
    );
    await screen.findByText("No commands allowed");
    fireEvent.change(screen.getByLabelText("Add allowed command"), { target: { value: "rm" } });
    fireEvent.click(screen.getByText("Add"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("blocked"));
    expect((screen.getByLabelText("Add allowed command") as HTMLInputElement).value).toBe("rm");
  });

  it("keeps a long command on one truncated line with the full text as tooltip", async () => {
    const command = `curl -s https://example.test/${"a".repeat(300)}`;
    render(
      <AllowedCommandsSettings
        mode="light"
        actions={{
          load: vi.fn().mockResolvedValue([command]),
          add: vi.fn(),
          remove: vi.fn()
        }}
      />
    );
    const text = await screen.findByText(command);
    expect(text.getAttribute("title")).toBe(command);
    expect(text.style.whiteSpace).toBe("nowrap");
    expect(text.style.textOverflow).toBe("ellipsis");
    expect(text.style.overflow).toBe("hidden");
  });
});
