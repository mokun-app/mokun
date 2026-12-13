import { describe, expect, it } from "vitest";
import {
  citationOpenTarget,
  fileLineAnchor,
  fileLinkTarget,
  isSafeExternalUrl,
  managedPathFromFileUrl,
  safeExternalHref
} from "./safe-link-policy.js";

describe("safe-link-policy", () => {
  it("allows http and https origins", () => {
    expect(isSafeExternalUrl("https://example.com/a?b=c")).toBe(true);
    expect(isSafeExternalUrl("http://localhost:3000/")).toBe(true);
    expect(safeExternalHref("  https://example.com  ")).toBe("https://example.com");
  });

  it("rejects active, local-file, and non-URL content", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<h1>x</h1>",
      "file:///etc/passwd",
      "ftp://example.com/f",
      "/relative/path",
      "",
      "   ",
      null,
      undefined,
      42
    ]) {
      expect(isSafeExternalUrl(bad)).toBe(false);
      expect(safeExternalHref(bad)).toBeNull();
    }
  });
});

describe("citationOpenTarget (citation URL routing)", () => {
  it("routes http(s) sources to the external opener unchanged", () => {
    expect(citationOpenTarget("https://example.com/a#b")).toEqual({
      kind: "external",
      href: "https://example.com/a#b"
    });
    expect(citationOpenTarget(" http://localhost:3000/ ")).toEqual({
      kind: "external",
      href: "http://localhost:3000/"
    });
  });

  it("routes attachment file URLs to the managed-path opener with a decoded path", () => {
    const href = "file:///ws/uploads/q3-chat/Q3%20Report.pdf#page=3";
    expect(citationOpenTarget(href)).toEqual({
      kind: "managedPath",
      href,
      path: "/ws/uploads/q3-chat/Q3 Report.pdf"
    });
    expect(managedPathFromFileUrl("file://localhost/ws/uploads/a.png")).toBe("/ws/uploads/a.png");
    expect(managedPathFromFileUrl("FILE:///ws/uploads/a.png?x=1")).toBe("/ws/uploads/a.png");
    expect(managedPathFromFileUrl("file:///C:/Users/me/uploads/a%20b.pdf#page=2")).toBe(
      "C:/Users/me/uploads/a b.pdf"
    );
  });

  it("routes working-folder citations (#ref= anchors) to the managed-path opener", () => {
    const href = "file:///Users/me/Projekt/Lizenzen.xlsx#ref=Kosten%21C5";
    expect(citationOpenTarget(href)).toEqual({
      kind: "managedPath",
      href,
      path: "/Users/me/Projekt/Lizenzen.xlsx"
    });
  });

  it("refuses remote file hosts, malformed paths and every other scheme", () => {
    for (const bad of [
      "file://evil.example/share/a.pdf",
      "file:///ws/uploads/%E0%A4%A.pdf",
      "file:///ws/uploads/a%00b.pdf",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "mailto:a@b.c",
      "tauri://localhost/",
      "ipc://localhost/",
      "ftp://example.com/f",
      "/ws/uploads/a.pdf",
      "",
      null,
      42
    ]) {
      expect(citationOpenTarget(bad), String(bad)).toBeNull();
    }
  });
});

describe("fileLinkTarget (answer file links)", () => {
  it("parses the decoded path and the #L line anchor", () => {
    expect(fileLinkTarget("file:///Users/me/proj/src/app.ts#L42")).toEqual({
      href: "file:///Users/me/proj/src/app.ts#L42",
      path: "/Users/me/proj/src/app.ts",
      line: 42
    });
    expect(fileLinkTarget("file:///Users/me/proj/My%20Notes.md")).toEqual({
      href: "file:///Users/me/proj/My%20Notes.md",
      path: "/Users/me/proj/My Notes.md"
    });
    expect(fileLinkTarget("https://example.com/a.ts#L1")).toBeNull();
  });

  it("reads single lines and ranges, and drops everything else", () => {
    expect(fileLineAnchor("file:///a.ts#L12-L20")).toEqual({ line: 12, endLine: 20 });
    expect(fileLineAnchor("file:///a.ts#L12-20")).toEqual({ line: 12, endLine: 20 });
    expect(fileLineAnchor("file:///a.ts#L7-L7")).toEqual({ line: 7 });
    for (const other of [
      "file:///a.ts",
      "file:///a.pdf#page=3",
      "file:///a.ts#L0",
      "file:///a.ts#Lx"
    ]) {
      expect(fileLineAnchor(other), other).toEqual({});
    }
  });
});
