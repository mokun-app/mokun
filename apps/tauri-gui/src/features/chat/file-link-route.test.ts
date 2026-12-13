import { describe, expect, it } from "vitest";
import { routeFileLink, type FileLinkRouteContext } from "./file-link-route.js";

const code: FileLinkRouteContext = {
  surface: "code",
  workspaceRoot: "/Users/me/proj",
  chatFileRoots: null
};
const chat: FileLinkRouteContext = {
  surface: "chat",
  workspaceRoot: "/Users/me/Chat Projects/p/chats/s1",
  chatFileRoots: {
    sessionRoot: "/Users/me/Chat Projects/p/chats/s1",
    libraryRoot: "/Users/me/Chat Projects/p/library"
  }
};

describe("routeFileLink", () => {
  it("opens workspace files in the editor, revealing a line or range", () => {
    expect(routeFileLink("file:///Users/me/proj/src/app.ts#L42", code)).toEqual({
      kind: "editor",
      relativePath: "src/app.ts",
      reveal: { line: 42 }
    });
    expect(routeFileLink("file:///Users/me/proj/src/app.ts#L12-L20", code)).toEqual({
      kind: "editor",
      relativePath: "src/app.ts",
      reveal: { line: 12, endLine: 20 }
    });
    expect(routeFileLink("file:///Users/me/proj/My%20Notes.md", code)).toEqual({
      kind: "editor",
      relativePath: "My Notes.md"
    });
  });

  it("opens a design mockup of the code workspace in the Canvas, any other page in the editor", () => {
    expect(routeFileLink("file:///Users/me/proj/.mokun/mockups/home/index.html#L3", code)).toEqual({
      kind: "canvas",
      ref: "/Users/me/proj/.mokun/mockups/home/index.html"
    });
    for (const path of [
      "public/index.html",
      ".mokun/mockups/home/notes.md",
      ".mokun/mockups/.draft/index.html",
      ".mokun/specs/index.html",
      "docs/.mokun/mockups/home/index.html",
      ".Mokun/mockups/home/index.html"
    ]) {
      expect(routeFileLink(`file:///Users/me/proj/${path}`, code)?.kind, path).toBe("editor");
    }
    // Outside the workspace it is no mockup of this one.
    expect(routeFileLink("file:///Users/me/other/.mokun/mockups/a/index.html", code)?.kind).toBe(
      "managedPath"
    );
  });

  it("ignores malformed or empty line anchors", () => {
    for (const anchor of ["#L0", "#Lx", "#page=3", "#L5-L2"]) {
      const route = routeFileLink(`file:///Users/me/proj/a.ts${anchor}`, code);
      expect(route, anchor).toEqual(
        anchor === "#L5-L2"
          ? { kind: "editor", relativePath: "a.ts", reveal: { line: 5 } }
          : { kind: "editor", relativePath: "a.ts" }
      );
    }
  });

  it("compares POSIX roots case-sensitively and never opens an escaping path in the editor", () => {
    expect(routeFileLink("file:///Users/me/PROJ/a.ts", code)).toEqual({
      kind: "managedPath",
      path: "/Users/me/PROJ/a.ts"
    });
    expect(routeFileLink("file:///Users/me/proj-other/a.ts", code)).toEqual({
      kind: "managedPath",
      path: "/Users/me/proj-other/a.ts"
    });
    // `%2F..` survives URL normalisation and decodes to a climbing segment.
    expect(routeFileLink("file:///Users/me/proj/x%2F..%2F..%2Fsecret.txt", code)).toEqual({
      kind: "managedPath",
      path: "/Users/me/proj/x/../../secret.txt"
    });
    // The root itself is not a file.
    expect(routeFileLink("file:///Users/me/proj", code)?.kind).toBe("managedPath");
  });

  it("handles Windows drive paths case-insensitively", () => {
    const win: FileLinkRouteContext = { ...code, workspaceRoot: "C:\\Users\\me\\proj" };
    expect(routeFileLink("file:///c:/Users/me/proj/src/main.rs#L3", win)).toEqual({
      kind: "editor",
      relativePath: "src/main.rs",
      reveal: { line: 3 }
    });
    expect(routeFileLink("file:///D:/other/a.rs", win)).toEqual({
      kind: "managedPath",
      path: "D:/other/a.rs"
    });
  });

  it("opens chat files the Canvas renders there and everything else natively", () => {
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/artifacts/report.html", chat)
    ).toEqual({ kind: "canvas", ref: "artifacts/report.html" });
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/library/deck/index.HTM", chat)
    ).toEqual({ kind: "canvas", ref: "library/deck/index.HTM" });
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/artifacts/data.csv", chat)
    ).toEqual({ kind: "canvas", ref: "artifacts/data.csv" });
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/uploads/brief.pdf", chat)
    ).toEqual({ kind: "canvas", ref: "uploads/brief.pdf" });
    // No Canvas renderer → native opener.
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/artifacts/bundle.zip", chat)
    ).toEqual({
      kind: "managedPath",
      path: "/Users/me/Chat Projects/p/chats/s1/artifacts/bundle.zip"
    });
    // A working-folder HTML file is not a chat file → native opener.
    expect(routeFileLink("file:///Users/me/Work/page.html", chat)).toEqual({
      kind: "managedPath",
      path: "/Users/me/Work/page.html"
    });
    // Chat surface never opens the editor, even under the session root — code reads in the Canvas.
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/artifacts/a.ts#L2", chat)?.kind
    ).toBe("canvas");
    // Roots not listed yet → native opener.
    expect(
      routeFileLink("file:///Users/me/Chat%20Projects/p/chats/s1/artifacts/report.html", {
        ...chat,
        chatFileRoots: null
      })?.kind
    ).toBe("managedPath");
  });

  it("refuses non-file and remote-host URLs", () => {
    for (const bad of ["https://example.com/a.ts", "file://evil/share/a.ts", "src/a.ts", null]) {
      expect(routeFileLink(bad, code), String(bad)).toBeNull();
    }
  });
});
