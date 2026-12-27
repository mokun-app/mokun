// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { OpenInDesignOutcome } from "../chat/OpenInDesignPanel.js";
import { useState } from "react";
import type { JSX } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import type { TodoItemView } from "../../domain/todo.js";
import { ChatOverviewPanel, type ChatOverviewPanelProps } from "./ChatOverviewPanel.js";
import type { OverviewSource } from "./chat-overview-model.js";

const entry = (
  path: string,
  origin: ArtifactEntry["origin"],
  size = 2048,
  category?: ArtifactEntry["category"]
): ArtifactEntry => ({
  path,
  displayName: path.split("/").pop() ?? path,
  size,
  modifiedAt: 0,
  origin,
  category,
  source: origin === "uploaded" ? "User upload" : "create_artifact"
});

const createFolder = vi.fn(async () => ({ folderId: "f9" }));
const created = entry("artifacts/report.html", "generated");
const skill = entry("skill_output/data.csv", "generated", 2048, "skills");
const upload = entry("/Users/dev/photo.png", "uploaded", 0);

const source = (index: number): OverviewSource => ({
  url: `https://site${index}.example/page`,
  title: `Page ${index}`,
  domain: `site${index}.example`,
  target: { kind: "external", href: `https://site${index}.example/page` }
});

/** Owns the selection like the inspector store does. */
function Harness(
  props: Partial<ChatOverviewPanelProps> & { onSelectSpy?: (path: string | null) => void }
): JSX.Element {
  const [selected, setSelected] = useState<string | null>(props.selectedPath ?? null);
  return (
    <ChatOverviewPanel
      mode="light"
      artifacts={[]}
      todos={[]}
      sources={[]}
      sessionId="s1"
      loader={null}
      {...props}
      selectedPath={selected}
      onSelect={(path) => {
        props.onSelectSpy?.(path);
        setSelected(path);
      }}
    />
  );
}

describe("ChatOverviewPanel", () => {
  it("is the table of contents only: no Session row ahead of the sections", () => {
    render(<Harness sessionId="row-1" sources={[source(1)]} />);
    expect(screen.queryByRole("region", { name: "Session" })).toBeNull();
    expect(
      screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))
    ).toEqual(["Sources"]);
  });
});

