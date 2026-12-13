import { describe, expect, it } from "vitest";
import { directChildren, explorerFileGlyph, folderMarkBadge, gitBadge } from "./explorer-model.js";

describe("explorer-model", () => {
  it("maps git porcelain codes to Swift GitPathStatus badges", () => {
    expect(gitBadge(" M")).toEqual({ badge: "M", tone: "accent" });
    expect(gitBadge("??")).toEqual({ badge: "U", tone: "success" });
    expect(gitBadge("D ")).toEqual({ badge: "D", tone: "danger" });
    expect(gitBadge("R ")).toEqual({ badge: "R", tone: "rename" });
    expect(gitBadge("UU")).toEqual({ badge: "!", tone: "danger" });
  });

  it("shows working-folder marks as new (success) and changed (warning), not as git letters", () => {
    expect(folderMarkBadge("new")).toEqual({
      badge: "new",
      tone: "success",
      title: "Created in this chat"
    });
    expect(folderMarkBadge("changed")).toEqual({
      badge: "changed",
      tone: "warning",
      title: "Changed in this chat"
    });
  });

  it("shows untracked status as the U capsule, never raw ??", () => {
    expect(gitBadge("??")).toEqual({ badge: "U", tone: "success" });
    expect(gitBadge(" M").badge).toBe("M");
    expect(gitBadge("").badge).toBe("?");
  });

  it("picks file glyphs and direct children", () => {
    expect(explorerFileGlyph("Plan.MD")).toBe("file-text");
    expect(explorerFileGlyph("app.tsx")).toBe("brackets-curly");
    expect(explorerFileGlyph("Makefile")).toBe("wrench");
    expect(explorerFileGlyph("notes.zzz")).toBe("file");
    expect(explorerFileGlyph("CODEOWNERS")).toBe("file");
    expect(explorerFileGlyph(".prettierrc")).toBe("file");
    expect(explorerFileGlyph(".gitignore")).toBe("git-branch");
    expect(explorerFileGlyph(".env.local")).toBe("key");
    expect(explorerFileGlyph("Dockerfile")).toBe("package");
    expect(explorerFileGlyph("Podfile.lock")).toBe("lock");
    expect(explorerFileGlyph("Localizable.xcstrings")).toBe("file-text");
    expect(explorerFileGlyph("main.go")).toBe("file-code");
    expect(explorerFileGlyph("deploy.SH")).toBe("terminal");
    const entries = [{ path: "a" }, { path: "a/b" }, { path: "a/b/c" }, { path: "d" }];
    expect(directChildren(entries, "").map((e) => e.path)).toEqual(["a", "d"]);
    expect(directChildren(entries, "a").map((e) => e.path)).toEqual(["a/b"]);
  });
});
