// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignSystemChoices } from "./DesignSystemPicker.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";

const systems: DesignSystemView[] = [
  { id: "own", title: "Mine", category: "", summary: "", swatches: [], imported: true },
  { id: "pack", title: "Packed", category: "", summary: "", swatches: [] }
];

function choices(onRename: (id: string, title: string) => Promise<boolean>) {
  render(
    <DesignSystemChoices
      mode="light"
      systems={systems}
      selected={null}
      onSelect={vi.fn()}
      onRemove={vi.fn()}
      onRename={onRename}
      importing={false}
    />
  );
}

describe("renaming an imported design system", () => {
  it("offers rename on imported cards only", () => {
    choices(vi.fn(async () => true));
    expect(screen.getAllByLabelText("Rename Mine")).toHaveLength(1);
    expect(screen.queryByLabelText("Rename Packed")).toBeNull();
  });

  it("sends the trimmed title on Enter and shows it at once", async () => {
    let settle: (ok: boolean) => void = () => {};
    const onRename = vi.fn(() => new Promise<boolean>((resolve) => (settle = resolve)));
    choices(onRename);
    fireEvent.click(screen.getByLabelText("Rename Mine"));
    const field = screen.getByLabelText("Name");
    fireEvent.change(field, { target: { value: "  Brand  " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("own", "Brand");
    expect(screen.getByRole("radio", { name: "Brand" })).toBeDefined();
    settle(false);
    // A refusal puts the old title back.
    await waitFor(() => expect(screen.getByRole("radio", { name: "Mine" })).toBeDefined());
  });

  it("leaves the title alone on Escape or an unchanged name", () => {
    const onRename = vi.fn(async () => true);
    choices(onRename);
    fireEvent.click(screen.getByLabelText("Rename Mine"));
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" });
    fireEvent.click(screen.getByLabelText("Rename Mine"));
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    expect(onRename).not.toHaveBeenCalled();
  });
});