describe("ChatOverviewPanel sections", () => {
  it("counts each section in its header and leaves out the empty ones", () => {
    render(
      <Harness
        sessionId="sec-1"
        artifacts={[created, skill]}
        sources={[source(1), source(2), source(3)]}
      />
    );
    expect(
      within(screen.getByRole("region", { name: "Files" })).getByRole("heading", { level: 3 })
        .textContent
    ).toContain("2");
    expect(
      within(screen.getByRole("region", { name: "Sources" })).getByRole("heading", { level: 3 })
        .textContent
    ).toContain("3");
    expect(screen.queryByRole("region", { name: "Plan" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Project library" })).toBeNull();
  });

  it("collapses a section from its header and remembers it per chat", () => {
    const first = render(<Harness sessionId="sec-2" sources={[source(1)]} />);
    const header = screen.getByRole("button", { name: /Sources/ });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(header);
    expect(screen.getByText("Page 1")).toBeDefined();
    first.unmount();
    render(<Harness sessionId="sec-2" sources={[source(1)]} />);
    expect(screen.getByRole("button", { name: /Sources/ }).getAttribute("aria-expanded")).toBe(
      "true"
    );
  });
});

describe("ChatOverviewPanel", () => {
  it("shows the empty hero when there is no plan, file or source", () => {
    render(<Harness />);
    expect(screen.getByText("Nothing here yet")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Files" })).toBeNull();
  });

  it("renders the plan with effective status, no count, and finished steps folded into one row", () => {
    const todos: TodoItemView[] = [
      { id: "a", content: "1. Research", status: "completed" },
      { id: "b", content: "Draft", status: "in_progress" },
      { id: "c", content: "Dropped", status: "cancelled" },
      { id: "d", content: "Ship", status: "pending" }
    ];
    render(<Harness todos={todos} />);
    const plan = screen.getByRole("region", { name: "Plan" });
    expect(within(plan).getByRole("heading", { level: 3 }).textContent).not.toMatch(/\d/);
    expect(within(plan).getByRole("img", { name: "In progress" })).toBeDefined();
    expect(within(plan).getByText("Ship")).toBeDefined();
    expect(within(plan).queryByText("Research")).toBeNull();
    const fold = within(plan).getByRole("button", { name: "Done · 2" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(within(plan).getByText("Research")).toBeDefined();
    expect(within(plan).getByText("Dropped").style.textDecoration).toBe("line-through");
    expect(within(plan).queryByRole("progressbar")).toBeNull();
  });

  it("sets the running step on the row tier in ink and the waiting ones quieter", () => {
    const todos: TodoItemView[] = [
      { id: "b", content: "Draft", status: "in_progress" },
      { id: "d", content: "Ship", status: "pending" }
    ];
    render(<Harness todos={todos} />);
    const running = screen.getByText("Draft");
    const waiting = screen.getByText("Ship");
    expect(running.style.fontWeight).toBe("500");
    expect(waiting.style.fontWeight).toBe("400");
    expect(running.style.color).not.toBe(waiting.style.color);
  });

  it("groups files and drills into a tile, opening HTML in the Canvas", () => {
    const onOpenCanvas = vi.fn();
    const onViewed = vi.fn();
    const onSelectSpy = vi.fn();
    render(
      <Harness
        artifacts={[created, skill, upload]}
        onOpenCanvas={onOpenCanvas}
        onViewed={onViewed}
        onSelectSpy={onSelectSpy}
      />
    );
    expect(onViewed).toHaveBeenCalled();
    const files = screen.getByRole("region", { name: "Files" });
    expect(within(files).getByRole("list", { name: "Created" })).toBeDefined();
    expect(within(files).getByRole("list", { name: "Skill output" })).toBeDefined();
    expect(within(files).getByRole("list", { name: "Uploaded" })).toBeDefined();
    expect(within(files).getByRole("button", { name: "report.html, HTML" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "report.html, HTML" }));
    expect(onOpenCanvas).toHaveBeenCalledWith("artifacts/report.html");
    expect(onSelectSpy).toHaveBeenCalledWith("artifacts/report.html");
    // Detail view with the back row.
    expect(screen.getByRole("region", { name: "report.html details" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Overview/ }));
    expect(onSelectSpy).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("region", { name: "Files" })).toBeDefined();
  });

  it("offers Open in Design for a listed page, asks where, and calls the port with the chat and ref", async () => {
    const offered: ArtifactEntry = { ...created, canOpenInDesign: true };
    const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({ kind: "opened" }));
    const folders = [
      {
        id: "f1",
        name: "Brand X",
        createdAt: 1,
        updatedAt: 1,
        readOnlyPathCount: 0,
        documentCount: 0
      }
    ];
    render(
      <Harness
        artifacts={[offered, skill]}
        openInDesign={{ folders, open, createFolder, openExisting: vi.fn() }}
      />
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: /^data\.csv/ }));
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^report\.html/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Design" }));
    const dialog = screen.getByRole("dialog", { name: "Open “report.html” in Design" });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("radio", { name: /Brand X/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Open in Design" }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s1", ref: "artifacts/report.html", pageName: "report.html" },
        "f1",
        false
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the dialog and the refusal when the page cannot be opened, and Cancel opens nothing", async () => {
    const offered: ArtifactEntry = { ...created, canOpenInDesign: true };
    const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({
      kind: "refused",
      message: "Not a page"
    }));
    render(
      <Harness
        artifacts={[offered]}
        openInDesign={{ folders: [], open, createFolder, openExisting: vi.fn() }}
      />
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: /^report\.html/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Design" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Open in Design" })
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Not a page");
    expect(screen.getByRole("dialog")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("offers no Open in Design without the runtime's fact or without the port", () => {
    const { rerender } = render(
      <Harness
        artifacts={[created]}
        openInDesign={{ folders: [], open: vi.fn(), createFolder, openExisting: vi.fn() }}
      />
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: /^report\.html/ }));
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    rerender(<Harness artifacts={[{ ...created, canOpenInDesign: true }]} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^report\.html/ }));
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
  });

  it("badges the canvas file and says so in its detail", () => {
    render(<Harness artifacts={[created]} canvasPath={created.path} onFocusCanvas={() => {}} />);
    const tile = screen.getByRole("button", { name: "report.html, HTML, in Canvas" });
    expect(tile.textContent).toContain("In Canvas");
    fireEvent.click(tile);
    expect(screen.getByText("Showing in Canvas")).toBeDefined();
  });

  it("drills straight into an externally selected (revealed) file", () => {
    render(<Harness artifacts={[created, upload]} selectedPath={upload.path} />);
    expect(screen.getByRole("region", { name: "photo.png details" })).toBeDefined();
  });

  it("offers the file filter only past eight files", () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      entry(`artifacts/file-${index}.md`, "generated")
    );
    const { rerender } = render(<Harness artifacts={many.slice(0, 8)} />);
    expect(screen.queryByLabelText("Filter files")).toBeNull();
    rerender(<Harness artifacts={many} />);
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "file-3" } });
    expect(screen.getAllByRole("button", { name: /^file-/ })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "zzz" } });
    expect(screen.getByText("No files match “zzz”.")).toBeDefined();
  });

  it("shows the project library as its own section and badges promoted files", () => {
    const promoted = { ...created, promoted: true };
    const shared = entry("library/brief.md", "generated", 2048, "library");
    render(<Harness artifacts={[promoted, shared]} onPromote={() => {}} />);
    const files = screen.getByRole("region", { name: "Files" });
    expect(
      within(files).getByRole("button", { name: "report.html, HTML, in library" }).textContent
    ).toContain("In library");
    expect(within(files).queryByText("brief.md")).toBeNull();
    const library = screen.getByRole("region", { name: "Project library" });
    expect(within(library).getByRole("button", { name: "brief.md, Text" })).toBeDefined();
  });

  it("shows a source whose title is its domain without a second line", () => {
    render(<Harness sources={[{ ...source(1), title: "site1.example" }]} sessionId="dom-1" />);
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    expect(screen.getAllByText("site1.example")).toHaveLength(1);
  });

  it("lists six sources, then expands to all of them", () => {
    render(<Harness sources={Array.from({ length: 8 }, (_, index) => source(index))} />);
    fireEvent.click(screen.getByRole("button", { name: /Sources/ }));
    const sources = screen.getByRole("region", { name: "Sources" });
    expect(within(sources).getAllByRole("listitem")).toHaveLength(6);
    const first = within(sources).getByRole("button", { name: "Page 0 — site0.example" });
    expect(first.title).toBe("https://site0.example/page");
    expect(first.textContent).toBe("SPage 0site0.example");
    fireEvent.click(within(sources).getByRole("button", { name: "Show all 8" }));
    expect(within(sources).getAllByRole("listitem")).toHaveLength(8);
    expect(within(sources).getByRole("button", { name: "Show fewer" })).toBeDefined();
  });
});
