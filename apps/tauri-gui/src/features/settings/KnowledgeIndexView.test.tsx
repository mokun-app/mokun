// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { KNOWLEDGE_INDEX_RELOAD_DEBOUNCE_MS, KnowledgeIndexView } from "./KnowledgeIndexView.js";
import type { KnowledgeIndexStatus } from "../../domain/knowledge-index-presentation.js";

function status(overrides: Partial<KnowledgeIndexStatus> = {}): KnowledgeIndexStatus {
  return {
    available: true,
    enabled: true,
    fileCount: 12,
    chunkCount: 40,
    lastIndexedAt: null,
    lastError: null,
    sources: [
      {
        path: "/home/me/Kunden",
        label: "Kunden",
        kind: "read-only",
        fileCount: 12,
        chunkCount: 40,
        lastIndexedAt: null,
        errorCount: 3,
        errors: [{ path: "/home/me/Kunden/2024/Angebot.docx", error: "Not a .docx file." }]
      }
    ],
    other: null,
    storageBytes: null,
    embeddedChunkCount: null,
    embeddableChunkCount: null,
    embeddingsEnabled: null,
    paused: false,
    ...overrides
  };
}

function progress(stage: string, searchableFiles = 4): unknown {
  return {
    stage,
    stages: {
      scanning: { done: 12, total: 12 },
      extracting: { done: 6, total: 12 },
      ocr: { done: 0, total: 0 },
      embedding: { done: 0, total: 0 }
    },
    currentFile: null,
    searchableFiles,
    totalFiles: 12,
    etaSeconds: 90,
    reason: null,
    errors: { count: 0, first: [] }
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("KnowledgeIndexView", () => {
  it("lists each folder and names the files that failed behind a disclosure", async () => {
    const onOpenPath = vi.fn();
    render(
      <KnowledgeIndexView
        mode="light"
        load={vi.fn().mockResolvedValue(status())}
        progress={null}
        homeDir="/home/me"
        onSetPaused={vi.fn()}
        onOpenPath={onOpenPath}
        revealLabel="Show in Files"
      />
    );

    expect(await screen.findByText("Kunden")).toBeDefined();
    expect(screen.getByText("~/Kunden")).toBeDefined();
    expect(screen.getByText("12 files · 40 passages")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Show in Files"));
    expect(onOpenPath).toHaveBeenCalledWith("/home/me/Kunden", true);

    expect(screen.queryByText("2024/Angebot.docx")).toBeNull();
    fireEvent.click(screen.getByText("3 files could not be read"));
    expect(screen.getByText("2024/Angebot.docx")).toBeDefined();
    expect(screen.getByText("and 2 more")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Open 2024/Angebot.docx"));
    expect(onOpenPath).toHaveBeenCalledWith("/home/me/Kunden/2024/Angebot.docx", false);
  });

  it("shows the search-off and nothing-indexed empty states", async () => {
    render(
      <KnowledgeIndexView
        mode="dark"
        load={vi.fn().mockResolvedValue(status({ enabled: false, sources: [] }))}
        progress={null}
        homeDir=""
        onSetPaused={vi.fn()}
      />
    );
    expect(await screen.findByText("Document search is off")).toBeDefined();

    cleanup();
    render(
      <KnowledgeIndexView
        mode="dark"
        load={vi.fn().mockResolvedValue(status({ sources: [] }))}
        progress={null}
        homeDir=""
        onSetPaused={vi.fn()}
      />
    );
    expect(await screen.findByText("Nothing indexed yet")).toBeDefined();
  });

  it("pauses a running pass and reloads once its counts settle", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const load = vi.fn().mockResolvedValue(status());
    const onSetPaused = vi.fn();
    const { rerender } = render(
      <KnowledgeIndexView
        mode="light"
        load={load}
        progress={progress("extracting")}
        homeDir=""
        onSetPaused={onSetPaused}
      />
    );
    expect(await screen.findByText("Indexing…")).toBeDefined();
    expect(screen.getByText("4 of 12 files are already searchable.")).toBeDefined();
    fireEvent.click(screen.getByText("Pause"));
    expect(onSetPaused).toHaveBeenCalledWith(true);
    expect(load).toHaveBeenCalledTimes(1);
    // The persisted pause is read back once the runtime has answered.
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    rerender(
      <KnowledgeIndexView
        mode="light"
        load={load}
        progress={progress("extracting", 8)}
        homeDir=""
        onSetPaused={onSetPaused}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(KNOWLEDGE_INDEX_RELOAD_DEBOUNCE_MS);
    });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  });

  describe("maintenance", () => {
    const withStorage = (overrides: Partial<KnowledgeIndexStatus> = {}): KnowledgeIndexStatus =>
      status({
        storageBytes: 412_000_000,
        embeddedChunkCount: 4500,
        embeddingsEnabled: true,
        chunkCount: 9000,
        ...overrides
      });

    function view(
      load: Mock<() => Promise<KnowledgeIndexStatus | null>>,
      onClear: Mock<(rebuild: boolean) => Promise<boolean>>,
      onSetPaused = vi.fn()
    ) {
      return render(
        <KnowledgeIndexView
          mode="light"
          load={load}
          progress={null}
          homeDir=""
          onSetPaused={onSetPaused}
          onClear={onClear}
        />
      );
    }

    it("shows the index size and the embedded passages", async () => {
      view(vi.fn().mockResolvedValue(withStorage()), vi.fn());
      expect(await screen.findByText("Index size: 412 MB")).toBeDefined();
      expect(screen.getByText("Meaning search: 4,500 of 9,000 passages")).toBeDefined();
    });

    it("rebuilds only after the confirmation and reloads the status", async () => {
      const load = vi.fn().mockResolvedValue(withStorage());
      const onClear = vi.fn().mockResolvedValue(true);
      view(load, onClear);
      fireEvent.click(await screen.findByText("Rebuild index"));
      expect(screen.getByRole("alertdialog")).toBeDefined();
      fireEvent.click(screen.getByText("Cancel"));
      expect(onClear).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).toBeNull();

      fireEvent.click(screen.getByText("Rebuild index"));
      fireEvent.click(screen.getByText("Rebuild"));
      expect(onClear).toHaveBeenCalledWith(true);
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      expect(screen.queryByText("That did not work — try again.")).toBeNull();
    });

    it("deletes behind a confirmation and offers to resume the paused index", async () => {
      const load = vi
        .fn()
        .mockResolvedValueOnce(withStorage())
        .mockResolvedValue(
          withStorage({
            sources: [],
            fileCount: 0,
            chunkCount: 0,
            storageBytes: 4096,
            paused: true
          })
        );
      const onClear = vi.fn().mockResolvedValue(true);
      const onSetPaused = vi.fn();
      view(load, onClear, onSetPaused);
      fireEvent.click(await screen.findByText("Delete index"));
      expect(screen.getByText("Delete the index?")).toBeDefined();
      fireEvent.click(screen.getByText("Delete"));
      expect(onClear).toHaveBeenCalledWith(false);

      expect(await screen.findByText("Indexing is paused")).toBeDefined();
      expect(screen.getByText("Indexing stays paused until you resume it.")).toBeDefined();
      expect(screen.getByText("Index size: 4.1 KB")).toBeDefined();
      fireEvent.click(screen.getByText("Resume"));
      expect(onSetPaused).toHaveBeenCalledWith(false);
    });

    it("says so when the runtime could not do it", async () => {
      const load = vi.fn().mockResolvedValue(withStorage());
      view(load, vi.fn().mockResolvedValue(false));
      fireEvent.click(await screen.findByText("Delete index"));
      fireEvent.click(screen.getByText("Delete"));
      expect(await screen.findByText("That did not work — try again.")).toBeDefined();
      expect(load).toHaveBeenCalledTimes(2);
    });

    it("hides the buttons without a runtime action and when search is off", async () => {
      view(vi.fn().mockResolvedValue(withStorage({ enabled: false })), vi.fn());
      await screen.findByText("Document search is off");
      expect(screen.queryByText("Rebuild index")).toBeNull();
      cleanup();
      render(
        <KnowledgeIndexView
          mode="light"
          load={vi.fn().mockResolvedValue(withStorage())}
          progress={null}
          homeDir=""
          onSetPaused={vi.fn()}
        />
      );
      await screen.findByText("Kunden");
      expect(screen.queryByText("Delete index")).toBeNull();
    });
  });
});
