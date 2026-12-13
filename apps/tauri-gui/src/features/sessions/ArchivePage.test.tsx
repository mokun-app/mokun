// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { SearchHit } from "../search/search-palette-model.js";
import { ArchivePage, type ArchivePageProps } from "./ArchivePage.js";

const hit = (id: string, project: string, name: string): SearchHit => ({
  kind: "chat",
  id,
  sessionId: id,
  title: `Chat ${id}`,
  subtitle: "",
  modifiedAt: new Date(2026, 8, 1).getTime(),
  archived: true,
  archivedAt: Date.now(),
  projectId: project,
  projectName: name
});

const chats = [
  hit("a", "garden", "Garden"),
  hit("b", "taxes", "Taxes"),
  hit("c", "garden", "Garden")
];

function renderPage(overrides: Partial<ArchivePageProps> = {}): ArchivePageProps {
  const props: ArchivePageProps = {
    mode: "light",
    chats,
    loading: false,
    error: null,
    shortcutLabel: "⌘K",
    onRetry: vi.fn(),
    onOpen: vi.fn(),
    onRestore: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    onSearch: vi.fn(),
    ...overrides
  };
  render(<ArchivePage {...props} />);
  return props;
}

describe("ArchivePage", () => {
  it("shows the heading, the search button with its shortcut and every archived chat", () => {
    const props = renderPage();
    expect(screen.getByRole("heading", { name: "Archive" })).toBeDefined();
    const search = screen.getByRole("button", { name: /Search archive/ });
    expect(search.textContent).toContain("⌘K");
    fireEvent.click(search);
    expect(props.onSearch).toHaveBeenCalledTimes(1);
    expect(
      within(screen.getByRole("list", { name: "Archived chats" })).getAllByRole("listitem")
    ).toHaveLength(3);
  });

  it("filters by project chip, client-side", () => {
    renderPage();
    const chips = within(screen.getByRole("radiogroup", { name: "Filter by project" }));
    expect(chips.getAllByRole("radio").map((chip) => chip.textContent)).toEqual([
      "All projects",
      "Garden",
      "Taxes"
    ]);
    fireEvent.click(chips.getByRole("radio", { name: "Taxes" }));
    expect(screen.queryByText("Chat a")).toBeNull();
    expect(screen.getByText("Chat b")).toBeDefined();
    fireEvent.click(chips.getByRole("radio", { name: "All projects" }));
    expect(screen.getByText("Chat a")).toBeDefined();
  });

  it("opens a chat from its row and restores one with its button", async () => {
    const props = renderPage();
    fireEvent.click(screen.getByText("Chat b"));
    expect(props.onOpen).toHaveBeenCalledWith(chats[1]);
    fireEvent.click(screen.getByRole("button", { name: "Restore: Chat a" }));
    await waitFor(() => expect(props.onRestore).toHaveBeenCalledWith([chats[0]]));
  });

  it("selects rows into a bulk bar that restores them all", async () => {
    const props = renderPage();
    expect(screen.queryByRole("toolbar")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select “Chat c”" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select “Chat a”" }));
    const bar = within(screen.getByRole("toolbar", { name: "Selected chats" }));
    expect(bar.getByText("2 selected")).toBeDefined();
    fireEvent.click(bar.getByRole("button", { name: "Restore" }));
    // Listing order, whatever the click order.
    await waitFor(() => expect(props.onRestore).toHaveBeenCalledWith([chats[0], chats[2]]));
  });

  it("asks before deleting and deletes only on confirmation", async () => {
    const props = renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select “Chat b”" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete…" }));
    const alert = screen.getByRole("alertdialog", { name: "Delete 1 chat?" });
    expect(alert.textContent).toContain("cannot be undone");
    expect(props.onDelete).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole("button", { name: "Cancel" }));
    expect(props.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete…" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })
    );
    await waitFor(() => expect(props.onDelete).toHaveBeenCalledWith([chats[1]]));
  });

  it("drops a selection whose chat left the listing", () => {
    const props = { mode: "light", loading: false, error: null, shortcutLabel: "⌘K" } as const;
    const handlers = {
      onRetry: vi.fn(),
      onOpen: vi.fn(),
      onRestore: vi.fn(async () => {}),
      onDelete: vi.fn(async () => {}),
      onSearch: vi.fn()
    };
    const { rerender } = render(<ArchivePage {...props} {...handlers} chats={chats} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select “Chat a”" }));
    expect(screen.getByRole("toolbar")).toBeDefined();
    rerender(<ArchivePage {...props} {...handlers} chats={chats.slice(1)} />);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("keeps the bulk bar laid out, hidden, until a chat is picked", () => {
    renderPage();
    const hidden = screen.getByRole("toolbar", { hidden: true });
    expect(hidden.getAttribute("aria-hidden")).toBe("true");
    expect(hidden.style.opacity).toBe("0");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select “Chat a”" }));
    expect(screen.getByRole("toolbar", { name: "Selected chats" }).style.opacity).toBe("1");
  });

  it("says when nothing is archived, while loading and when loading failed", () => {
    const { unmount } = render(<ArchivePage {...baseProps()} chats={[]} />);
    expect(screen.getByText("No archived chats")).toBeDefined();
    unmount();
    const loading = render(<ArchivePage {...baseProps()} chats={null} loading />);
    expect(screen.getByRole("status", { name: "Loading…" })).toBeDefined();
    loading.unmount();
    const failed = baseProps();
    render(<ArchivePage {...failed} chats={null} error="offline" />);
    expect(screen.getByRole("alert").textContent).toContain("offline");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(failed.onRetry).toHaveBeenCalled();
  });
});

describe("ArchivePage with archived projects", () => {
  const old = {
    id: "old",
    name: "Old garden",
    workspaceRoot: "/p/old",
    archivedAt: Date.UTC(2031, 0, 5, 12)
  };
  const projects = (over: Partial<NonNullable<ArchivePageProps["projects"]>> = {}) => ({
    items: [old],
    onRestore: vi.fn().mockResolvedValue(null),
    onDelete: vi.fn().mockResolvedValue(undefined),
    ...over
  });

  it("lists the projects above the chats, each section titled", () => {
    renderPage({ projects: projects() });
    const sections = screen
      .getAllByRole("region")
      .map((section) => section.getAttribute("aria-label"));
    expect(sections).toEqual(["Projects", "Chats"]);
    expect(screen.getByText("Old garden")).toBeDefined();
    expect(screen.getByText("Archived Jan 5, 2031")).toBeDefined();
  });

  it("restores a project and shows the runtime's refusal as it is", async () => {
    const own = projects({ onRestore: vi.fn().mockResolvedValue("The project is gone.") });
    renderPage({ projects: own });
    fireEvent.click(screen.getByRole("button", { name: "Restore: Old garden" }));
    expect(own.onRestore).toHaveBeenCalledWith(old);
    expect((await screen.findByRole("alert")).textContent).toContain("The project is gone.");
  });

  it("asks before deleting a project, with the question the sidebar asks", async () => {
    const own = projects();
    renderPage({ projects: own });
    fireEvent.click(screen.getByRole("button", { name: "Delete… Old garden" }));
    expect(own.onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole("alertdialog");
    fireEvent.click(within(confirm).getAllByRole("button").at(-1)!);
    await waitFor(() => expect(own.onDelete).toHaveBeenCalledWith(old));
  });

  it("is the projects alone, untitled, when no chat is archived, and never empty then", () => {
    renderPage({ projects: projects(), chats: [] });
    expect(screen.queryByText("No archived chats")).toBeNull();
    expect(
      screen.getAllByRole("region").map((section) => section.getAttribute("aria-label"))
    ).toEqual(["Projects"]);
    expect(screen.queryByRole("heading", { name: "Projects" })).toBeNull();
  });
});

function baseProps(): ArchivePageProps {
  return {
    mode: "light",
    chats: null,
    loading: false,
    error: null,
    shortcutLabel: "⌘K",
    onRetry: vi.fn(),
    onOpen: vi.fn(),
    onRestore: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    onSearch: vi.fn()
  };
}
