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
    fireEvent.click(screen.getByRole("button", { name: "Export memories as Markdown" }));
    await waitFor(() => expect(api.calls).toContain("export"));
    expect(screen.queryByText("Could not export memories")).toBeNull();
  });

  it("reports a failed export", async () => {
    await settled(actions({ exportMarkdown: async () => false }));
    fireEvent.click(screen.getByRole("button", { name: "Export memories as Markdown" }));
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
    const chips = screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent);
    expect(chips.some((text) => text?.includes("300"))).toBe(true);
    expect(chips.some((text) => text?.includes("40"))).toBe(true);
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
    fireEvent.click(screen.getByRole("button", { name: "How memory works" }));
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
      expect(screen.getByText("#auth")).toBeDefined();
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
    fireEvent.click(screen.getByLabelText("Clear all memories"));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear all" })
    );
    await waitFor(() => expect(api.calls).toContain("clear"));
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
    expect(screen.getByText("Off in general chats")).toBeDefined();
    expect(screen.getByText("Memory is off in general chats")).toBeDefined();
    expect(screen.getByText(/Turn on Use memory in general chats above/)).toBeDefined();
    expect(screen.queryByLabelText("Refresh memories")).toBeNull();
    expect(api.calls).toEqual([]);

    rerender(<MemoryView mode="light" actions={api} memoryEnabled />);
    expect(await screen.findByText("Auth")).toBeDefined();
    expect(api.calls).toContain("list:");
    expect(screen.queryByText("Memory is off in general chats")).toBeNull();
  });

  it("opens the How memory works info popover", async () => {
    const api = actions();
    await settled(api);
    fireEvent.click(screen.getByLabelText("How memory works"));
    expect(screen.getByRole("dialog", { name: "How memory works" })).toBeDefined();
  });
});

describe("memory category strip (Swift categoryCounts)", () => {
  it("prefers the store counts over the loaded rows", () => {
    const counts = memoryCategoryCounts(
      [{ id: "a", topic: "", content: "", tags: [], category: "fact" }],
      { fact: 12, decision: 30 }
    );
    expect(counts[0]).toEqual(["decision", 30]);
    expect(counts[1]).toEqual(["fact", 12]);
  });

  it("lists the runtime stats set, count desc then key, with system colors", () => {
    const counts = memoryCategoryCounts([
      { id: "a", topic: "", content: "", tags: [], category: "context" },
      { id: "b", topic: "", content: "", tags: [], category: "context" },
      { id: "c", topic: "", content: "", tags: [], category: "fact" },
      { id: "d", topic: "", content: "", tags: [], category: "decision" }
    ]);
    expect(counts.map(([key]) => key)).toEqual([
      "context",
      "decision",
      "fact",
      "convention",
      "preference",
      "project-structure"
    ]);
    expect(memoryCategoryColor("context")).toBe(projectColorHex("teal", "light"));
    expect(memoryCategoryColor("project-structure", "dark")).toBe(darkPalette.accent);
  });
});
