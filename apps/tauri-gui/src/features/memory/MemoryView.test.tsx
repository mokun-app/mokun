// @vitest-environment jsdom
import { projectColorHex } from "../../domain/project-appearance.js";
import { darkPalette } from "../../ui/theme/tokens.js";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  MemoryView,
  memoryCategoryColor,
  memoryCategoryCounts,
  readMemoryEntry,
  type MemoryActions
} from "./MemoryView.js";
import { memoryRowNote, memoryRowsLeftOut } from "./memory-model.js";

const entries = [
  {
    id: "m1",
    topic: "Auth",
    content: "Auth lives in src/auth.ts",
    tags: ["auth", "backend"],
    confidence: 0.9
  },
  { id: "m2", topic: "Deploy", content: "Ship on Fridays never", tags: [] }
];

function actions(overrides: Partial<MemoryActions> = {}): MemoryActions & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    list: async (search: string) => {
      calls.push(`list:${search}`);
      return {
        memories: entries.filter((entry) =>
          entry.topic.toLowerCase().includes(search.toLowerCase())
        ),
        total: entries.length
      };
    },
    save: async () => {
      calls.push("save");
      return true;
    },
    add: async (fields) => {
      calls.push(`add:${fields.category}:${fields.topic}:${fields.tags.join("+")}`);
      return true;
    },
    remove: async () => {
      calls.push("remove");
      return true;
    },
    exportMarkdown: async () => {
      calls.push("export");
      return true;
    },
    clearAll: async () => {
      calls.push("clear");
      return { cleared: 2 };
    },
    ...overrides
  };
}

function openInfo(): void {
  fireEvent.click(screen.getByRole("button", { name: "How memory works" }));
}

/** Opens the info popover and runs one of its actions, which closes it. */
function pick(name: string): void {
  openInfo();
  fireEvent.click(screen.getByRole("button", { name }));
  expect(screen.queryByRole("dialog", { name: "How memory works" })).toBeNull();
}

const DAY = 86_400_000;

async function settled(actions: MemoryActions): Promise<void> {
  render(<MemoryView mode="light" actions={actions} />);
  // Data arrives after the search debounce; wait for the first row.
  await screen.findByText("Auth");
}

