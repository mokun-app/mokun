// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChoiceGroup } from "./ChoiceGroup.js";

describe("ChoiceGroup", () => {
  it("marks the selected option and dispatches changes", () => {
    const onSelect = vi.fn();
    render(
      <ChoiceGroup
        mode="light"
        label="Theme"
        options={[
          { id: "light", label: "Light" },
          { id: "dark", label: "Dark" }
        ]}
        selected="light"
        onSelect={onSelect}
      />
    );
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
    screen.getByRole("radio", { name: "Dark" }).click();
    expect(onSelect).toHaveBeenCalledWith("dark");
  });
});
