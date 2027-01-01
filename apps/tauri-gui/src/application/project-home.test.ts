import { describe, expect, it } from "vitest";
import {
  ownSections,
  projectHomeTabLabel,
  sectionForPane,
  sectionOf,
  sectionSelected,
  sectionsOfTab,
  tabOfSection
} from "./project-home.js";

describe("project home sections", () => {
  it("lists the sections of the two tabs that have a section list", () => {
    expect(sectionsOfTab("knowledge", "code")).toEqual(["instructions", "sources", "memories"]);
    expect(sectionsOfTab("settings", "code")).toEqual([
      "general",
      "mcp",
      "skills",
      "hooks",
      "memorySearch",
      "shell"
    ]);
    expect(sectionsOfTab("settings", "chat")).not.toContain("hooks");
    expect(sectionsOfTab("changes", "code")).toEqual([]);
    expect(sectionsOfTab("chats", "code")).toEqual([]);
    expect(sectionsOfTab("files", "code")).toEqual([]);
    expect(tabOfSection("mcp")).toBe("settings");
    expect(tabOfSection("memories")).toBe("knowledge");
  });

  it("holds Knowledge to content: no switch lives in its sections", () => {
    const content = new Set(sectionsOfTab("knowledge", "code"));
    for (const section of ["mcp", "skills", "memorySearch", "shell"] as const) {
      expect(content.has(section)).toBe(false);
    }
  });

  it("remembers a section per project and tab", () => {
    let memory = {};
    memory = sectionSelected(memory, "a", "skills");
    memory = sectionSelected(memory, "a", "sources");
    memory = sectionSelected(memory, "b", "shell");
    expect(sectionOf(memory, "a", "settings")).toBe("skills");
    expect(sectionOf(memory, "a", "knowledge")).toBe("sources");
    expect(sectionOf(memory, "b", "settings")).toBe("shell");
    expect(sectionOf(memory, "b", "knowledge")).toBe("instructions");
    expect(sectionOf(memory, "a", "chats")).toBeUndefined();
    expect(sectionSelected(memory, "a", "skills")).toBe(memory);
  });

  it("lands a project pane on the section that holds it", () => {
    expect(sectionForPane(null)).toBe("general");
    expect(sectionForPane("mcp")).toBe("mcp");
    expect(sectionForPane("skills")).toBe("skills");
    expect(sectionForPane("memory")).toBe("memorySearch");
    expect(sectionForPane("index")).toBe("memorySearch");
    expect(sectionForPane("docsync")).toBe("memorySearch");
    expect(sectionForPane("security")).toBe("shell");
  });

  it("marks the sections in which the project decides something itself", () => {
    const none = { skills: false, mcp: false };
    expect([...ownSections(undefined, none)]).toEqual([]);
    expect([...ownSections(new Set(["shellSandboxFullNetwork"]), none)]).toEqual(["shell"]);
    expect([...ownSections(new Set(["autoMemoryEnabled"]), { skills: true, mcp: false })]).toEqual([
      "memorySearch",
      "skills"
    ]);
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
