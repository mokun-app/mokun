// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignTweakView } from "../../domain/design-tweaks.js";
import { DesignTweakRow } from "./DesignTweakRow.js";

function edit(drafts: Record<string, string | number | boolean> = {}) {
  const setTweak = vi.fn();
  return {
    setTweak,
    edit: { tweakDraft: (id: string) => drafts[id], setTweak } as unknown as DesignEdit
  };
}

const density: DesignTweakView = {
  id: "density",
  label: "Dichte",
  kind: "range",
  var: "--density",
  min: 0.8,
  max: 1.4,
  step: 0.05,
  unit: "",
  value: 1
};
const spacing: DesignTweakView = {
  ...density,
  id: "spacing",
  label: "Abstand",
  unit: "px",
  min: 0,
  max: 48,
  step: 4,
  value: 16
};
const hero: DesignTweakView = {
  id: "hero",
  label: "Hero",
  kind: "select",
  attribute: "data-hero",
  options: [
    { label: "Geteilt", value: "split" },
    { label: "Zentriert", value: "centered" }
  ],
  value: "split"
};

describe("DesignTweakRow", () => {
  it("draws a range as a slider with its value and unit, and writes the number it is moved to", () => {
    const { edit: state, setTweak } = edit({ spacing: 24 });
    render(<DesignTweakRow mode="light" tweak={spacing} edit={state} />);
    expect(screen.getByText("24px")).toBeTruthy();
    const slider = screen.getByRole("slider", { name: "Abstand" }) as HTMLInputElement;
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(["0", "48", "4", "24"]);
    fireEvent.change(slider, { target: { value: "32" } });
    expect(setTweak).toHaveBeenCalledWith("spacing", 32);
  });

  it("shows the page's own value when nothing was moved", () => {
    render(<DesignTweakRow mode="light" tweak={density} edit={edit().edit} />);
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("draws few options side by side in the page's language and writes the picked value", () => {
    const { edit: state, setTweak } = edit();
    render(<DesignTweakRow mode="light" tweak={hero} edit={state} />);
    const group = screen.getByRole("radiogroup", { name: "Hero" });
    expect(group.textContent).toContain("Geteilt");
    fireEvent.click(screen.getByRole("radio", { name: "Zentriert" }));
    expect(setTweak).toHaveBeenCalledWith("hero", "centered");
  });

  it("puts many options into a menu", () => {
    const many: DesignTweakView = {
      ...hero,
      options: ["a", "b", "c", "d"].map((value) => ({ label: `Option ${value}`, value }))
    };
    const { edit: state, setTweak } = edit();
    render(<DesignTweakRow mode="light" tweak={many} edit={state} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hero" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Option c" }));
    expect(setTweak).toHaveBeenCalledWith("hero", "c");
  });

  it("draws a toggle as a switch that flips the value", () => {
    const motion: DesignTweakView = {
      id: "motion",
      label: "Bewegung",
      kind: "toggle",
      attribute: "data-motion",
      value: false
    };
    const { edit: state, setTweak } = edit();
    render(<DesignTweakRow mode="light" tweak={motion} edit={state} />);
    const toggle = screen.getByRole("switch", { name: "Bewegung" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(setTweak).toHaveBeenCalledWith("motion", true);
  });

  it("draws a color as a color well", () => {
    const accent: DesignTweakView = {
      id: "accent",
      label: "Akzent",
      kind: "color",
      var: "--accent",
      value: "#ff6a00"
    };
    const { edit: state, setTweak } = edit();
    render(<DesignTweakRow mode="light" tweak={accent} edit={state} />);
    const well = screen.getByLabelText("Akzent") as HTMLInputElement;
    expect(well.value).toBe("#ff6a00");
    fireEvent.change(well, { target: { value: "#112233" } });
    expect(setTweak).toHaveBeenCalledWith("accent", "#112233");
  });
});
