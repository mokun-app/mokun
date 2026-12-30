// @vitest-environment jsdom
import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { InspectorPanel } from "../../application/inspector-slots.js";
import { Inspector } from "./Inspector.js";
import { InspectorRail } from "./InspectorRail.js";

const panels = {
  overview: <div>overview</div>,
  agents: <div>agents</div>,
  folder: <div>folder</div>,
  changes: <div>changes</div>,
  runlog: <div>runlog</div>
};

interface ShellOptions {
  surface?: "chat" | "code";
  runLogAvailable?: boolean;
  agentsAvailable?: boolean;
  gitAvailable?: boolean;
  badges?: Partial<Record<InspectorPanel, number>>;
  folderAvailable?: boolean;
  unread?: Partial<Record<InspectorPanel, boolean>>;
  onSelect?: (panel: InspectorPanel) => void;
}

function availability(options: ShellOptions) {
  return {
    folderAvailable: options.folderAvailable ?? false,
    gitAvailable: options.gitAvailable ?? false,
    agentsAvailable: options.agentsAvailable ?? false,
    runLogAvailable: options.runLogAvailable ?? false
  };
}

function shell(activePanel: InspectorPanel | null, options: ShellOptions = {}): JSX.Element {
  return (
    <Inspector
      mode="light"
      surface={options.surface ?? "code"}
      availability={availability(options)}
      activePanel={activePanel}
      onSelectPanel={options.onSelect ?? (() => {})}
      panels={panels}
      unread={options.unread ?? {}}
      badges={options.badges ?? {}}
    />
  );
}

const tab = (name: string) => screen.getByRole("tab", { name });

