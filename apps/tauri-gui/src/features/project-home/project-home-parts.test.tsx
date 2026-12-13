// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryEntry } from "../library/library-model.js";
import type { StartRequest } from "../../application/start-chat.js";
import { ProjectHomeChatsTab } from "./ProjectHomeChatsTab.js";
import { ProjectHomeSectionPage } from "./ProjectHomeSectionPage.js";
import { InstructionsSection, SourcesSection } from "./ProjectKnowledgeSections.js";
import { chatFileCounts, projectGlance } from "./project-home-model.js";

afterEach(cleanup);

const project = { id: "p1", name: "Garden", documentCount: 2, readOnlyPathCount: 1 };
function kept(name: string): LibraryEntry {
  return {
    path: `library/${name}`,
    area: "library",
    absolutePath: `/p/library/${name}`,
    size: 1,
    modifiedAt: 1,
    projectId: "p1"
  } as unknown as LibraryEntry;
}

describe("project home glance", () => {
  it("states only what is set, and names the one thing worth adding", () => {
    const glance = projectGlance({
      project: { ...project, workingFolder: { path: "/home/me/Beds", label: "Beds" } },
      instructions: "  Water daily.  ",
      memoryCount: 0,
      indexStatus: null,
      libraryEntries: ["a", "b", "c", "d", "e", "f"].map(kept),
      homeDir: "/home/me"
    });
    expect(glance.instructionPreview).toBe("Water daily.");
    expect(glance.workingFolderPath).toBe("~/Beds");
    expect(glance.readOnlyPathCount).toBe(1);
    expect(glance.memoryCount).toBe(0);
    expect(glance.indexFileCount).toBeNull();
    expect(glance.gap).toBeNull();
    expect(glance.fileCount).toBe(6);
    expect(glance.recentFiles).toHaveLength(4);
  });

  it("asks for a working folder first, then a read-only folder", () => {
    const base = { instructions: "", memoryCount: null, indexStatus: null, libraryEntries: [] };
    expect(projectGlance({ ...base, project: { readOnlyPathCount: 2 } }).gap).toBe("workingFolder");
    expect(
      projectGlance({
        ...base,
        project: { workingFolder: { path: "/w", label: "w" }, readOnlyPathCount: 0 }
      }).gap
    ).toBe("readOnlyFolder");
  });

  it("counts a chat's files once when it saved one to the project", () => {
    const own = (path: string, extra: object): LibraryEntry =>
      ({ ...kept("x"), path, ...extra }) as unknown as LibraryEntry;
    const counts = chatFileCounts([
      own("artifacts/a.md", { area: "session", sessionId: "c1", promoted: true }),
      own("library/a/a.md", { origin: { kind: "chat", sessionId: "c1" } }),
      own("artifacts/b.md", { area: "session", sessionId: "c1" }),
      own("library/u.md", { origin: { kind: "user" } })
    ]);
    expect(counts.get("c1")).toBe(2);
    expect(counts.size).toBe(1);
  });
});

describe("Chats tab", () => {
  it("lists the chats under date headings, folds automation runs and starts a chat", async () => {
    const onStartChat = vi.fn(async (_request: StartRequest) => {});
    const onShowFiles = vi.fn();
    const onEditInstructions = vi.fn();
    const now = Date.now();
    render(
      <ProjectHomeChatsTab
        mode="light"
        project={project}
        chats={[
          {
            id: "c1",
            title: "Seeds",
            updatedAt: now,
            projectId: "p1",
            preview: "Sow the beans after the last frost"
          },
          {
            id: "r1",
            title: "Run one",
            updatedAt: now - 1000,
            projectId: "p1",
            origin: { agent: "Digest", trigger: "schedule" }
          },
          {
            id: "r2",
            title: "Run two",
            updatedAt: now - 2000,
            projectId: "p1",
            origin: { agent: "Digest", trigger: "schedule" }
          }
        ]}
        activity={{}}
        fileCounts={new Map([["c1", 2]])}
        glance={projectGlance({
          project,
          instructions: "",
          memoryCount: 4,
          indexStatus: null,
          libraryEntries: [kept("a")]
        })}
        renamingId={null}
        composer={{}}
        onStartChat={onStartChat}
        onOpenChat={vi.fn()}
        onChatMenu={vi.fn()}
        onRename={vi.fn()}
        onCancelRename={vi.fn()}
        glanceActions={{
          onEditInstructions,
          onShowFiles,
          onAddWorkingFolder: vi.fn(),
          onAddReadOnlyFolder: vi.fn()
        }}
      />
    );
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "Plan the beds" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onStartChat).toHaveBeenCalled());
    expect(onStartChat.mock.calls[0]?.[0].text).toBe("Plan the beds");
    expect(screen.getByRole("heading", { name: "Today" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Seeds/ })).toBeDefined();
    expect(screen.getByText("2 files")).toBeDefined();
    expect(screen.getByText("Sow the beans after the last frost")).toBeDefined();
    // The composer names the project instead of picking a whimsical line.
    expect(screen.getByPlaceholderText("Start a chat in Garden")).toBeDefined();
    // A row without a preview stays one line.
    expect(screen.getByRole("button", { name: /Digest · 2 runs/ }).textContent).not.toContain(
      "Sow"
    );
    // The two runs are one row until it is opened.
    expect(screen.queryByRole("button", { name: /Run one/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Digest · 2 runs/ }));
    expect(screen.getByRole("button", { name: /Run one/ })).toBeDefined();
    expect(screen.getByText(/Tell Mokun how to work/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Add instructions" }));
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(onEditInstructions).toHaveBeenCalled();
    expect(onShowFiles).toHaveBeenCalled();
  });
});

