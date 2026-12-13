// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { OpenInDesignOutcome } from "../chat/OpenInDesignPanel.js";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ProjectFilesActions } from "../../app/use-project-files-actions.js";
import { LibraryPage, type LibraryPageProps } from "./LibraryPage.js";
import type { LibraryEntry, LibraryListing } from "./library-model.js";

const base = { absolutePath: "/p/x", size: 2048, modifiedAt: 1, projectId: "p1" };
const report: LibraryEntry = {
  ...base,
  path: "artifacts/report.docx",
  area: "session",
  sessionId: "s1",
  sessionTitle: "Quarterly plan"
};
const board: LibraryEntry = {
  ...base,
  path: "artifacts/kpi.html",
  area: "session",
  sessionId: "s2",
  specKind: "dashboard"
};
const kept: LibraryEntry = {
  ...base,
  path: "library/deck/deck.pptx",
  area: "library",
  sessionId: "s1",
  sessionTitle: "Quarterly plan"
};

function listing(entries: LibraryEntry[]): LibraryListing {
  return {
    scope: "project",
    projects: [{ id: "p1", name: "Alpha", libraryRoot: "/p/library" }],
    truncated: false,
    entries
  };
}

function filesActions(overrides: Partial<ProjectFilesActions> = {}): ProjectFilesActions {
  return {
    pending: null,
    deleted: [],
    differingCopies: 0,
    adding: false,
    onKeep: vi.fn(),
    onKeepAndContext: vi.fn(),
    onSetInContext: vi.fn(),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onRestore: vi.fn(),
    onPurge: vi.fn().mockResolvedValue(undefined),
    ...overrides
  };
}

function renderPage(overrides: Partial<LibraryPageProps> = {}) {
  const props: LibraryPageProps = {
    mode: "light",
    listing: listing([report, board, kept]),
    loading: false,
    error: null,
    onRetry: vi.fn(),
    context: { displayedSessionId: "s1", activeProjectId: "p1" },
    loader: null,
    onOpen: vi.fn(),
    onGoToChat: vi.fn(),
    files: filesActions(),
    ...overrides
  };
  render(<LibraryPage {...props} />);
  return props;
}

