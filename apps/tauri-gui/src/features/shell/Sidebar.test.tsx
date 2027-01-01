// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Sidebar } from "./Sidebar.js";
import type { SidebarProps } from "./Sidebar.js";

const sessions = [
  { id: "a", title: "Alpha", updatedAt: 2 },
  { id: "b", title: null, updatedAt: 1 }
];

function props(overrides: Partial<SidebarProps> = {}): SidebarProps {
  return {
    mode: "light",
    workspaceName: "demo",
    activeModal: null,
    sessions,
    selectedSessionId: "a",
    onSelectSession: () => {},
    onRenameSession: () => {},
    onDeleteSession: () => {},
    onCreateSession: () => {},
    onOpenSettings: () => {},
    onOpenCustomize: () => {},
    ...overrides
  };
}

describe("Sidebar", () => {
  it("renders the switcher card with composed session rows", () => {
    const onSelect = vi.fn();
    render(<Sidebar {...props({ onSelectSession: onSelect })} />);
    expect(screen.getByText("demo")).toBeDefined();
    expect(screen.getByText("Alpha")).toBeDefined();
    // Null titles fall back instead of rendering blank rows.
    expect(screen.getByText("Untitled chat")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Untitled chat,/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("names the Settings shortcut in the footer tooltip", () => {
    render(<Sidebar {...props()} />);
    expect(screen.getByRole("button", { name: "Settings" }).title).toBe("Settings (⌘,)");
  });

  it("marks the selected row with aria-current", () => {
    render(<Sidebar {...props({ mode: "dark" })} />);
    expect(screen.getByRole("button", { name: /^Alpha,/ }).getAttribute("aria-current")).toBe(
      "true"
    );
    expect(
      screen.getByRole("button", { name: /^Untitled chat,/ }).getAttribute("aria-current")
    ).toBeNull();
  });

  it("renders the switcher's default subtitle and connection dot", () => {
    render(<Sidebar {...props({ workspacePath: "/home/dev/dev/mokun", connection: "ready" })} />);
    expect(screen.getByText("Project memory on")).toBeDefined();
    expect(screen.getByLabelText("Connected")).toBeDefined();
  });

  it("shows project context in the switcher subtitle", () => {
    render(<Sidebar {...props({ activeProjectSubtitle: "2 docs, 1 paths" })} />);
    expect(screen.getByText("2 docs, 1 paths")).toBeDefined();
  });

  it("renders the New chat action row and forwards creation", () => {
    const onCreate = vi.fn();
    render(<Sidebar {...props({ onCreateSession: onCreate })} />);
    fireEvent.click(screen.getByLabelText("New chat"));
    expect(onCreate).toHaveBeenCalled();
  });

  it("keeps project switching in the switcher instead of duplicating project rows", () => {
    const onSelectProject = vi.fn();
    render(
      <Sidebar
        {...props({
          projects: [{ id: "p1", name: "Research", workspaceRoot: "/projects/research" }],
          onSelectProject
        })}
      />
    );
    expect(screen.queryByText("Research")).toBeNull();
    fireEvent.click(screen.getByLabelText("Switch chat project"));
    fireEvent.click(screen.getByText("Research"));
    expect(onSelectProject).toHaveBeenCalledWith("p1");
  });

  it("shows a destination row for each handler it is given", () => {
    const destinations = {
      current: null,
      onOpenProjects: vi.fn(),
      onOpenLibrary: vi.fn(),
      onOpenAgents: vi.fn(),
      onOpenSkills: vi.fn(),
      onOpenConnectors: vi.fn()
    };
    const { rerender } = render(<Sidebar {...props({ destinations })} />);
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(destinations.onOpenLibrary).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Automations" }));
    expect(destinations.onOpenAgents).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Skills & Plugins" }));
    expect(destinations.onOpenSkills).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Connectors" }));
    expect(destinations.onOpenConnectors).toHaveBeenCalled();
    // The rows sit in this order: Library, Automations, Skills, Connectors.
    const order = ["Library", "Automations", "Skills & Plugins", "Connectors"].map((name) =>
      screen.getByRole("button", { name })
    );
    order.slice(1).forEach((row, index) => {
      expect(order[index]!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    });
    // Runs waiting on the user count on the Automations row.
    rerender(<Sidebar {...props({ destinations: { ...destinations, agentsWaiting: 2 } })} />);
    expect(screen.getByLabelText("2 waiting or unread")).toBeDefined();
    // The Code tab wires every row but the Library.
    const { onOpenLibrary: _library, ...codeRows } = destinations;
    rerender(<Sidebar {...props({ destinations: codeRows })} />);
    expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
    for (const name of ["Automations", "Skills & Plugins", "Connectors"]) {
      expect(screen.getByRole("button", { name })).toBeDefined();
    }
    rerender(<Sidebar {...props()} />);
    expect(screen.queryByRole("button", { name: "Projects" })).toBeNull();
  });

  it("shows no sentence with no sessions", () => {
    render(<Sidebar {...props({ sessions: [], selectedSessionId: null })} />);
    expect(screen.queryByText("No chats yet")).toBeNull();
  });

  it("forwards rename and confirmed delete intents", () => {
    const onRename = vi.fn();
    const onDelete = vi.fn();
    render(<Sidebar {...props({ onRenameSession: onRename, onDeleteSession: onDelete })} />);
    const row = screen.getByRole("button", { name: /^Alpha,/ });
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    expect(screen.getByLabelText("Session title")).toBeDefined();
    fireEvent.keyDown(screen.getByLabelText("Session title"), { key: "Escape" });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Alpha,/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("a");
    expect(onRename).not.toHaveBeenCalled();
  });

  it("opens Settings from the one footer row and Project settings from the switcher", () => {
    const openSettings = vi.fn();
    const openCustomize = vi.fn();
    render(
      <Sidebar
        {...props({
          onOpenSettings: openSettings,
          onOpenCustomize: openCustomize,
          workspacePath: "/work/demo"
        })}
      />
    );
    expect(screen.queryByRole("button", { name: "Customize" })).toBeNull();
    const row = screen.getByRole("button", { name: "Settings" });
    expect(row.textContent).not.toContain("⌘,");
    fireEvent.click(row);
    expect(openSettings).toHaveBeenCalled();
    expect(openCustomize).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: /Open workspace folder|Switch chat project/ })
    );
    fireEvent.click(screen.getByRole("menuitem", { name: /Project settings…/ }));
    expect(openCustomize).toHaveBeenCalled();
  });

  it("marks the Settings row while Settings is open", () => {
    const { rerender } = render(<Sidebar {...props({ activeModal: "settings" })} />);
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe(
      "page"
    );
    rerender(<Sidebar {...props({ activeModal: null })} />);
    expect(
      screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")
    ).toBeNull();
  });
});
