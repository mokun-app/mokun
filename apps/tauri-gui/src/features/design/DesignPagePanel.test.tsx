// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignPagePanel, type DesignPanelTabs } from "./DesignPagePanel.js";

function panel(extra: Partial<Parameters<typeof DesignPagePanel>[0]> = {}) {
  const props = {
    mode: "light" as const,
    tabs: { value: "change", openComments: 0, onChange: vi.fn() } as DesignPanelTabs,
    width: 300,
    overlay: false,
    dragMaximum: 440,
    onWidth: vi.fn(),
    ...extra
  };
  render(
    <DesignPagePanel {...props}>
      <p>Panel content</p>
    </DesignPagePanel>
  );
  return props;
}

describe("DesignPagePanel", () => {
  it("has three fixed tabs and no title row or close button", () => {
    panel();
    const tabs = screen.getByRole("radiogroup", { name: "Panel tabs" });
    expect(
      within(tabs)
        .getAllByRole("radio")
        .map((tab) => tab.textContent)
    ).toEqual(["Change", "Comments", "History"]);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(screen.getByText("Panel content")).toBeTruthy();
  });

  it("counts the open comments on the Comments tab and reports a tab press", () => {
    const onChange = vi.fn();
    panel({ tabs: { value: "comments", openComments: 3, onChange } });
    expect(screen.getByRole("radio", { name: "Comments · 3" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("radio", { name: "History" }));
    expect(onChange).toHaveBeenCalledWith("history");
  });

  it("carries its resolved width, with an edge to drag it", () => {
    panel({ width: 352 });
    const root = screen.getByRole("complementary", { name: "Page panel" });
    expect(root.style.getPropertyValue("--cx-page-panel-w")).toBe("352px");
    const handle = screen.getByRole("separator", { name: "Resize page panel" });
    expect(handle.getAttribute("aria-valuemax")).toBe("440");
    expect(handle.getAttribute("aria-valuemin")).toBe("260");
  });

  it("lies over the page's edge when it does not fit beside it", () => {
    panel({ overlay: true });
    const root = screen.getByRole("complementary", { name: "Page panel" });
    expect(root.style.position).toBe("absolute");
  });
});