describe("Inspector", () => {
  it("shows Code's four slots in order, with no Overview", () => {
    render(shell("folder", { surface: "code" }));
    expect(screen.getAllByRole("tab").map((slot) => slot.getAttribute("data-slot"))).toEqual([
      "folder",
      "changes",
      "agents",
      "runlog"
    ]);
  });

  it("shows Chat three slots, Background only while shell work exists, never Changes", () => {
    const { unmount } = render(shell("overview", { surface: "chat", gitAvailable: true }));
    expect(screen.getAllByRole("tab").map((slot) => slot.getAttribute("data-slot"))).toEqual([
      "overview",
      "folder",
      "agents"
    ]);
    unmount();
    render(shell("overview", { surface: "chat", runLogAvailable: true }));
    expect(screen.getAllByRole("tab").map((slot) => slot.getAttribute("data-slot"))).toEqual([
      "overview",
      "folder",
      "agents",
      "runlog"
    ]);
  });

  it("keeps every slot icon-only with a name and tooltip", () => {
    render(shell("folder", { surface: "chat", folderAvailable: true, agentsAvailable: true }));
    // The glyph is an icon-font character; no slot carries its name as visible text.
    expect(tab("Folder").textContent).not.toContain("Folder");
    expect(tab("Sub-Agents").textContent).not.toContain("Sub-Agents");
    expect(tab("Overview").parentElement?.getAttribute("title")).toBe("Overview");
  });

  it("dims a slot without content, disables it and explains why in the tooltip", () => {
    const onSelect = vi.fn();
    render(shell("overview", { surface: "chat", onSelect }));
    const folder = tab("Folder") as HTMLButtonElement;
    expect(folder.disabled).toBe(true);
    expect(folder.parentElement?.getAttribute("title")).toBe("No folder attached");
    expect(tab("Sub-Agents").parentElement?.getAttribute("title")).toBe(
      "No sub-agents in this chat yet"
    );
    fireEvent.click(folder);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("explains Code's empty Uncommitted-files and Background slots", () => {
    render(shell("folder", { surface: "code" }));
    expect(tab("Uncommitted files").parentElement?.getAttribute("title")).toBe(
      "Not a git repository"
    );
    expect(tab("Background").parentElement?.getAttribute("title")).toBe("No background tasks");
  });

  it("words the Folder reason per surface", () => {
    render(shell("folder", { surface: "code" }));
    expect(tab("Folder").parentElement?.getAttribute("title")).toBe("No project");
  });

  it("carries the running-count badge on Sub-Agents and Background", () => {
    render(
      shell("folder", {
        agentsAvailable: true,
        runLogAvailable: true,
        badges: { agents: 2, runlog: 1 }
      })
    );
    expect(tab("Sub-Agents (2)").textContent).toContain("2");
    expect(tab("Background (1)").textContent).toContain("1");
  });

  it("sets the count on a panel-colored backing, readable over the icon", () => {
    render(shell("folder", { agentsAvailable: true, badges: { agents: 2 } }));
    const badge = tab("Sub-Agents (2)").querySelector<HTMLElement>('[data-role="tab-badge"]')!;
    expect(badge.style.fontSize).toBe("11px");
    expect(badge.style.minHeight).toBe("15px");
    expect(badge.style.background).not.toBe("");
  });

  it("titles the header with the open slot's name", () => {
    render(shell("folder", { folderAvailable: true }));
    expect(screen.getByRole("heading", { name: "Folder" })).toBeDefined();
  });

  it("shows no capsule for a zero count", () => {
    render(shell("folder", { agentsAvailable: true, badges: { agents: 0 } }));
    expect(tab("Sub-Agents").querySelector('[data-role="tab-badge"]')).toBeNull();
  });

  it("renders the selected slot's panel and switches slots", () => {
    const onSelect = vi.fn();
    render(shell("folder", { folderAvailable: true, runLogAvailable: true, onSelect }));
    expect(screen.getByText("folder")).toBeDefined();
    expect(screen.queryByText("runlog")).toBeNull();
    const background = tab("Background");
    expect(background.getAttribute("aria-selected")).toBe("false");
    fireEvent.click(background);
    expect(onSelect).toHaveBeenCalledWith("runlog");
  });

  it("opens Code on Folder and Chat on Overview until a slot was picked", () => {
    const { unmount } = render(
      shell(null, { surface: "code", folderAvailable: true, runLogAvailable: true })
    );
    expect(tab("Folder").getAttribute("aria-selected")).toBe("true");
    unmount();
    render(shell(null, { surface: "chat", folderAvailable: true, runLogAvailable: true }));
    expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
  });

  it("falls back to the Overview when the picked slot gets disabled, keeping it in place", () => {
    const { rerender } = render(
      shell("folder", { surface: "chat", runLogAvailable: true, folderAvailable: true })
    );
    expect(tab("Folder").getAttribute("aria-selected")).toBe("true");
    rerender(shell("folder", { surface: "chat", runLogAvailable: true }));
    expect((tab("Folder") as HTMLButtonElement).disabled).toBe(true);
    expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("overview")).toBeDefined();
  });

  it("dots an unread slot only while it is not selected", () => {
    const { rerender } = render(
      shell("runlog", { surface: "chat", runLogAvailable: true, unread: { overview: true } })
    );
    expect(tab("Overview (new)")).toBeDefined();
    rerender(
      shell("overview", { surface: "chat", runLogAvailable: true, unread: { overview: true } })
    );
    expect(tab("Overview")).toBeDefined();
  });
});

describe("InspectorRail", () => {
  function rail(open: boolean, onSelect: (panel: InspectorPanel) => void): JSX.Element {
    return (
      <InspectorRail
        mode="light"
        surface="chat"
        availability={availability({ agentsAvailable: true })}
        activePanel={null}
        badges={{ agents: 3 }}
        open={open}
        onSelectPanel={onSelect}
      />
    );
  }

  it("shows the surface's slots icon-only with the same enabled state and badge", () => {
    render(rail(false, () => {}));
    const slots = screen.getAllByRole("tab");
    expect(slots.map((slot) => slot.getAttribute("data-slot"))).toEqual([
      "overview",
      "folder",
      "agents"
    ]);
    expect(slots.map((slot) => (slot as HTMLButtonElement).disabled)).toEqual([false, true, false]);
    expect(slots.some((slot) => /Overview|Folder|Sub-Agents/.test(slot.textContent ?? ""))).toBe(
      false
    );
    expect(tab("Sub-Agents (3)")).toBeDefined();
  });

  it("marks a slot selected only while its popover is open", () => {
    const { rerender } = render(rail(false, () => {}));
    expect(tab("Overview").getAttribute("aria-selected")).toBe("false");
    rerender(rail(true, () => {}));
    expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
  });

  it("reports the picked slot", () => {
    const onSelect = vi.fn();
    render(rail(false, onSelect));
    fireEvent.click(tab("Sub-Agents (3)"));
    expect(onSelect).toHaveBeenCalledWith("agents");
  });
});
