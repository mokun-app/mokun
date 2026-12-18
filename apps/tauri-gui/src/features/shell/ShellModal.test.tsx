// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ShellModalHost, ShellModalSidebar, ShellModalSidebarGroupLabel } from "./ShellModal.js";
import { WINDOW_BACKDROP_ATTRIBUTE } from "../../ui/primitives/Dialog.js";

describe("ShellModalHost backdrop", () => {
  it("fades in itself, under no animated ancestor that would leave its blur nothing to see", () => {
    render(
      <ShellModalHost mode="light" label="Settings" onDismiss={() => {}}>
        <p>pane</p>
      </ShellModalHost>
    );
    const backdrops = document.querySelectorAll<HTMLElement>(`[${WINDOW_BACKDROP_ATTRIBUTE}]`);
    expect(backdrops).toHaveLength(1);
    const backdrop = backdrops[0]!;
    expect(backdrop.style.backdropFilter).toContain("blur(");
    expect(backdrop.classList.contains("cx-fade-in")).toBe(true);
    const animatedAncestors: string[] = [];
    for (let el = backdrop.parentElement; el && el !== document.body; el = el.parentElement) {
      for (const name of el.classList) if (name.startsWith("cx-")) animatedAncestors.push(name);
    }
    expect(animatedAncestors).toEqual([]);
  });
});

describe("ShellModalSidebarGroupLabel", () => {
  it("keeps its natural height inside the scrolling sidebar column", () => {
    render(
      <ShellModalSidebar mode="light" label="Settings">
        <ShellModalSidebarGroupLabel mode="light" title="This project · raytracing" topInset={14} />
      </ShellModalSidebar>
    );
    const labels = document.querySelectorAll<HTMLElement>("[data-sidebar-group-label]");
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      // An overflow-hidden flex item with the default shrink collapses to a few pixels.
      expect(label.style.flexShrink).toBe("0");
    }
  });

  it("names a truncated long title in a tooltip", () => {
    render(
      <ShellModalSidebar mode="light" label="Settings">
        <ShellModalSidebarGroupLabel mode="light" title="This project · a-very-long-project-name" />
      </ShellModalSidebar>
    );
    expect(screen.getByText("This project · a-very-long-project-name").title).toBe(
      "This project · a-very-long-project-name"
    );
  });
});
