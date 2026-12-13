// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignSystemChoices, DesignSystemPicker } from "./DesignSystemPicker.js";

const systems = [{ id: "calm", title: "Calm", category: "", summary: "", swatches: ["#123456"] }];

describe("DesignSystemPicker as the composer's chip", () => {
  it("opens a popover with the systems and closes it on a choice", () => {
    const onSelect = vi.fn();
    render(
      <DesignSystemPicker
        mode="light"
        variant="chip"
        systems={systems}
        selected={null}
        onSelect={onSelect}
        importing={false}
      />
    );
    const button = screen.getByRole("button", { name: "Design system" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByText("Calm"));
    expect(onSelect).toHaveBeenCalledWith("calm");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("DesignSystemChoices", () => {
  it("lists the systems inline and reports a choice", () => {
    const onSelect = vi.fn();
    render(
      <DesignSystemChoices
        mode="light"
        systems={systems}
        selected={null}
        onSelect={onSelect}
        importing={false}
        explainer={false}
      />
    );
    expect(screen.queryByText(/Set up a design system so every project/)).toBeNull();
    fireEvent.click(screen.getByText("Calm"));
    expect(onSelect).toHaveBeenCalledWith("calm");
  });
});
