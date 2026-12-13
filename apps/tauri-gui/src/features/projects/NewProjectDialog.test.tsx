// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NewProjectDialog } from "./NewProjectDialog.js";

describe("NewProjectDialog", () => {
  it("keeps Create disabled until named, then calls onCreate and closes", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<NewProjectDialog mode="light" onCreate={onCreate} onClose={onClose} />);

    const create = screen.getByRole("button", { name: /create/i }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Research" } });
    expect(create.disabled).toBe(false);
    create.click();

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({
        name: "Research",
        summary: "",
        icon: "folder",
        color: "amber"
      })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("surfaces a creation failure", async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error("disk full"));
    render(<NewProjectDialog mode="dark" onCreate={onCreate} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "X" } });
    screen.getByRole("button", { name: /create/i }).click();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("disk full"));
  });

  it("creates on Return and cancels on Escape", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<NewProjectDialog mode="light" onCreate={onCreate} onClose={onClose} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "Research" } });
    fireEvent.submit(name.closest("form") as HTMLFormElement);
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    onClose.mockClear();
    fireEvent.keyDown(name, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
