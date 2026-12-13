// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MODAL_BACKDROP } from "../../ui/primitives/Dialog.js";
import { SearchPalette, type SearchPaletteProps } from "./SearchPalette.js";
import type { AgentView } from "../../domain/agents.js";
import { matchingCommands, type SearchHit, type SearchResult } from "./search-palette-model.js";
import { paletteRows, type LayoutInput } from "./search-palette-rows.js";

const hit = (kind: SearchHit["kind"], id: string, title: string): SearchHit => ({
  kind,
  id,
  title,
  subtitle: "",
  modifiedAt: 0,
  ...(kind === "artifact"
    ? { path: `artifacts/${title}`, absolutePath: `/p/${title}`, projectId: "p1" }
    : {})
});

const build = (result: Partial<SearchResult>, over: Partial<LayoutInput> = {}) =>
  paletteRows({
    result: { query: "", chats: [], projects: [], artifacts: [], ...result },
    commands: [],
    automations: [],
    settings: [],
    askQuery: null,
    capped: true,
    ...over
  });

const rows = build(
  {
    query: "pro",
    chats: [hit("chat", "s1", "Proposal draft")],
    projects: [hit("project", "p1", "Product launch")],
    artifacts: [hit("artifact", "/p/promo.pdf", "promo.pdf")]
  },
  { commands: matchingCommands("pro", true), askQuery: "pro" }
);

const agent = {
  name: "weekly-digest",
  title: "Weekly digest",
  description: "Summarises the inbox",
  source: "project",
  paused: false,
  waiting: false
} as AgentView;

function renderPalette(overrides: Partial<SearchPaletteProps> = {}) {
  const props: SearchPaletteProps = {
    mode: "light",
    query: "pro",
    onQueryChange: vi.fn(),
    rows,
    searching: false,
    error: null,
    scopes: ["all", "workspace", "archived"],
    kinds: ["all", "chat", "project", "artifact"],
    scope: "all",
    workspaceLabel: "Garden",
    onScopeChange: vi.fn(),
    kind: "all",
    onKindChange: vi.fn(),
    counts: {},
    onChoose: vi.fn(),
    onRestore: vi.fn(),
    onArchive: vi.fn(),
    onRun: vi.fn(),
    onRetry: vi.fn(),
    undo: null,
    onUndo: vi.fn(),
    onUndoExpire: vi.fn(),
    platform: "macos",
    onClose: vi.fn(),
    ...overrides
  };
  render(<SearchPalette {...props} />);
  return props;
}

