// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportCommitParams, ImportPreview } from "../../domain/import-preview.js";
import type { ImportDeps } from "./import-deps.js";
import { leftOutSummary } from "./ImportArchive.js";
import { ImportFlow } from "./ImportFlow.js";

afterEach(cleanup);

const pastePreview: ImportPreview = {
  previewId: "p1",
  app: "chatgpt",
  sorted: true,
  profile: { preferredName: "Ada", aboutUser: "Grows tomatoes on a balcony" },
  style: { answerTone: "warm" },
  memories: [
    { id: "m1", text: "Prefers metric units", secret: false, past: false, defaultKeep: true },
    { id: "m2", text: "Token sk-abc123", secret: true, past: false, defaultKeep: false },
    { id: "m3", text: "Trip to Oslo in May", secret: false, past: true, defaultKeep: true }
  ],
  projects: [],
  looseConversations: { count: 0 },
  skipped: 0,
  leftOut: { images: 0, files: 0, chats: 0 }
};

const archivePreview: ImportPreview = {
  previewId: "a1",
  app: "claude",
  sorted: false,
  profile: {},
  style: {},
  memories: [],
  projects: [
    { id: "pr1", name: "Balcony garden", hasInstructions: true, fileCount: 2, conversationCount: 4 }
  ],
  looseConversations: {
    count: 6,
    earliest: "2025-03-02T10:00:00Z",
    latest: "2026-05-20T10:00:00Z"
  },
  customInstructions: "Answer briefly.",
  skipped: 0,
  leftOut: { images: 0, files: 0, chats: 0 }
};

function makeDeps(over: Partial<ImportDeps> = {}): ImportDeps {
  return {
    previewPaste: vi.fn(async () => ({ kind: "ok" as const, preview: pastePreview })),
    pick: vi.fn(async () => ({ kind: "ok" as const, preview: archivePreview })),
    drop: null,
    commit: vi.fn(async (_params: ImportCommitParams) => ({
      kind: "ok" as const,
      committed: {
        batchId: "b1",
        counts: { memories: 1, projects: 1, files: 2, chats: 10 },
        generalMemoryInactive: false,
        learning: true
      }
    })),
    context: vi.fn(async () => ({
      model: { provider: "lmstudio", providerName: "LM Studio", model: "qwen-7b", local: true },
      chatSpaceMemory: false
    })),
    openUrl: vi.fn(),
    forget: vi.fn(),
    ...over
  };
}

describe("what an export leaves behind", () => {
  it("is said in one line without zero counts, and not at all when everything comes along", () => {
    expect(leftOutSummary(archivePreview)).toBeNull();
    const partial = { ...archivePreview, skipped: 1, leftOut: { images: 17, files: 0, chats: 1 } };
    expect(leftOutSummary(partial)).toBe(
      "Not included: 17 images · 1 group or Codex chat · 1 unreadable item"
    );
  });
});

describe("the way to an export", () => {
  it("opens the help article of ChatGPT and of Claude", () => {
    const deps = makeDeps();
    render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "ChatGPT: How to export" }));
    fireEvent.click(screen.getByRole("button", { name: "Claude: How to export" }));
    expect(vi.mocked(deps.openUrl).mock.calls).toEqual([
      ["https://help.openai.com/articles/7260999"],
      ["https://support.claude.com/articles/9450526"]
    ]);
  });

  it("names the other assistants and keeps the detail of each as a tooltip", () => {
    render(<ImportFlow mode="light" deps={makeDeps()} onKept={vi.fn()} />);
    expect(screen.getByText("Open WebUI").closest("[title]")?.getAttribute("title")).toBe(
      "Chats: Settings › Data Controls › Export"
    );
  });
});

describe("the drop zone", () => {
  it("reads what is dropped on it like a picked file, and shows the hover", async () => {
    let events: { over: (on: boolean) => void; dropped: () => void } | null = null;
    const stop = vi.fn();
    const read = vi.fn(async () => ({ kind: "ok" as const, preview: archivePreview }));
    const deps = makeDeps({
      drop: {
        watch: (_zone, handlers) => {
          events = handlers;
          return stop;
        },
        read
      }
    });
    const { unmount } = render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    expect(screen.getByText("Drop the .zip or folder here")).toBeTruthy();
    act(() => events?.dropped());
    expect(read).toHaveBeenCalledWith(false);
    await screen.findByText("Balcony garden");
    unmount();
    expect(stop).toHaveBeenCalled();
  });

  it("says why when what was dropped cannot be read", async () => {
    let events: { over: (on: boolean) => void; dropped: () => void } | null = null;
    const deps = makeDeps({
      drop: {
        watch: (_zone, handlers) => {
          events = handlers;
          return () => undefined;
        },
        read: vi.fn(async () => ({
          kind: "refused" as const,
          error: "Drop a .zip or .json export, or a folder."
        }))
      }
    });
    render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    act(() => events?.dropped());
    expect(await screen.findByText("Drop a .zip or .json export, or a folder.")).toBeTruthy();
  });
});

describe("projects an export leaves unnamed", () => {
  const note = /does not include project names/;
  const openArchive = async (preview: ImportPreview): Promise<void> => {
    const deps = makeDeps({ pick: vi.fn(async () => ({ kind: "ok" as const, preview })) });
    render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose a file…" }));
    await screen.findByText("Balcony garden");
  };

  it("says where the names come from and that they can be changed", async () => {
    const projects = archivePreview.projects.map((p) => ({ ...p, nameFromChat: true as const }));
    await openArchive({ ...archivePreview, projects });
    expect(screen.getByText(note).textContent).toContain("rename the projects after the import");
  });

  it("says that the chats come along outside the projects when the export does not link them", async () => {
    const projects = archivePreview.projects.map((p) => ({ ...p, conversationCount: 0 }));
    await openArchive({ ...archivePreview, projects, projectChatsUnknown: true });
    expect(screen.getByText(/does not say which chat belongs to which project/)).toBeTruthy();
    expect(screen.getByText("instructions · 2 files")).toBeTruthy();
  });

  it("says nothing when the export names them", async () => {
    await openArchive(archivePreview);
    expect(screen.queryByText(note)).toBeNull();
  });
});