describe("MemoryView", () => {
  it("adds a memory the user writes under the category they pick", async () => {
    const api = actions();
    await settled(api);

    fireEvent.click(screen.getByRole("button", { name: "Add memory" }));
    fireEvent.click(screen.getByRole("button", { name: "Memory category" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Decision" }));
    fireEvent.change(screen.getByLabelText("Memory topic"), { target: { value: " Release day " } });
    fireEvent.change(screen.getByLabelText("Memory content"), {
      target: { value: "We release on Thursdays." }
    });
    fireEvent.change(screen.getByLabelText("Memory tags"), { target: { value: "release, team" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.calls).toContain("add:decision:Release day:release+team"));
    await waitFor(() => expect(screen.queryByLabelText("Memory topic")).toBeNull());
    expect(api.calls.filter((call) => call.startsWith("list:")).length).toBeGreaterThan(1);
  });

  it("keeps the form and says so when a new memory could not be saved", async () => {
    const api = actions({ add: async () => false });
    await settled(api);

    fireEvent.click(screen.getByRole("button", { name: "Add memory" }));
    fireEvent.change(screen.getByLabelText("Memory topic"), { target: { value: "Release day" } });
    fireEvent.change(screen.getByLabelText("Memory content"), { target: { value: "Thursdays." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Could not save memory")).toBeTruthy();
    expect(screen.getByLabelText("Memory topic")).toBeTruthy();
  });

  it("exports the memories as Markdown", async () => {
    const api = actions();
    await settled(api);
    pick("Export as Markdown…");
    await waitFor(() => expect(api.calls).toContain("export"));
    expect(screen.queryByText("Could not export memories")).toBeNull();
  });

  it("reports a failed export", async () => {
    await settled(actions({ exportMarkdown: async () => false }));
    pick("Export as Markdown…");
    expect(await screen.findByText("Could not export memories")).toBeTruthy();
  });

  it("shows the remember hint when no memory exists yet", async () => {
    render(
      <MemoryView
        mode="light"
        actions={actions({ list: async () => ({ memories: [], total: 0 }) })}
      />
    );
    expect(await screen.findByText("No memories yet")).toBeTruthy();
    expect(screen.getByText(/Ask it to "remember this"/)).toBeTruthy();
  });

  it("counts the chips from the store's byCategory, not the loaded rows", async () => {
    render(
      <MemoryView
        mode="light"
        actions={actions({
          list: async () => ({
            memories: [{ id: "m1", topic: "Auth", content: "x", tags: [], category: "fact" }],
            total: 340,
            byCategory: { fact: 300, decision: 40 }
          })
        })}
      />
    );
    await screen.findByText("Auth");
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "Facts 300" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Decisions 40" })).toBeTruthy();
  });

  it("reloads when the workspace key changes", async () => {
    const api = actions();
    const { rerender } = render(<MemoryView key="/a" mode="light" actions={api} />);
    await screen.findByText("Auth");
    rerender(<MemoryView key="/b" mode="light" actions={api} />);
    await waitFor(() => expect(api.calls.filter((call) => call === "list:").length).toBe(2));
  });

  it("lists the session maintenance counters in the info popover", async () => {
    const stats = vi.fn(async () => ({
      retrievals: 7,
      writes: 3,
      compactedMerges: 2,
      superseded: 1
    }));
    await settled(actions({ stats }));
    openInfo();
    expect(await screen.findByText("Maintenance (this session)")).toBeTruthy();
    for (const label of ["Retrieved", "Written", "Merged (compaction)", "Superseded"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("7")).toBeTruthy();
  });

  it("loads entries with tags and debounces search", async () => {
    vi.useFakeTimers();
    try {
      const api = actions();
      render(<MemoryView mode="dark" actions={api} />);
      expect(api.calls).toEqual([]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(api.calls).toEqual(["list:"]);
      expect(screen.getByText("Auth")).toBeDefined();
      fireEvent.change(screen.getByLabelText("Search memories"), { target: { value: "dep" } });
      fireEvent.change(screen.getByLabelText("Search memories"), { target: { value: "depl" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      // One debounced request for the settled query.
      expect(api.calls.filter((call) => call.startsWith("list:"))).toEqual(["list:", "list:depl"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("edits entries inline and deletes on confirm", async () => {
    const api = actions();
    await settled(api);
    fireEvent.click(screen.getByLabelText("Edit memory Auth"));
    fireEvent.change(screen.getByLabelText("Memory topic"), { target: { value: "Auth v2" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(api.calls).toContain("save"));
    fireEvent.click(screen.getByLabelText("Delete memory Deploy"));
    expect(api.calls).not.toContain("remove");
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })
    );
    await waitFor(() => expect(api.calls).toContain("remove"));
  });

  it("clears all memories on confirm and reports emptiness", async () => {
    const api = actions();
    await settled(api);
    pick("Clear all…");
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear all" })
    );
    await waitFor(() => expect(api.calls).toContain("clear"));
  });

  it("says so when a delete or clearing everything fails", async () => {
    await settled(
      actions({
        remove: async () => false,
        clearAll: async () => {
          throw new Error("store is locked");
        }
      })
    );
    fireEvent.click(screen.getByLabelText("Delete memory Deploy"));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })
    );
    expect(await screen.findByText("Remove failed")).toBeDefined();
    pick("Clear all…");
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear all" })
    );
    expect(await screen.findByText("store is locked")).toBeDefined();
  });

  it("validates entries defensively", () => {
    expect(
      readMemoryEntry({ id: "x", topic: "t", content: "c", tags: ["a", 1], confidence: "high" })
    ).toEqual({
      id: "x",
      topic: "t",
      content: "c",
      tags: ["a"]
    });
    expect(readMemoryEntry({ topic: "no-id" })).toBeNull();
    expect(readMemoryEntry(null)).toBeNull();
  });

  it("says memory is off in general chats and loads once the opt-in turns it on", async () => {
    const api = actions();
    const { rerender } = render(<MemoryView mode="light" actions={api} memoryEnabled={false} />);
    expect(screen.getByText("Memory is off in general chats")).toBeDefined();
    expect(screen.getByText(/Turn on Use memory in general chats above/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "How memory works" })).toBeNull();
    expect(api.calls).toEqual([]);

    rerender(<MemoryView mode="light" actions={api} memoryEnabled />);
    expect(await screen.findByText("Auth")).toBeDefined();
    expect(api.calls).toContain("list:");
    expect(screen.queryByText("Memory is off in general chats")).toBeNull();
  });

  it("opens the How memory works info popover", async () => {
    const api = actions();
    await settled(api);
    openInfo();
    expect(await screen.findByRole("dialog", { name: "How memory works" })).toBeDefined();
  });

  it("puts the memories under date headings and drops them for a search", async () => {
    const dated = [
      { ...entries[0]!, createdAt: Date.now() },
      { ...entries[1]!, createdAt: Date.now() - 40 * DAY }
    ];
    await settled(actions({ list: async () => ({ memories: dated, total: 2 }) }));
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
      "Today",
      "Older"
    ]);

    fireEvent.change(screen.getByLabelText("Search memories"), { target: { value: "auth" } });
    await waitFor(() => expect(screen.queryAllByRole("heading")).toEqual([]));
    expect(screen.getByRole("list", { name: "Memories" })).toBeTruthy();
  });

  it("opens a row in place with its age, confidence, tags and outside mark", async () => {
    const outside = {
      ...entries[0]!,
      createdAt: Date.now() - 3 * 3_600_000,
      fromOutsideContent: true
    };
    await settled(actions({ list: async () => ({ memories: [outside, entries[1]!], total: 2 }) }));
    const title = screen.getByRole("button", { name: "Auth" });
    expect(title.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("From an outside source")).toBeNull();

    fireEvent.click(title);
    expect(title.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Saved 3h ago · High confidence · #auth #backend")).toBeTruthy();
    expect(screen.getByText("From an outside source")).toBeTruthy();

    // The text is part of the row's click target.
    fireEvent.click(screen.getByText("Auth lives in src/auth.ts"));
    expect(title.getAttribute("aria-expanded")).toBe("false");
    // A memory Mokun was told carries no mark.
    fireEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(screen.queryByText("From an outside source")).toBeNull();
  });

  it("starts a narrowed list at its top", async () => {
    const memories = entries.map((entry) => ({ ...entry, category: "fact" }));
    const list = async () => ({ memories, total: memories.length });
    await settled(actions({ list }));
    const scroller = (): HTMLElement =>
      screen.getAllByRole("list")[0]!.closest("section")!.parentElement!;
    scroller().scrollTop = 120;
    fireEvent.click(screen.getAllByRole("radio")[0]!);
    expect(scroller().scrollTop).toBe(0);

    scroller().scrollTop = 120;
    fireEvent.change(screen.getByLabelText("Search memories"), { target: { value: "auth" } });
    await waitFor(() => expect(scroller().scrollTop).toBe(0));
  });

  describe("beyond the first page", () => {
    /** 450 invented memories, every third a decision; the store answers at most `limit` rows. */
    function bigStore() {
      const all = Array.from({ length: 450 }, (_, index) => ({
        id: `n${index}`,
        topic: `Note ${index}`,
        content: "Invented.",
        tags: [],
        category: index % 3 === 0 ? "decision" : "fact"
      }));
      const list = vi.fn(async (_search: string, limit = 200) => ({
        memories: all.slice(0, limit),
        total: all.length,
        byCategory: { decision: 150, fact: 300 }
      }));
      render(<MemoryView mode="light" actions={actions({ list })} />);
      return list;
    }

    it("adds a page per click and stops at the store's total", async () => {
      const list = bigStore();
      await screen.findByText("Note 199");
      expect(screen.queryByText("Note 200")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      await screen.findByText("Note 399");
      fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
      await screen.findByText("Note 449");
      expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
      expect(list.mock.calls.map(([, limit]) => limit)).toEqual([200, 400, 600]);
    });

    it("reads the rest when a category would be cut short, and clears on a second click", async () => {
      const list = bigStore();
      await screen.findByText("Note 199");
      fireEvent.click(screen.getByRole("radio", { name: "Decisions 150" }));
      await screen.findByText("Note 447");
      expect(screen.getAllByRole("listitem")).toHaveLength(150);
      expect(list).toHaveBeenLastCalledWith("", 450);

      fireEvent.click(screen.getByRole("radio", { name: "Decisions 150" }));
      expect(screen.getAllByRole("listitem")).toHaveLength(450);
    });
  });
});

describe("memory category chips (Swift categoryCounts)", () => {
  const entry = (id: string, category: string) => ({
    id,
    topic: "",
    content: "",
    tags: [],
    category
  });

  it("prefers the store counts over the loaded rows and skips empty categories", () => {
    expect(
      memoryCategoryCounts([entry("a", "fact")], { decision: 30, fact: 12, context: 0 })
    ).toEqual([
      ["fact", 12],
      ["decision", 30]
    ]);
  });

  it("keeps a fixed order whatever the counts, unknown categories last", () => {
    const rows = [
      entry("a", "style"),
      entry("b", "context"),
      entry("c", "context"),
      entry("d", "fact")
    ];
    expect(memoryCategoryCounts(rows).map(([key]) => key)).toEqual(["fact", "context", "style"]);
    expect(memoryCategoryColor("context")).toBe(projectColorHex("teal", "light"));
    expect(memoryCategoryColor("project-structure", "dark")).toBe(darkPalette.accent);
  });

  it("keeps the selected category at zero, so its chip can be undone", () => {
    expect(memoryCategoryCounts([], { fact: 1, decision: 0 }, "decision")).toEqual([
      ["fact", 1],
      ["decision", 0]
    ]);
  });
});

describe("what a row says about its memory", () => {
  const base = { id: "a", topic: "Frost dates", content: "Mid May", tags: [] as string[] };

  it("notes only what sets it apart", () => {
    expect(memoryRowNote({ ...base, confidence: 0.95 })).toBeNull();
    expect(memoryRowNote(base)).toBeNull();
    expect(memoryRowNote({ ...base, confidence: 0.7 })).toBeNull();
    expect(memoryRowNote({ ...base, confidence: 0.2 })).toBe("Low confidence");
    expect(memoryRowNote({ ...base, topic: "fact-summary", confidence: 0.2 })).toBe(
      "Automatic summary"
    );
    expect(memoryRowNote({ ...base, tags: ["compacted"] })).toBe("Automatic summary");
  });

  it("reads the outside mark only when the runtime sets it", () => {
    expect(readMemoryEntry({ ...base, fromOutsideContent: true })?.fromOutsideContent).toBe(true);
    expect(readMemoryEntry({ ...base, fromOutsideContent: "yes" })).not.toHaveProperty(
      "fromOutsideContent"
    );
  });

  it("calls a read complete unless it filled its limit below the store's total", () => {
    expect(memoryRowsLeftOut(200, 200, 201)).toBe(true);
    expect(memoryRowsLeftOut(200, 200, 200)).toBe(false);
    expect(memoryRowsLeftOut(3, 200, 900)).toBe(false);
  });
});
