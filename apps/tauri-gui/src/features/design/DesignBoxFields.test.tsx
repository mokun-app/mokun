// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { DesignBoxFields } from "./DesignBoxFields.js";

function fields(style: Record<string, string>) {
  const setStyle = vi.fn();
  const edit = {
    styleValue: (name: string) => style[name] ?? "",
    setStyle
  } as unknown as DesignEdit;
  render(
    <DesignBoxFields
      mode="light"
      edit={edit}
      field={{}}
      controls={["padding", "margin", "radius", "gap", "layout"]}
    />
  );
  return setStyle;
}

describe("DesignBoxFields", () => {
  it("shows a uniform padding as one number and writes it in pixels", () => {
    const setStyle = fields({ padding: "8px", margin: "0px", display: "flex" });
    const padding = screen.getByRole("spinbutton", { name: "Padding" }) as HTMLInputElement;
    expect(padding.value).toBe("8");
    fireEvent.change(padding, { target: { value: "20" } });
    expect(setStyle).toHaveBeenCalledWith("padding", "20px");
  });

  it("opens one field per side for a padding whose sides differ and changes one side", () => {
    const setStyle = fields({ padding: "12px 24px", margin: "0px" });
    const top = screen.getByRole("spinbutton", { name: "Padding · Top" }) as HTMLInputElement;
    const right = screen.getByRole("spinbutton", { name: "Padding · Right" }) as HTMLInputElement;
    expect([top.value, right.value]).toEqual(["12", "24"]);
    fireEvent.change(top, { target: { value: "4" } });
    expect(setStyle).toHaveBeenCalledWith("padding", "4px 24px 12px");
  });

  it("opens the sides on request and allows a negative margin", () => {
    const setStyle = fields({ padding: "8px", margin: "10px" });
    fireEvent.click(screen.getByRole("button", { name: "Set each side of Margin separately" }));
    const left = screen.getByRole("spinbutton", { name: "Margin · Left" });
    fireEvent.change(left, { target: { value: "-6" } });
    expect(setStyle).toHaveBeenCalledWith("margin", "10px 10px 10px -6px");
  });

  it("edits the corner radius and the gap, reading the first value of a two-value gap", () => {
    const setStyle = fields({ "border-radius": "6px", gap: "16px 8px" });
    const radius = screen.getByRole("spinbutton", { name: "Corner radius" }) as HTMLInputElement;
    const gap = screen.getByRole("spinbutton", { name: "Gap" }) as HTMLInputElement;
    expect([radius.value, gap.value]).toEqual(["6", "16"]);
    fireEvent.change(radius, { target: { value: "12" } });
    expect(setStyle).toHaveBeenCalledWith("border-radius", "12px");
    fireEvent.change(gap, { target: { value: "4" } });
    expect(setStyle).toHaveBeenCalledWith("gap", "4px");
  });

  it("leaves a value it cannot show as a number empty and untouched", () => {
    const setStyle = fields({ padding: "calc(1px + 2px)", "border-radius": "50%", gap: "normal" });
    for (const name of ["Padding", "Corner radius", "Gap"]) {
      expect((screen.getByRole("spinbutton", { name }) as HTMLInputElement).value, name).toBe("");
    }
    fireEvent.change(screen.getByRole("spinbutton", { name: "Gap" }), { target: { value: "" } });
    expect(setStyle).not.toHaveBeenCalled();
  });

  it("picks a display value", () => {
    const setStyle = fields({ display: "block" });
    fireEvent.click(screen.getByRole("button", { name: "Display" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "grid" }));
    expect(setStyle).toHaveBeenCalledWith("display", "grid");
  });
});
