import { describe, expect, it } from "vitest";
import {
  projectHomeTabLabel,
  sectionForPane,
  sectionOf,
  sectionSelected,
  sectionsOfTab,
  tabOfSection
} from "./project-home.js";

describe("project home sections", () => {
  it("lists the sections of the two tabs that have a section list", () => {
    expect(sectionsOfTab("knowledge")).toEqual(["instructions", "sources", "memories"]);
    expect(sectionsOfTab("settings")).toEqual([
      "general",
      "mcp",
      "skills",
      "memorySearch",
      "design",
      "storage",
      "danger"
    ]);
    // A code workspace has no project record: no design system, storage or danger zone, but a shell.
    expect(sectionsOfTab("settings", "code")).toEqual([
      "general",
      "mcp",
      "skills",
      "memorySearch",
      "subAgents",
      "shell",
      "docsync"
    ]);
    expect(sectionsOfTab("changes")).toEqual([]);
    expect(sectionsOfTab("chats")).toEqual([]);
    expect(sectionsOfTab("files")).toEqual([]);
    expect(tabOfSection("mcp")).toBe("settings");
    expect(tabOfSection("memories")).toBe("knowledge");
  });

  it("holds Knowledge to content: no switch lives in its sections", () => {
    const content = new Set(sectionsOfTab("knowledge"));
    for (const section of ["mcp", "skills", "memorySearch", "design"] as const) {
      expect(content.has(section)).toBe(false);
    }
  });

  it("remembers a section per project and tab", () => {
    let memory = {};
    memory = sectionSelected(memory, "a", "skills");
    memory = sectionSelected(memory, "a", "sources");
    memory = sectionSelected(memory, "b", "danger");
    expect(sectionOf(memory, "a", "settings")).toBe("skills");
    expect(sectionOf(memory, "a", "knowledge")).toBe("sources");
    expect(sectionOf(memory, "b", "settings")).toBe("danger");
    expect(sectionOf(memory, "b", "knowledge")).toBe("instructions");
    expect(sectionOf(memory, "a", "chats")).toBeUndefined();
    expect(sectionSelected(memory, "a", "skills")).toBe(memory);
  });

  it("lands a retired project pane on its section", () => {
    expect(sectionForPane(null)).toBe("general");
    expect(sectionForPane("mcp")).toBe("mcp");
    expect(sectionForPane("skills")).toBe("skills");
    expect(sectionForPane("memory")).toBe("memorySearch");
    expect(sectionForPane("index")).toBe("memorySearch");
  });

  it("counts chats and files on their tabs only", () => {
    const counts = { chats: 3, files: 1200 };
    const format = (n: number): string => n.toLocaleString("en-US");
    expect(projectHomeTabLabel("chats", "Chats", counts, format)).toBe("Chats 3");
    expect(projectHomeTabLabel("files", "Files", counts, format)).toBe("Files 1,200");
    expect(projectHomeTabLabel("knowledge", "Knowledge", counts, format)).toBe("Knowledge");
    expect(projectHomeTabLabel("settings", "Settings", counts, format)).toBe("Settings");
  });
});