describe("SearchPalette", () => {
  it("groups rows under Commands, Chats, Projects and Files with the jump keys on the headers", () => {
    renderPalette();
    for (const title of ["Commands", "Chats", "Projects", "Files"]) {
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByRole("option")).toHaveLength(rows.length);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
    for (const key of ["⌘1", "⌘2", "⌘3"]) {
      expect(screen.getByText(key).closest("kbd")?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("moves the highlight with the arrows and opens it with Return", () => {
    const props = renderPalette();
    const field = screen.getByRole("combobox");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onChoose).toHaveBeenCalledWith(rows[1]);
  });

  it("jumps to a group with Mod+number and closes on Escape", () => {
    const props = renderPalette();
    const field = screen.getByRole("combobox");
    fireEvent.keyDown(field, { key: "3", metaKey: true });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onChoose).toHaveBeenCalledWith(rows.find((row) => row.group === "artifacts"));
    fireEvent.keyDown(field, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalled();
  });

  it("opens a row on click and shows a Return keycap on the selected row only", () => {
    const props = renderPalette();
    fireEvent.click(screen.getByText("Product launch"));
    expect(props.onChoose).toHaveBeenCalledWith(rows.find((row) => row.group === "projects"));
    expect(screen.getAllByText("↵").length).toBeGreaterThanOrEqual(2);
    const selectedOption = screen.getAllByRole("option")[0]!;
    expect(within(selectedOption).getByText("↵")).toBeDefined();
    expect(within(screen.getAllByRole("option")[1]!).queryByText("↵")).toBeNull();
  });

  it("marks the matched title and passage ranges and reads the row as one label", () => {
    const marked = build({
      chats: [
        {
          ...hit("chat", "s1", "Proposal draft"),
          projectName: "Garden",
          subtitle: "…the proposal text…",
          titleRanges: [[0, 3]],
          subtitleRanges: [[5, 13]]
        }
      ]
    });
    renderPalette({ rows: marked, query: "pro" });
    expect(Array.from(document.querySelectorAll("mark")).map((mark) => mark.textContent)).toEqual([
      "Pro",
      "proposal"
    ]);
    expect(screen.getByRole("option").getAttribute("aria-label")).toBe(
      "Proposal draft, Garden, …the proposal text…"
    );
  });

  it("says when nothing matched, in the workspace with a way out", () => {
    const props = renderPalette({ rows: [], query: "zzz", scope: "workspace" });
    expect(screen.getByRole("status").textContent).toContain("No results for “zzz”");
    expect(screen.getByRole("status").textContent).toContain("Nothing in “Garden” matches.");
    fireEvent.click(screen.getByRole("button", { name: "Search everywhere" }));
    expect(props.onScopeChange).toHaveBeenCalledWith("all");
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });

  it("offers no way out of a search that already ran everywhere", () => {
    renderPalette({ rows: [], query: "zzz" });
    expect(screen.queryByRole("button", { name: "Search everywhere" })).toBeNull();
  });

  it("keeps the Ask Mokun row under a no-results block", () => {
    renderPalette({ rows: build({}, { askQuery: "zzz" }), query: "zzz" });
    expect(screen.getByText("No results for “zzz”")).toBeDefined();
    expect(screen.getByText("Ask Mokun “zzz”")).toBeDefined();
  });

  it("says why the search failed and asks again from the button", () => {
    const props = renderPalette({ rows: [], error: "Runtime offline" });
    expect(screen.getByText("Search is unavailable")).toBeDefined();
    expect(screen.getByText("Runtime offline")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onRetry).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });

  it("keeps the old list, dimmed, while a search runs", () => {
    renderPalette({ searching: true });
    const list = screen.getByRole("listbox");
    expect(list.style.opacity).toBe("0.55");
    expect(screen.getAllByRole("option")).toHaveLength(rows.length);
  });

  it("takes the field back when the opener hands focus away after mounting", async () => {
    renderPalette();
    const field = screen.getByRole("combobox");
    field.blur();
    expect(document.activeElement).not.toBe(field);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(document.activeElement).toBe(field);
  });

  it("blurs and dims the shell behind it like Settings", () => {
    renderPalette();
    const backdrop = screen.getByRole("dialog").parentElement!;
    expect(backdrop.style.backdropFilter).toBe(MODAL_BACKDROP.backdropFilter);
    expect(backdrop.style.background).toBe(MODAL_BACKDROP.background);
  });

  describe("filters", () => {
    it("shows the kind tabs with their totals and reports a pick without taking focus", () => {
      const props = renderPalette({
        counts: { chat: { count: 50, atLeast: true }, project: { count: 3, atLeast: false } }
      });
      const tabs = within(screen.getByRole("tablist", { name: "Result type" })).getAllByRole("tab");
      expect(tabs.map((tab) => tab.textContent)).toEqual(["All", "Chats50+", "Projects3", "Files"]);
      expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
      fireEvent.click(tabs[1]!);
      expect(props.onKindChange).toHaveBeenCalledWith("chat");
      expect(document.activeElement).toBe(screen.getByRole("combobox"));
    });

    it("dims a tab whose total is zero and does not let it be picked", () => {
      const props = renderPalette({ counts: { artifact: { count: 0, atLeast: false } } });
      const files = screen.getByRole("tab", { name: /Files/ });
      expect(files.hasAttribute("disabled")).toBe(true);
      fireEvent.click(files);
      expect(props.onKindChange).not.toHaveBeenCalled();
    });

    it("hides the tabs in the archive, which only holds chats", () => {
      renderPalette({ scope: "archived" });
      expect(screen.queryByRole("tablist")).toBeNull();
      expect(screen.getByRole("combobox").getAttribute("placeholder")).toBe(
        "Search archived chats"
      );
    });

    it("offers the scope as segments with the selected one marked, and reports a pick", () => {
      const props = renderPalette({ scope: "workspace" });
      const scopes = within(screen.getByRole("radiogroup", { name: "Search scope" }));
      expect(
        scopes.getAllByRole("radio").map((segment) => segment.getAttribute("aria-label"))
      ).toEqual(["Everywhere", "Garden", "Archive"]);
      expect(scopes.getByRole("radio", { name: "Garden" }).getAttribute("aria-checked")).toBe(
        "true"
      );
      expect(scopes.getByRole("radio", { name: "Garden" }).getAttribute("title")).toBe("Garden");
      fireEvent.click(scopes.getByRole("radio", { name: "Archive" }));
      expect(props.onScopeChange).toHaveBeenCalledWith("archived");
      expect(document.activeElement).toBe(screen.getByRole("combobox"));
    });

    it("hides the workspace segment when no workspace is served", () => {
      renderPalette({ scopes: ["all", "archived"], workspaceLabel: null });
      const scopes = within(screen.getByRole("radiogroup", { name: "Search scope" }));
      expect(
        scopes.getAllByRole("radio").map((segment) => segment.getAttribute("aria-label"))
      ).toEqual(["Everywhere", "Archive"]);
    });

    it("cycles the scope with Tab and Shift-Tab and keeps focus in the field", () => {
      const props = renderPalette({ scope: "all" });
      const field = screen.getByRole("combobox");
      fireEvent.keyDown(field, { key: "Tab" });
      expect(props.onScopeChange).toHaveBeenLastCalledWith("workspace");
      fireEvent.keyDown(field, { key: "Tab", shiftKey: true });
      expect(props.onScopeChange).toHaveBeenLastCalledWith("archived");
      expect(document.activeElement).toBe(field);
    });
  });

  describe("only what exists", () => {
    it("hides the scope control, the Tab hint and the way out with one scope", () => {
      const props = renderPalette({
        scopes: ["workspace"],
        scope: "workspace",
        rows: build({}),
        query: "zzz"
      });
      expect(screen.queryByRole("radiogroup", { name: "Search scope" })).toBeNull();
      expect(screen.queryByText("Scope")).toBeNull();
      expect(screen.queryByRole("button", { name: "Search everywhere" })).toBeNull();
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Tab" });
      expect(props.onScopeChange).not.toHaveBeenCalled();
    });

    it("shows only the offered kind tabs", () => {
      renderPalette({ kinds: ["all", "chat", "artifact"] });
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "All",
        "Chats",
        "Files"
      ]);
    });

    it("leaves no filter row when neither tabs nor scope remain", () => {
      renderPalette({ kinds: [], scopes: ["workspace"], scope: "workspace" });
      expect(screen.queryByRole("tablist")).toBeNull();
      expect(screen.queryByRole("radiogroup")).toBeNull();
    });

    it("keeps the scope control when only the tabs are gone", () => {
      renderPalette({ kinds: [] });
      expect(screen.queryByRole("tablist")).toBeNull();
      expect(screen.getByRole("radiogroup", { name: "Search scope" })).toBeDefined();
    });
  });

  describe("Show all rows", () => {
    it("opens the tab of a capped group from its quiet row", () => {
      const chats = Array.from({ length: 7 }, (_, i) => hit("chat", `c${i}`, `Chat ${i}`));
      const capped = build({ chats, totals: { chat: 7 } });
      const props = renderPalette({ rows: capped });
      fireEvent.click(screen.getByText("Show all 7 chats"));
      expect(props.onChoose).toHaveBeenCalledWith(capped.find((row) => row.group === "more"));
    });
  });

  describe("own groups", () => {
    const own = build(
      {},
      {
        automations: [agent],
        settings: [
          { id: "providers.keys", category: "providers", title: "API keys", place: "Providers" }
        ],
        askQuery: "digest"
      }
    );

    it("lists automations, settings and the Ask Mokun row without a header for the last", () => {
      renderPalette({ rows: own, query: "digest" });
      expect(screen.getByText("Automations")).toBeDefined();
      expect(screen.getByText("Weekly digest")).toBeDefined();
      expect(screen.getByText("Summarises the inbox")).toBeDefined();
      expect(screen.getByText("Providers")).toBeDefined();
      expect(screen.getByText("Ask Mokun “digest”")).toBeDefined();
    });

    it("runs the selected automation with Mod+Return and names the key in the footer", () => {
      const props = renderPalette({ rows: own, query: "digest" });
      const field = screen.getByRole("combobox");
      expect(screen.getByText("⌘↵").parentElement?.parentElement?.textContent).toContain("Run");
      fireEvent.keyDown(field, { key: "Enter", metaKey: true });
      expect(props.onRun).toHaveBeenCalledWith(agent);
      expect(props.onChoose).not.toHaveBeenCalled();
      // A setting has no run: the slot is empty and the key does nothing.
      fireEvent.keyDown(field, { key: "ArrowDown" });
      expect(screen.queryByText("⌘↵")).toBeNull();
      fireEvent.keyDown(field, { key: "Enter", metaKey: true });
      expect(props.onRun).toHaveBeenCalledTimes(1);
    });
  });

  describe("restoring an archived chat", () => {
    const archived: SearchHit = {
      ...hit("chat", "s9", "Old tomato notes"),
      archived: true,
      matchType: "semantic"
    };

    it("tags it related and restores it from the button or Mod+Return", () => {
      const archivedRows = build({ chats: [archived] });
      const props = renderPalette({ rows: archivedRows, scope: "archived", query: "" });
      expect(screen.getByText("Related")).toBeDefined();
      // The archive scope says "archived" already.
      expect(screen.queryByText("Archived")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
      expect(props.onRestore).toHaveBeenCalledWith(archived);
      expect(props.onChoose).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", ctrlKey: true });
      expect(props.onRestore).toHaveBeenCalledTimes(2);
      expect(props.onChoose).not.toHaveBeenCalled();
    });

    it("tags an archived chat shown outside the archive", () => {
      renderPalette({ rows: build({ chats: [archived] }), scope: "all", query: "old" });
      expect(screen.getByText("Archived")).toBeDefined();
    });

    it("offers no Restore on a live chat", () => {
      renderPalette();
      expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    });
  });

  it("lists the keys in the footer as keycaps hidden from assistive technology", () => {
    renderPalette();
    for (const label of ["Navigate", "Open", "Scope", "Close"]) {
      expect(screen.getByText(label)).toBeDefined();
    }
    const keys = ["↑", "↓", "↵", "⇥", "esc"];
    for (const key of keys) {
      const caps = screen.getAllByText(key).map((node) => node.closest("kbd"));
      expect(caps.length).toBeGreaterThan(0);
      for (const cap of caps) expect(cap?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  describe("archiving a chat row", () => {
    const chatRows = build({ chats: [hit("chat", "s1", "Proposal draft")] });

    it("archives the selected live chat with Cmd+Backspace and names the key in the footer", () => {
      const props = renderPalette({ rows: chatRows, query: "" });
      expect(screen.getByText("⌘⌫").parentElement?.parentElement?.textContent).toContain("Archive");
      const field = screen.getByRole("combobox");
      fireEvent.keyDown(field, { key: "Backspace" });
      expect(props.onArchive).not.toHaveBeenCalled();
      fireEvent.keyDown(field, { key: "Backspace", metaKey: true });
      expect(props.onArchive).toHaveBeenCalledWith(
        chatRows[0]?.group === "chats" && chatRows[0].hit
      );
    });

    it("uses Ctrl+Backspace off macOS", () => {
      const props = renderPalette({ rows: chatRows, query: "", platform: "windows" });
      expect(screen.getByText("Ctrl+Backspace")).toBeDefined();
      const field = screen.getByRole("combobox");
      fireEvent.keyDown(field, { key: "Backspace", metaKey: true });
      expect(props.onArchive).not.toHaveBeenCalled();
      fireEvent.keyDown(field, { key: "Backspace", ctrlKey: true });
      expect(props.onArchive).toHaveBeenCalledTimes(1);
    });

    it("offers no archive on a project row, an archived chat or a command", () => {
      const archived: SearchHit = { ...hit("chat", "s9", "Old notes"), archived: true };
      const onlyArchived = build({ chats: [archived] });
      const props = renderPalette({ rows, query: "pro" });
      expect(screen.queryByText("⌘⌫")).toBeNull();
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Backspace", metaKey: true });
      expect(props.onArchive).not.toHaveBeenCalled();
      cleanup();
      const second = renderPalette({ rows: onlyArchived, query: "" });
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Backspace", metaKey: true });
      expect(second.onArchive).not.toHaveBeenCalled();
    });

    it("shows the Undo line under the list and reports Undo", () => {
      const props = renderPalette({
        rows: chatRows,
        query: "",
        undo: { id: "s1", title: "Proposal draft" }
      });
      expect(screen.getByText("“Proposal draft” archived")).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(props.onUndo).toHaveBeenCalled();
    });
  });
});
