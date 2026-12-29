// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakeDesignEdit } from "../../test/design-edit-fake.js";
import { DesignPageSelection, DesignPageStyle } from "./DesignPageContent.js";

const edit = fakeDesignEdit;

const target = {
  anchor: {
    selector: "h1",
    label: "h1 · Ride Vienna",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  },
  text: "Ride Vienna",
  style: {}
};

const tokens = [
  { name: "--accent", value: "#d9480f", kind: "color" as const },
  { name: "--ink", value: "#111111", kind: "color" as const },
  { name: "--radius", value: "8px", kind: "length" as const }
];

describe("DesignPageSelection", () => {
  it("names the element and quotes its text, then shows the sections in order", () => {
    render(<DesignPageSelection mode="light" edit={edit({ target })} />);
    expect(screen.getByRole("heading", { name: "Heading" })).toBeTruthy();
    expect(screen.getByText("“Ride Vienna”")).toBeTruthy();
    const sections = screen
      .getAllByRole("region")
      .map((region) => region.getAttribute("aria-label"));
    expect(sections).toEqual(["Text", "Color", "Spacing", "Corners", "More options"]);
    expect(screen.getByRole("button", { name: "Bold" })).toBeTruthy();
    expect(screen.getByLabelText("Alignment")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Keep" })).toBeNull();
  });

  it("shows the corner radius and keeps gap and layout behind a closed More options", () => {
    render(<DesignPageSelection mode="light" edit={edit({ target })} />);
    expect(screen.getByLabelText("Corner radius")).toBeTruthy();
    expect(screen.queryByLabelText("Gap")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByLabelText("Gap")).toBeTruthy();
  });

  it("gives a box no Text section and no excerpt", () => {
    const box = { anchor: { ...target.anchor, label: "div" }, style: {} };
    render(<DesignPageSelection mode="light" edit={edit({ target: box })} />);
    expect(screen.queryByRole("region", { name: "Text" })).toBeNull();
    expect(screen.queryByText(/“/)).toBeNull();
    expect(screen.getByRole("region", { name: "Spacing" })).toBeTruthy();
  });
});

describe("DesignPageStyle", () => {
  const systems = {
    list: [{ id: "calm", title: "Calm", category: "", summary: "", swatches: ["#123456"] }],
    selected: "calm",
    onSelect: vi.fn()
  };
  const page = (extra: Partial<Parameters<typeof DesignPageStyle>[0]> = {}) =>
    render(
      <DesignPageStyle
        mode="light"
        edit={edit({ tokens })}
        pageLabel="Landing"
        picksOnClick
        lock={null}
        systems={null}
        {...extra}
      />
    );

  it("heads the page, tips how to pick, and shows the page's colors as swatches", () => {
    page();
    expect(screen.getByRole("heading", { name: "Page" })).toBeTruthy();
    expect(screen.getByText("Landing · applies to the whole page")).toBeTruthy();
    expect(screen.getByText(/Click something on the page to change just that/)).toBeTruthy();
    const look = screen.getByRole("region", { name: "Look" });
    expect(within(look).getByLabelText("accent")).toBeTruthy();
    expect(within(look).getByLabelText("ink")).toBeTruthy();
    expect(within(look).queryByLabelText("radius")).toBeNull();
  });

  it("leaves the tip out while a click does not pick (Comment or Operate mode)", () => {
    page({ picksOnClick: false });
    expect(screen.queryByText(/Click something on the page/)).toBeNull();
  });

  it("writes a swatch's new color into its token", () => {
    const setToken = vi.fn();
    page({ edit: edit({ tokens, setToken }) });
    fireEvent.change(screen.getByLabelText("accent"), { target: { value: "#00ff00" } });
    expect(setToken).toHaveBeenCalledWith("--accent", "#00ff00");
  });

  it("keeps every token behind a closed 'All colors and sizes' that counts them", () => {
    page();
    expect(screen.queryByLabelText("--radius")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All colors and sizes 3" }));
    expect(screen.getByLabelText("--radius")).toBeTruthy();
  });

  it("shows Controls only when the page declares tweaks", () => {
    page();
    expect(screen.queryByRole("region", { name: "Controls" })).toBeNull();
    const tweak = {
      id: "density",
      label: "Density",
      kind: "range" as const,
      var: "--density",
      min: 0.8,
      max: 1.4,
      step: 0.05,
      unit: "",
      value: 1
    };
    page({ edit: edit({ tokens, tweaks: [tweak] }) });
    expect(screen.getByRole("region", { name: "Controls" })).toBeTruthy();
  });

  it("is one design-system row: the current system, its name and Change…", () => {
    page({ systems });
    expect(screen.getByText("Calm")).toBeTruthy();
    expect(
      screen.queryByText("The design system this design follows from its next change on")
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change…" }));
    expect(
      screen.getByText("The design system this design follows from its next change on")
    ).toBeTruthy();
    fireEvent.click(screen.getAllByText("Calm").at(-1)!);
    expect(systems.onSelect).toHaveBeenCalledWith("calm");
  });

  it("calls a design without a system None", () => {
    page({ systems: { ...systems, selected: null } });
    expect(screen.getByText("None")).toBeTruthy();
  });

  it("has no Save or Cancel: changes are written on their own", () => {
    page();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("says why the page's values wait, or that it has none", () => {
    const { unmount } = page({ lock: "An earlier version is shown" });
    expect(screen.getByText("An earlier version is shown")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Look" })).toBeNull();
    unmount();
    page({ edit: edit({ hasTokens: false }) });
    expect(screen.getByText(/no colors or sizes to fine-tune/)).toBeTruthy();
  });
});
