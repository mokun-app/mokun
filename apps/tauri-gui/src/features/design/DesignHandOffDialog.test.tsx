// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DesignHandOffDialog } from "./DesignHandOffDialog.js";

const targets = [
  { project: { id: "p1", name: "Atlas", updatedAt: 1 }, isOrigin: true },
  { project: { id: "p2", name: "Borealis", updatedAt: 2 }, isOrigin: false }
];

describe("DesignHandOffDialog", () => {
  it("moves the chat project choice with the arrow keys", () => {
    const onSelect = vi.fn();
    render(
      <DesignHandOffDialog
        mode="light"
        designName="Landing"
        targets={targets as never}
        selectedId="p1"
        onSelect={onSelect}
        phase={{ kind: "choosing" }}
        onConfirm={vi.fn()}
        onOpenProject={vi.fn()}
        onClose={vi.fn()}
      />
    );
    const first = screen.getByRole("radio", { name: /Atlas/ });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /Borealis/ }));
    expect(onSelect).toHaveBeenCalledWith("p2");
  });

  it("names the finished copy's button after what it opens", () => {
    const base = {
      mode: "light" as const,
      designName: "Landing",
      targets: targets as never,
      selectedId: "p1",
      onSelect: vi.fn(),
      onConfirm: vi.fn(),
      onOpenProject: vi.fn(),
      onClose: vi.fn()
    };
    const withPage = render(
      <DesignHandOffDialog
        {...base}
        phase={{
          kind: "done",
          projectName: "Atlas",
          path: "library/Landing",
          openRef: "library/Landing/pages/home/index.html"
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Show page" }));
    expect(base.onOpenProject).toHaveBeenCalledTimes(1);
    withPage.unmount();
    render(
      <DesignHandOffDialog
        {...base}
        phase={{ kind: "done", projectName: "Atlas", path: "library/Landing" }}
      />
    );
    expect(screen.getByRole("button", { name: "Open project" })).toBeTruthy();
  });
});
