import { describe, expect, it } from "vitest";
import type { SearchHit } from "../search/search-palette-model.js";
import {
  ARCHIVE_QUERY,
  activeProjectFilter,
  archivedDateLabel,
  filterByProject,
  projectChips,
  pruneSelection,
  readArchivedChats,
  selectedChats,
  toggleSelected
} from "./archive-page-model.js";

const chat = (id: string, projectId: string | undefined, name?: string): SearchHit => ({
  kind: "chat",
  id,
  sessionId: id,
  title: `Chat ${id}`,
  subtitle: "",
  modifiedAt: new Date(2026, 9, 1).getTime(),
  archived: true,
  archivedAt: new Date(2026, 9, 10, 8).getTime(),
  ...(projectId ? { projectId } : {}),
  ...(name ? { projectName: name } : {})
});

const listing = [
  chat("a", "garden", "Garden"),
  chat("b", "taxes", "Taxes"),
  chat("c", "garden", "Garden"),
  chat("d", undefined)
];

describe("archive page model", () => {
  it("asks the runtime for the archive, chats only, newest first up to the cap", () => {
    expect(ARCHIVE_QUERY).toEqual({
      query: "",
      scope: "archived",
      kinds: ["chat"],
      limit: 50,
      fresh: true
    });
  });

  it("reads archived chats out of the answer and rejects anything else", () => {
    const answer = {
      query: "",
      chats: [chat("a", "garden", "Garden"), { ...chat("x", "p"), archived: undefined }],
      projects: [],
      artifacts: []
    };
    expect(readArchivedChats(answer)?.map((hit) => hit.id)).toEqual(["a"]);
    expect(readArchivedChats("nope")).toBeNull();
  });

  it("makes one chip per project in order of first appearance, none for a chat without one", () => {
    expect(projectChips(listing)).toEqual([
      { id: "garden", name: "Garden" },
      { id: "taxes", name: "Taxes" }
    ]);
    expect(projectChips([])).toEqual([]);
  });

  it("filters by project and falls back to all when the project has no chat left", () => {
    expect(filterByProject(listing, "garden").map((hit) => hit.id)).toEqual(["a", "c"]);
    expect(filterByProject(listing, null)).toHaveLength(4);
    expect(filterByProject(listing, "gone")).toHaveLength(4);
    expect(activeProjectFilter(listing, "garden")).toBe("garden");
    expect(activeProjectFilter(listing, "gone")).toBeNull();
    expect(activeProjectFilter(listing, null)).toBeNull();
  });

  it("toggles selection without mutating the old set", () => {
    const none = new Set<string>();
    const one = toggleSelected(none, "a");
    expect([...one]).toEqual(["a"]);
    expect(none.size).toBe(0);
    expect([...toggleSelected(one, "a")]).toEqual([]);
  });

  it("prunes selected ids that left the listing and keeps the set when nothing changed", () => {
    const selection = new Set(["a", "z"]);
    expect([...pruneSelection(selection, listing)]).toEqual(["a"]);
    const same = new Set(["a", "b"]);
    expect(pruneSelection(same, listing)).toBe(same);
  });

  it("returns the selected chats in listing order", () => {
    expect(selectedChats(listing, new Set(["c", "a"])).map((hit) => hit.id)).toEqual(["a", "c"]);
  });

  it("labels the archive day, falling back to the last change", () => {
    const now = new Date(2026, 9, 10, 20);
    expect(archivedDateLabel(chat("a", "garden"), now)).toBe("Today");
    const { archivedAt: _at, ...undated } = chat("a", "garden");
    expect(archivedDateLabel(undated, new Date(2026, 9, 2, 9))).toBe("Yesterday");
  });
});
