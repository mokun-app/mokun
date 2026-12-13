// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ShellModalSidebar, ShellModalSidebarGroupLabel } from "./ShellModal.js";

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