describe("paste → review → keep", () => {
  it("commits the ticked memories with their edits and the profile", async () => {
    const deps = makeDeps();
    const onKept = vi.fn();
    render(<ImportFlow mode="light" deps={deps} onKept={onKept} />);
    fireEvent.click(screen.getByRole("button", { name: "Start with memories" }));
    fireEvent.change(screen.getByLabelText("Answer of your old assistant"), {
      target: { value: "- Prefers metric units\n- Trip to Oslo in May\n" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Open Claude ↗" }));
    expect(deps.openUrl).toHaveBeenCalledWith("https://claude.ai");
    fireEvent.click(screen.getByRole("button", { name: "Sort it for me" }));

    await screen.findByRole("heading", { name: "Here is what Mokun would keep" });
    expect(deps.previewPaste).toHaveBeenCalledWith(expect.stringContaining("Oslo"), "claude");
    expect(screen.getByText("2 of 3 kept")).toBeTruthy();
    expect(screen.getByText("Looks like a secret. Mokun never keeps keys in memory.")).toBeTruthy();
    expect((screen.getAllByLabelText("Keep this memory")[1] as HTMLInputElement).disabled).toBe(
      true
    );

    // Untick the past event, edit the first memory.
    fireEvent.click(screen.getAllByLabelText("Keep this memory")[2]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit memory" })[0]!);
    fireEvent.change(screen.getByRole("textbox", { name: "Edit memory" }), {
      target: { value: "Prefers metric units and 24-hour time" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Keep profile and 1 memory" }));

    await waitFor(() => expect(deps.commit).toHaveBeenCalledTimes(1));
    expect(deps.commit).toHaveBeenCalledWith({
      previewId: "p1",
      profile: { preferredName: "Ada", aboutUser: "Grows tomatoes on a balcony" },
      style: { answerTone: "warm" },
      memories: [{ id: "m1", text: "Prefers metric units and 24-hour time" }],
      projectIds: [],
      chats: "none",
      rememberGeneralChats: true
    });
    await waitFor(() => expect(onKept).toHaveBeenCalledTimes(1));
    expect(onKept.mock.calls[0]![0]).toMatchObject({ app: "chatgpt", profile: true, more: false });
  });

  it("leaves out the remember question when memory is already on in general chats", async () => {
    const deps = makeDeps({
      context: vi.fn(async () => ({ model: null, chatSpaceMemory: true }))
    });
    render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Start with memories" }));
    fireEvent.change(screen.getByLabelText("Answer of your old assistant"), {
      target: { value: "- one line" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Sort it for me" }));
    await screen.findByRole("heading", { name: "Here is what Mokun would keep" });
    expect(screen.queryByText("Remember new things from general chats too")).toBeNull();
  });
});

describe("export archive", () => {
  async function openArchive(deps: ImportDeps): Promise<void> {
    render(<ImportFlow mode="light" deps={deps} onKept={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose a file…" }));
    await screen.findByRole("heading", { name: /Your Claude export/ });
  }

  it("keeps Import disabled until the chats and the learning are both answered", async () => {
    const deps = makeDeps();
    await openArchive(deps);
    expect(deps.pick).toHaveBeenCalledWith("files", false);
    expect(
      screen.getByText("10 chats from March 2025 to May 2026 · 1 project · custom instructions")
    ).toBeTruthy();
    const importButton = screen.getByRole("button", {
      name: "Import 1 project and the chats"
    }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);

    fireEvent.click(
      screen.getByRole("radio", {
        name: "Only searchable. Out of sight; Mokun looks things up in them when you ask."
      })
    );
    expect(importButton.disabled).toBe(true);
    fireEvent.click(
      screen.getByRole("radio", {
        name: "Yes, on this Mac with qwen-7b. Nothing leaves this Mac."
      })
    );
    expect(importButton.disabled).toBe(false);

    fireEvent.click(importButton);
    await waitFor(() => expect(deps.commit).toHaveBeenCalledTimes(1));
    expect(deps.commit).toHaveBeenCalledWith({
      previewId: "a1",
      memories: [],
      projectIds: ["pr1"],
      chats: "searchable",
      learn: { provider: "lmstudio", model: "qwen-7b" }
    });
  });

  it("names the provider when the model is in the cloud", async () => {
    const deps = makeDeps({
      context: vi.fn(async () => ({
        model: {
          provider: "openrouter",
          providerName: "OpenRouter",
          model: "big-model",
          local: false
        },
        chatSpaceMemory: true
      }))
    });
    await openArchive(deps);
    expect(
      screen.getByRole("radio", {
        name: "Yes, with big-model. Faster; your chats are sent to OpenRouter."
      })
    ).toBeTruthy();
  });

  it("adds another file through the picker, keeping the earlier ones", async () => {
    const deps = makeDeps();
    await openArchive(deps);
    fireEvent.click(screen.getByRole("button", { name: "Add another file" }));
    await waitFor(() => expect(deps.pick).toHaveBeenCalledWith("files", true));
  });

  it("offers no file picker without the desktop app", () => {
    render(<ImportFlow mode="light" deps={makeDeps({ pick: null })} onKept={vi.fn()} />);
    expect(
      (screen.getByRole("button", { name: "Choose a file…" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });
});
