// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { DesignPackView } from "../../domain/design-catalog.js";
import { DesignLibrary } from "./DesignLibrary.js";

const system = (id: string, extra: Partial<DesignPackView["designSystems"][number]> = {}) => ({
  id,
  title: id.toUpperCase(),
  category: "",
  summary: "",
  swatches: [],
  ...extra
});

function pack(templateCount: number, systemCount: number): DesignPackView {
  return {
    available: true,
    outputTypes: [{ id: "deck", title: "Slides", icon: "presentation-chart" }],
    templates: Array.from({ length: templateCount }, (_, index) => ({
      id: `tpl-${index}`,
      outputType: "deck",
      title: index === 3 ? "Quarterly review" : `Layout ${index}`,
      description: ""
    })),
    designSystems: Array.from({ length: systemCount }, (_, index) =>
      system(`s${index}`, { category: index % 2 === 0 ? "Editorial" : "Minimal" })
    )
  };
}

function library(input: DesignPackView) {
  return render(
    <DesignLibrary
      mode="light"
      pack={input}
      projects={[
        { id: "p1", name: "Alpha site", design: { outputType: "deck" } },
        { id: "p2", name: "Beta site", design: { outputType: "deck" } }
      ]}
      covers={{}}
      loader={undefined}
      onOpen={() => {}}
      designSystem={null}
      onSelectSystem={() => {}}
      importing={false}
      onUseTemplate={() => {}}
    />
  );
}

describe("DesignLibrary", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("names the designs tab Designs: Projects now means the folders", () => {
    library(pack(2, 2));
    expect(screen.getByRole("radio", { name: "Designs" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Projects" })).toBeNull();
  });

  it("searches the templates by title", () => {
    library(pack(9, 2));
    fireEvent.click(screen.getByRole("radio", { name: "Templates" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search templates" }), {
      target: { value: "quarterly" }
    });
    expect(screen.getAllByRole("button", { name: "Quarterly review" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Layout 0" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search templates" }), {
      target: { value: "zzz" }
    });
    expect(screen.getByText("No template matches “zzz”.")).toBeTruthy();
  });

  it("offers the system search from seven systems, like the picker and the Mac", () => {
    const { unmount } = library(pack(0, 6));
    fireEvent.click(screen.getByRole("radio", { name: "Design systems" }));
    expect(screen.queryByRole("searchbox", { name: /Search design systems/i })).toBeNull();
    unmount();
    library(pack(0, 7));
    fireEvent.click(screen.getByRole("radio", { name: "Design systems" }));
    expect(screen.getByRole("searchbox", { name: /Search design systems/i })).toBeTruthy();
  });

  it("lays a section out as one grid and names the category on the card", () => {
    library(pack(0, 4));
    fireEvent.click(screen.getByRole("radio", { name: "Design systems" }));
    const grids = document.querySelectorAll('[role="radiogroup"] section > div');
    expect(grids).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "S0" }).textContent).toContain("Editorial");
    expect(screen.getByRole("radio", { name: "S1" }).textContent).toContain("Minimal");
  });

  it("remembers the order and the layout", () => {
    const { unmount } = library(pack(0, 0));
    fireEvent.click(screen.getByRole("button", { name: "Show as a list" }));
    fireEvent.click(screen.getByRole("button", { name: "Sort designs" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Name" }));
    unmount();
    library(pack(0, 0));
    expect(
      screen.getByRole("button", { name: "Show as a list" }).getAttribute("aria-pressed")
    ).toBe("true");
    expect(screen.getByRole("button", { name: "Sort designs" }).textContent).toContain("Name");
  });
});
