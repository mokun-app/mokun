import { describe, expect, it } from "vitest";
import type { WelcomeRecentSpace } from "./WelcomeRecentSpaceRow.js";
import { mergeWelcomeRecents, recentKindPresentation, welcomeLaunchOf } from "./welcome-recents.js";

const folder = (id: string, path: string, lastOpened: number): WelcomeRecentSpace => ({
  id,
  name: id,
  path,
  lastOpened
});

describe("mergeWelcomeRecents (Swift WelcomeRecentEntry.merged)", () => {
  it("merges folders and projects newest first; a project dates by last view, else last edit", () => {
    const rows = mergeWelcomeRecents(
      [folder("raytracer", "/work/raytracer", 500), folder("notes", "/work/notes", 100)],
      [
        {
          id: "trip",
          name: "Trip",
          rootPath: "/p/trip",
          updatedAt: 50,
          lastViewedAt: 900,
          isDesign: false
        },
        { id: "site", name: "Site", rootPath: "/p/site", updatedAt: 300, isDesign: true },
        { id: "viewed-null", name: "Old", updatedAt: 200, lastViewedAt: null, isDesign: false }
      ]
    );
    expect(rows.map((row) => [row.id, row.kind, row.lastOpened])).toEqual([
      ["project:trip", "chat", 900],
      ["raytracer", "folder", 500],
      ["project:site", "design", 300],
      ["project:viewed-null", "chat", 200],
      ["notes", "folder", 100]
    ]);
    expect(rows[0]).toMatchObject({ projectId: "trip", projectRoot: "/p/trip", name: "Trip" });
    expect(rows[3]).not.toHaveProperty("projectRoot");
  });

  it("leaves out projects never opened or edited, and caps the list at six", () => {
    const folders = Array.from({ length: 8 }, (_, index) =>
      folder(`f${index}`, `/work/f${index}`, 1_000 - index)
    );
    const rows = mergeWelcomeRecents(folders, [
      { id: "never", name: "Never", updatedAt: 0, isDesign: false },
      { id: "fresh", name: "Fresh", updatedAt: 2_000, isDesign: true }
    ]);
    expect(rows).toHaveLength(6);
    expect(rows[0]?.id).toBe("project:fresh");
    expect(rows.some((row) => row.id === "project:never")).toBe(false);
    expect(mergeWelcomeRecents(folders, [], 2).map((row) => row.id)).toEqual(["f0", "f1"]);
  });

  it("lists a project's own folder as the project, not as a code folder", () => {
    const rows = mergeWelcomeRecents(
      [folder("lease", "/mokun/Chat Workspace/", 800), folder("code", "/work/code", 700)],
      [
        {
          id: "default-chat",
          name: "Mokun Chat",
          rootPath: "/mokun/Chat Workspace",
          updatedAt: 600,
          isDesign: false
        }
      ]
    );
    expect(rows.map((row) => row.id)).toEqual(["code", "project:default-chat"]);
  });
});

describe("recent row kinds", () => {
  it("uses the surface switcher's glyphs and names the project's tab", () => {
    expect(recentKindPresentation("folder")).toEqual({ glyph: "folder" });
    expect(recentKindPresentation("chat")).toEqual({ glyph: "chats", label: "Chat" });
    expect(recentKindPresentation("design")).toEqual({ glyph: "palette", label: "Design" });
  });

  it("maps a project row to its launch; folders open through their lease", () => {
    const [chat, design] = mergeWelcomeRecents(
      [],
      [
        { id: "c1", name: "C", rootPath: "/p/c1", updatedAt: 2, isDesign: false },
        { id: "d1", name: "D", rootPath: "/p/d1", updatedAt: 1, isDesign: true }
      ]
    );
    if (!chat || !design) throw new Error("project rows missing");
    expect(welcomeLaunchOf(chat)).toEqual({ surface: "chat", chatProjectRoot: "/p/c1" });
    expect(welcomeLaunchOf(design)).toEqual({ surface: "design", designProjectId: "d1" });
    expect(welcomeLaunchOf(folder("f", "/work/f", 1))).toBeNull();
  });
});
