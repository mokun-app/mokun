// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WorkspaceSwitcher, popoverPlacement } from "./WorkspaceSwitcher.js";

function baseProps() {
  return {
    mode: "light" as const,
    workspaceName: "Mokun Chat",
    workspacePath: "/data/chat",
    onCopyPath: vi.fn(),
    onReveal: vi.fn()
  };
}

describe("popoverPlacement", () => {
  it("fits a narrow sidebar inside its edges with the arrow still on the card", () => {
    const placed = popoverPlacement(270, 135);
    expect(placed.left).toBeGreaterThanOrEqual(8);
    expect(placed.left + placed.width).toBeLessThanOrEqual(270 - 8);
    expect(placed.arrowX).toBe(135 - placed.left);
  });

  it("keeps the full width and a centred popover when the sidebar is wide", () => {
    expect(popoverPlacement(420, 210)).toEqual({ width: 300, left: 60, arrowX: 150 });
  });
});

describe("WorkspaceSwitcher", () => {
  it("lists the chat projects in its popover", () => {
    const props = baseProps();
    render(
      <WorkspaceSwitcher
        {...props}
        projects={[
          {
            id: "default-chat",
            name: "Mokun Chat",
            isSharedChatSpace: true,
            summary: "",
            documentCount: 0,
            readOnlyPathCount: 0,
            instructionMarker: "Instructions"
          }
        ]}
        onOpenProjects={vi.fn()}
        onNewProject={vi.fn()}
        onSelectProject={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch chat project" }));
    expect(screen.getByRole("dialog", { name: "Chat project switcher" })).toBeDefined();
    expect(screen.getByText("Instructions")).toBeDefined();
    expect(screen.getByRole("menuitem", { name: "Reveal project storage" })).toBeDefined();
    expect(screen.getByRole("menuitem", { name: "Copy project storage path" })).toBeDefined();
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy project storage path" }));
    expect(props.onCopyPath).toHaveBeenCalled();
  });
});
