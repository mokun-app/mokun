import { describe, expect, it } from "vitest";
import { CHAT_PANES, customizePanes } from "../../application/shell-modal.js";
import { SETTINGS_NAV } from "./settings-categories.js";
import {
  SETTINGS_SEARCH_ROWS,
  settingsCategoriesMatching,
  settingsSearchHits
} from "./settings-search-index.js";
import { customizeSearchHits } from "./customize-search-index.js";

const codePanes = customizePanes("code").map((pane) => pane.id);
const chatPanes = customizePanes("design").map((pane) => pane.id);

describe("settings search index (Swift SettingsSearchIndexTests)", () => {
  it("finds project settings as Customize hits, not Settings rows", () => {
    expect(customizeSearchHits("reranker", chatPanes)[0]?.pane).toBe("index");
    expect(customizeSearchHits("remember", chatPanes)[0]?.pane).toBe("memory");
    expect(customizeSearchHits("general chats", chatPanes).map((hit) => hit.id)).toEqual([
      "customize.memory.chatSpace"
    ]);
    expect(settingsSearchHits("remember automatically")).toEqual([]);
  });

  // Search by meaning is a machine's RAM budget, set once for every project.
  it("keeps the on-device search models on Memory & search", () => {
    expect(settingsSearchHits("semantic").map((hit) => hit.id)).toEqual(["memory.onDevice"]);
    expect(SETTINGS_SEARCH_ROWS.find((row) => row.id === "memory.onDevice")?.category).toBe(
      "memory"
    );
    expect(customizeSearchHits("semantic", codePanes)).toEqual([]);
  });

  it("offers only the panes the surface has", () => {
    expect(customizeSearchHits("sandbox", codePanes)).not.toEqual([]);
    expect(customizeSearchHits("sandbox", chatPanes)).toEqual([]);
  });

  it("finds the shared-space page by the words of its subject, and no page for skills or connectors", () => {
    const ids = SETTINGS_NAV.map((entry) => entry.id as string);
    expect(ids).not.toContain("skills");
    expect(ids).not.toContain("connectors");
    for (const [query, id] of [
      ["documents", "memory"],
      ["remember", "memory"]
    ] as const) {
      expect(settingsCategoriesMatching(query, SETTINGS_NAV).map((entry) => entry.id)).toContain(
        id
      );
    }
  });

  it("finds memory, skills and MCP for the Chat tab, whose panes sit on the project home", () => {
    for (const [query, pane] of [
      ["memory", "memory"],
      ["skills", "skills"],
      ["mcp", "mcp"]
    ] as const) {
      expect(customizeSearchHits(query, CHAT_PANES).map((hit) => hit.pane)).toContain(pane);
      // The window offers no pane there: without the home's list there is nothing to land on.
      expect(customizeSearchHits(query, [])).toEqual([]);
    }
  });

  it("points cost, price and usage at the task budget in Advanced", () => {
    for (const query of ["cost", "price", "usage"]) {
      const hits = settingsSearchHits(query);
      expect(hits.map((hit) => hit.id)).toContain("adv.budget");
      expect(hits.find((hit) => hit.id === "adv.budget")?.category).toBe("advanced");
    }
  });

  it("keeps every moved row on the page that now holds its control", () => {
    const category = (id: string): string | undefined =>
      SETTINGS_SEARCH_ROWS.find((row) => row.id === id)?.category;
    for (const id of [
      "general.language",
      "general.notifications",
      "general.loginItem",
      "general.welcome"
    ]) {
      expect(category(id)).toBe("general");
    }
    for (const id of ["web.maps", "web.bundledBrowser"]) expect(category(id)).toBe("webSearch");
    expect(category("personalization.terse")).toBe("personalization");
    expect(category("backup.settingsExport")).toBe("backup");
    expect(category("adv.rebuildIndex")).toBe("advanced");
    expect(category("context.tokens")).toBe("advanced");
    expect(settingsSearchHits("chrome playwright").map((hit) => hit.id)).toContain(
      "web.bundledBrowser"
    );
  });

  it("has no row of the dissolved Privacy pane", () => {
    expect(SETTINGS_SEARCH_ROWS.some((row) => row.id.startsWith("privacy."))).toBe(false);
  });

  it("lands provider and backup searches on their panes", () => {
    expect(settingsCategoriesMatching("api key", SETTINGS_NAV)[0]?.id).toBe("providers");
    expect(settingsSearchHits("zip backup").map((hit) => hit.id)).toContain("backup.export");
    expect(settingsCategoriesMatching("restore", SETTINGS_NAV)[0]?.id).toBe("backup");
    expect(settingsSearchHits("onboarding").map((hit) => hit.id)).toContain("general.welcome");
  });

  it("drops categories the build cannot serve", () => {
    const withoutVoice = SETTINGS_NAV.filter((entry) => entry.id !== "voice");
    expect(settingsCategoriesMatching("dictation", withoutVoice)).toEqual([]);
    expect(settingsSearchHits("dictation", ["advanced"])).toEqual([]);
  });

  it("maps every row to a registered category", () => {
    const ids = new Set(SETTINGS_NAV.map((entry) => entry.id));
    for (const row of SETTINGS_SEARCH_ROWS) expect(ids.has(row.category)).toBe(true);
  });

  it("finds the rows Mac search finds, with Windows-neutral wording", () => {
    const ids = (query: string): string[] => settingsSearchHits(query).map((hit) => hit.id);
    expect(ids("call you")).toContain("personalization.name");
    expect(ids("login")).toContain("general.loginItem");
    expect(ids("developer mode")).toContain("web.developerMode");
    expect(ids("rebuild index")).toContain("adv.rebuildIndex");
  });

  it("lists one keyboard row per shortcut of the Keyboard pane", () => {
    const keyboard = SETTINGS_SEARCH_ROWS.filter((row) => row.category === "keyboard");
    expect(keyboard.map((row) => row.id)).toEqual(
      expect.arrayContaining(["keyboard.newChat", "keyboard.focusComposer", "keyboard.settings"])
    );
    expect(keyboard.length).toBeGreaterThan(10);
  });
});