const menuOf = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Actions for ${name.source}`) }));

describe("LibraryPage", () => {
  it("lists every file in one list with where it came from, kept or not", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Library" })).toBeDefined();
    expect(screen.queryByRole("region", { name: "Project library" })).toBeNull();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    // The kept file names the chat that kept it, a file still in a chat the chat it sits in.
    expect(within(rows[0]!).getByText(/^From “Quarterly plan”/)).toBeDefined();
    expect(within(rows[0]!).getByText("Only in its chat")).toBeDefined();
    expect(within(rows[0]!).queryByText("In project")).toBeNull();
    expect(within(rows[1]!).getByText(/^From “Untitled chat”/)).toBeDefined();
    expect(within(rows[2]!).getByText("In project")).toBeDefined();
  });

  it("filters by kind with counts, by category chip and by search", () => {
    renderPage({
      listing: listing([report, board, { ...kept, inContext: true }])
    });
    const kinds = screen.getByRole("radiogroup", { name: "Filter files" });
    expect(
      within(kinds)
        .getAllByRole("radio")
        .map((chip) => chip.textContent)
    ).toEqual(["All 3", "In project 1", "Only in a chat 2", "In context 1"]);
    fireEvent.click(within(kinds).getByRole("radio", { name: "In context 1" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(within(kinds).getByRole("radio", { name: "All 3" }));
    fireEvent.click(screen.getByRole("button", { name: "File type" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Dashboards" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "File type" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All types" }));
    fireEvent.change(screen.getByLabelText("Filter files", { selector: "input" }), {
      target: { value: "zzz" }
    });
    expect(screen.getByText("No files match “zzz”.")).toBeDefined();
  });

  it("has no scope switch and names the project of each row of an all-projects listing", () => {
    renderPage({ listing: { ...listing([report]), scope: "all" } });
    expect(screen.getByText(/^Alpha · /)).toBeDefined();
    expect(screen.queryByRole("radio", { name: "All projects" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "This project" })).toBeNull();
  });

  describe("project chips", () => {
    const beta: LibraryEntry = {
      ...base,
      projectId: "p2",
      path: "artifacts/budget.xlsx",
      area: "session",
      sessionId: "s9"
    };
    const twoProjects = (): LibraryListing => ({
      scope: "all",
      projects: [
        { id: "p1", name: "Alpha", libraryRoot: "/p/library" },
        { id: "p2", name: "Beta", libraryRoot: "/q/library" }
      ],
      truncated: false,
      entries: [report, board, beta]
    });
    const withFilter = (selected: string | null) => {
      const onSelect = vi.fn();
      renderPage({
        listing: twoProjects(),
        projectFilter: {
          selected,
          onSelect,
          appearance: new Map([["p2", { icon: "rocket-launch" }]])
        }
      });
      return {
        onSelect,
        group: screen.getByRole("radiogroup", { name: "Filter by project" })
      };
    };

    it("shows one chip per project with its file count, below the filter row", () => {
      const { group } = withFilter(null);
      expect(
        within(group)
          .getAllByRole("radio")
          .map((chip) => chip.textContent?.replace(/[^\w ]/gu, "").trim())
      ).toEqual(["Alpha 2", "Beta 1"]);
      expect(within(group).queryByRole("radio", { checked: true })).toBeNull();
    });

    it("narrows the list and the kind counts to the selected project, and clears on a second click", () => {
      const { group, onSelect } = withFilter("p2");
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
      const kinds = screen.getByRole("radiogroup", { name: "Filter files" });
      expect(within(kinds).getByRole("radio", { name: "All 1" })).toBeDefined();
      const chip = within(group).getByRole("radio", { checked: true });
      expect(chip.textContent).toContain("Beta");
      fireEvent.click(chip);
      expect(onSelect).toHaveBeenCalledWith(null);
      fireEvent.click(within(group).getByRole("radio", { name: /Alpha/ }));
      expect(onSelect).toHaveBeenCalledWith("p1");
    });

    it("keeps no row for one project alone, nor on a project's home", () => {
      renderPage({
        listing: listing([report]),
        projectFilter: { selected: null, onSelect: vi.fn(), appearance: new Map() }
      });
      expect(screen.queryByRole("radiogroup", { name: "Filter by project" })).toBeNull();
    });
  });

  it("groups under the chat each file belongs to", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Group by chat" }));
    expect(screen.getByRole("region", { name: "Untitled chat" })).toBeDefined();
    expect(screen.getByRole("region", { name: "Quarterly plan" })).toBeDefined();
  });

  it("saves a chat's file, and offers Save and add to context only there", () => {
    const props = renderPage();
    const row = screen.getAllByRole("listitem")[0]!;
    fireEvent.click(within(row).getByRole("button", { name: "Save to project" }));
    expect(props.files.onKeep).toHaveBeenCalledWith(report);
    menuOf(/report\.docx/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Save and add to context" }));
    expect(props.files.onKeepAndContext).toHaveBeenCalledWith(report);
    // A saved file has no Save button.
    const keptRow = screen.getAllByRole("listitem")[2]!;
    expect(within(keptRow).queryByRole("button", { name: "Save to project" })).toBeNull();
  });

  it("marks a kept file In context and takes it out again", () => {
    const props = renderPage({
      listing: listing([kept, { ...kept, path: "library/n/n.md", inContext: true }])
    });
    menuOf(/deck\.pptx/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Always in context" }));
    expect(props.files.onSetInContext).toHaveBeenCalledWith(kept, true);
    menuOf(/n\.md/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from context" }));
    expect(props.files.onSetInContext).toHaveBeenCalledWith(
      expect.objectContaining({ path: "library/n/n.md" }),
      false
    );
  });

  it("opens and goes to the chat from a row", () => {
    const props = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "report.docx" }));
    expect(props.onOpen).toHaveBeenCalledWith(report);
    menuOf(/kpi\.html/);
    expect(screen.getByRole("menuitem", { name: "Open in Canvas" })).toBeDefined();
    fireEvent.click(screen.getByRole("menuitem", { name: "Go to chat" }));
    expect(props.onGoToChat).toHaveBeenCalledWith(board);
  });

  it("opens a page the runtime offers in Design only after the folder choice is confirmed", async () => {
    const offered: LibraryEntry = { ...board, canOpenInDesign: true };
    const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({ kind: "opened" }));
    renderPage({
      listing: listing([offered, report]),
      openInDesign: { folders: [], open, createFolder: vi.fn(), openExisting: vi.fn() }
    });
    menuOf(/report\.docx/);
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    menuOf(/kpi\.html/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Design" }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Open in Design" })
    );
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s2", ref: "artifacts/kpi.html", pageName: "kpi.html" },
        null,
        false
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("confirms before deleting a kept file, saying who loses it and how to get it back", async () => {
    const props = renderPage();
    menuOf(/deck\.pptx/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete “deck.pptx”?" });
    expect(dialog.textContent).toContain("Recently deleted");
    expect(props.files.onDelete).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(props.files.onDelete).toHaveBeenCalledWith(kept, "s1"));
  });

  it("offers no delete when no chat of that project is known, or for a chat's own file", () => {
    const { sessionId: _source, sessionTitle: _title, ...rest } = kept;
    const orphan: LibraryEntry = { ...rest, projectId: "p2" };
    renderPage({
      listing: listing([orphan, report]),
      context: { displayedSessionId: "s1", activeProjectId: "p1" }
    });
    menuOf(/deck\.pptx/);
    expect(screen.queryByRole("menuitem", { name: "Delete…" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    menuOf(/report\.docx/);
    expect(screen.queryByRole("menuitem", { name: "Delete…" })).toBeNull();
  });

  it("shows the recently deleted files with Restore and a confirmed Delete now", async () => {
    const gone = {
      id: "d1",
      ref: "library/old",
      name: "old.pdf",
      deletedAt: Date.now() - 3_600_000,
      expiresAt: Date.UTC(2031, 0, 5),
      keptBy: "s1"
    };
    const props = renderPage({ files: filesActions({ deleted: [gone] }) });
    fireEvent.click(screen.getByRole("button", { name: "Recently deleted · 1" }));
    const row = screen.getByText("old.pdf").closest("li")!;
    expect(within(row).getByText(/Quarterly plan/)).toBeDefined();
    expect(within(row).getByText(/Deleted for good on/)).toBeDefined();
    fireEvent.click(within(row).getByRole("button", { name: "Restore" }));
    expect(props.files.onRestore).toHaveBeenCalledWith(gone);
    fireEvent.click(within(row).getByRole("button", { name: "Delete now…" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog", { name: "Delete “old.pdf” for good?" })).getByRole(
        "button",
        { name: "Delete now" }
      )
    );
    await waitFor(() => expect(props.files.onPurge).toHaveBeenCalledWith(gone));
  });

  it("adds files only where the home can, and says when older copies differ", () => {
    const onAddFiles = vi.fn();
    renderPage({ files: filesActions({ onAddFiles, differingCopies: 2 }) });
    fireEvent.click(screen.getByRole("button", { name: "Add files…" }));
    expect(onAddFiles).toHaveBeenCalled();
    expect(screen.getByText(/2 older copies differ/)).toBeDefined();
  });

  it("shows empty, loading and error states", () => {
    const { unmount } = render(
      <LibraryPage
        {...{
          mode: "light",
          listing: listing([]),
          loading: false,
          error: null,
          onRetry: vi.fn(),
          context: { displayedSessionId: null, activeProjectId: "p1" },
          loader: null,
          onOpen: vi.fn(),
          onGoToChat: vi.fn(),
          files: filesActions()
        }}
      />
    );
    expect(screen.getByText("Nothing here yet")).toBeDefined();
    expect(screen.getByText("Files your chats create show up here.")).toBeDefined();
    unmount();
    const onRetry = vi.fn();
    renderPage({ listing: null, error: "runtime offline", onRetry });
    expect(screen.getByRole("alert").textContent).toContain("runtime offline");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalled();
  });
});
