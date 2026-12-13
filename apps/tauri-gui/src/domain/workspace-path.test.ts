import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  basename,
  extensionOf,
  isSameOrDescendant,
  isSamePath,
  joinPath,
  parentPath,
  relativeUnder,
  remapPath
} from "./workspace-path.js";

describe("workspace-path", () => {
  it("splits names and parents", () => {
    expect(basename("src/app/main.ts")).toBe("main.ts");
    expect(basename("README.md")).toBe("README.md");
    expect(parentPath("src/app/main.ts")).toBe("src/app");
    expect(parentPath("README.md")).toBe("");
    expect(joinPath("", "a.ts")).toBe("a.ts");
    expect(joinPath("src", "a.ts")).toBe("src/a.ts");
    expect(ancestorsOf("a/b/c.ts")).toEqual(["a", "a/b"]);
    expect(ancestorsOf("c.ts")).toEqual([]);
  });

  it("detects descendants without prefix false positives", () => {
    expect(isSameOrDescendant("src/a.ts", "src")).toBe(true);
    expect(isSameOrDescendant("src", "src")).toBe(true);
    expect(isSameOrDescendant("srcx/a.ts", "src")).toBe(false);
    expect(isSameOrDescendant("anything", "")).toBe(true);
  });

  it("remaps renamed paths and their descendants only", () => {
    expect(remapPath("src/a.ts", "src/a.ts", "lib/a.ts")).toBe("lib/a.ts");
    expect(remapPath("src/deep/x.ts", "src", "lib")).toBe("lib/deep/x.ts");
    expect(remapPath("srcx/x.ts", "src", "lib")).toBe("srcx/x.ts");
  });

  it("reads extensions case-insensitively, ignoring dotfiles", () => {
    expect(extensionOf("a/Image.PNG")).toBe("png");
    expect(extensionOf(".gitignore")).toBe("");
    expect(extensionOf("Makefile")).toBe("");
  });

  it("makes an absolute path folder-relative, or null outside the folder", () => {
    expect(relativeUnder("/Users/me/notes", "/Users/me/notes/a/b.md")).toBe("a/b.md");
    expect(relativeUnder("/Users/me/notes/", "/Users/me/notes/b.md")).toBe("b.md");
    expect(relativeUnder("C:\\Users\\me\\notes", "C:\\Users\\me\\notes\\a\\b.md")).toBe("a/b.md");
    expect(relativeUnder("/", "/etc/hosts")).toBe("etc/hosts");
    expect(relativeUnder("", "/etc/hosts")).toBeNull();
    expect(relativeUnder("/Users/me/notes", "/Users/me/notes")).toBeNull();
    expect(relativeUnder("/Users/me/notes", "/Users/me/notes2/a.md")).toBeNull();
    expect(relativeUnder("/Users/me/notes", "/Users/me/notes/../x.md")).toBeNull();
    expect(relativeUnder("/Users/me/notes", "/elsewhere/a.md")).toBeNull();
  });
});

describe("isSamePath", () => {
  it("ignores separators and trailing slashes, and case only on Windows paths", () => {
    expect(isSamePath("C:\\Work\\App", "c:/work/app/")).toBe(true);
    expect(isSamePath("\\\\Srv\\Share", "\\\\srv\\share")).toBe(true);
    expect(isSamePath("/work/App", "/work/app")).toBe(false);
    expect(isSamePath("/work/app/", "/work/app")).toBe(true);
    expect(isSamePath("/", "/")).toBe(true);
  });

  it("reads a Windows verbatim path as the same folder", () => {
    expect(isSamePath("\\\\?\\C:\\Users\\ada\\site", "C:\\Users\\Ada\\site")).toBe(true);
    expect(isSamePath("\\\\?\\UNC\\srv\\team", "\\\\srv\\team")).toBe(true);
    expect(isSamePath("\\\\?\\C:\\a", "D:\\a")).toBe(false);
  });
});
