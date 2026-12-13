// @vitest-environment jsdom
import { useState, type JSX } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SegmentedControl } from "./SegmentedControl.js";

type Level = "none" | "read" | "all";

function Levels(): JSX.Element {
  const [value, setValue] = useState<Level>("read");
  return (
    <SegmentedControl<Level>
      mode="light"
      label="Access for Linear"
      value={value}
      onChange={setValue}
      segments={[
        { value: "none", label: "Off", title: "Off" },
        { value: "read", label: "Read only", title: "Read only" },
        { value: "all", label: "Everything", title: "Everything" }
      ]}
    />
  );
}

describe("SegmentedControl", () => {
  it("is a named radiogroup whose radios carry their names", () => {
    render(<Levels />);
    const group = screen.getByRole("radiogroup", { name: "Access for Linear" });
    expect(group).toBeDefined();
    expect(screen.getByRole("radio", { name: "Read only" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(screen.getByRole("radio", { name: "Off" }).getAttribute("tabindex")).toBe("-1");
  });

  it("moves selection and focus with the arrow keys, wrapping, plus Home and End", () => {
    render(<Levels />);
    const group = screen.getByRole("radiogroup");
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Everything" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Everything" }));
    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: "Off" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "ArrowUp" });
    expect(screen.getByRole("radio", { name: "Everything" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.keyDown(group, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Off" }));
    fireEvent.keyDown(group, { key: "End" });
    expect(screen.getByRole("radio", { name: "Everything" }).getAttribute("aria-checked")).toBe(
      "true"
    );
  });
});