describe("chat previews", () => {
  it("show plain text, not the markdown the answer was written in", () => {
    render(
      <ProjectHomeChatsTab
        mode="light"
        project={project}
        chats={[
          {
            id: "c1",
            title: "Opening hours",
            updatedAt: Date.now(),
            projectId: "p1",
            preview: "- Weekdays: **8 to 5**\n- Sunday: _closed_"
          }
        ]}
        activity={{}}
        fileCounts={new Map()}
        glance={projectGlance({
          project,
          instructions: "",
          memoryCount: null,
          indexStatus: null,
          libraryEntries: []
        })}
        renamingId={null}
        composer={{}}
        onStartChat={vi.fn()}
        onOpenChat={vi.fn()}
        onChatMenu={vi.fn()}
        onRename={vi.fn()}
        onCancelRename={vi.fn()}
        glanceActions={{
          onEditInstructions: vi.fn(),
          onShowFiles: vi.fn(),
          onAddWorkingFolder: vi.fn(),
          onAddReadOnlyFolder: vi.fn()
        }}
      />
    );
    expect(screen.getByText("Weekdays: 8 to 5 Sunday: closed")).toBeDefined();
  });
});

describe("Knowledge sections hold content, not switches", () => {
  it("has no switch in Instructions or Sources and one read-only index line", () => {
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(
      <>
        <InstructionsSection mode="light" value="Be brief." onChange={vi.fn()} />
        <SourcesSection
          mode="light"
          contextFiles={[
            {
              key: "p1:library::library/a/a.md",
              name: "a.md",
              subtitle: "2 KB · Quarterly plan",
              glyph: "file-text",
              onRemove
            }
          ]}
          readOnlyPaths={[]}
          indexLine="12 files"
          onAddDocument={vi.fn()}
          onAddPath={vi.fn()}
          onRemovePath={vi.fn()}
          onOpenSearchSettings={onOpen}
        />
      </>
    );
    expect(container.querySelectorAll('[role="switch"], input[type="checkbox"]')).toHaveLength(0);
    expect(screen.getByText("12 files")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Search settings" }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("lists the files In context from the files list and takes one out of context", () => {
    const onRemove = vi.fn();
    render(
      <SourcesSection
        mode="light"
        contextFiles={[
          { key: "k", name: "brief.pdf", subtitle: "2 KB · Added by you", glyph: "file", onRemove }
        ]}
        readOnlyPaths={[]}
        indexLine={undefined}
        onAddDocument={vi.fn()}
        onAddPath={vi.fn()}
        onRemovePath={vi.fn()}
        onOpenSearchSettings={vi.fn()}
      />
    );
    expect(screen.getByText("Files in context")).toBeDefined();
    expect(screen.getByText("2 KB · Added by you")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /brief\.pdf/ }));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe("section page", () => {
  const sections = [
    { id: "general", title: "General", glyph: "gear" },
    { id: "mcp", title: "Connectors", glyph: "plug" }
  ] as const;

  it("lists the sections beside the chosen one and reports a pick", () => {
    const onSelect = vi.fn();
    render(
      <ProjectHomeSectionPage
        mode="light"
        label="Settings"
        sections={sections}
        selection="general"
        onSelect={onSelect}
      >
        <p>general body</p>
      </ProjectHomeSectionPage>
    );
    expect(screen.getByText("general body")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Connectors" }));
    expect(onSelect).toHaveBeenCalledWith("mcp");
  });
});
