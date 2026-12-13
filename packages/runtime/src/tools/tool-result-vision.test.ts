import { describe, expect, it } from "vitest";

import {
  appendToolVisionMarker,
  isWorkspaceVisionImagePath,
  parseToolVisionMarker,
  stripToolVisionMarker,
  toolImageDeps
} from "./tool-result-vision.js";

describe("tool-result-vision", () => {
  it("detects vision image paths", () => {
    expect(isWorkspaceVisionImagePath("skill_output/deck.qa-contact-light.png")).toBe(true);
    expect(isWorkspaceVisionImagePath("photos/IMG_1234.HEIC")).toBe(true);
    expect(isWorkspaceVisionImagePath("legacy.bmp")).toBe(true);
    expect(isWorkspaceVisionImagePath("notes.md")).toBe(false);
  });

  it("round-trips vision markers", () => {
    const base = "[Image attached for vision: qa.png]";
    const marked = appendToolVisionMarker(base, [
      {
        id: "img-1",
        sessionId: "sess-1",
        originalPath: "/tmp/qa.png",
        tempPath: "/tmp/store/img-1.png",
        mimeType: "image/png",
        extension: ".png",
        sizeBytes: 1024,
        width: 1920,
        height: 1080,
        createdAt: Date.now()
      }
    ]);
    const parsed = parseToolVisionMarker(marked);
    expect(parsed.text).toBe(base);
    expect(parsed.refs).toEqual([{ id: "img-1", path: "/tmp/qa.png", width: 1920, height: 1080 }]);
    expect(stripToolVisionMarker(marked)).toBe(base);
  });

  it("parses and strips every marker of a multi-section result in order", () => {
    const row = (id: string, p: string) => ({ id, path: p, width: 4, height: 3 });
    const section = (name: string, id: string) =>
      `=== ${name} ===\n[Image attached for vision: ${name}]\n\n[MOKUN_TOOL_VISION:${JSON.stringify([row(id, `/w/${name}`)])}]`;
    const content = [
      section("one.png", "i1"),
      "=== notes.md ===\nplain text",
      section("two.png", "i2"),
      section("three.png", "i3")
    ].join("\n\n");
    const parsed = parseToolVisionMarker(content);
    expect(parsed.refs.map((r) => r.id)).toEqual(["i1", "i2", "i3"]);
    expect(parsed.text).not.toContain("MOKUN_TOOL_VISION");
    expect(parsed.text).toContain("plain text");
    expect(parsed.text.indexOf("one.png")).toBeLessThan(parsed.text.indexOf("notes.md"));
    expect(parsed.text.indexOf("notes.md")).toBeLessThan(parsed.text.indexOf("three.png"));
    expect(stripToolVisionMarker(content)).toBe(parsed.text);
  });

  it("keeps brackets and quotes inside a path from ending the marker early", () => {
    const content = `ok\n\n[MOKUN_TOOL_VISION:${JSON.stringify([{ id: "x", path: '/w/a]"b[.png', width: 1, height: 1 }])}]`;
    const parsed = parseToolVisionMarker(content);
    expect(parsed.text).toBe("ok");
    expect(parsed.refs.map((r) => r.path)).toEqual(['/w/a]"b[.png']);
  });

  it("leaves a malformed marker in the text and still reads the good one", () => {
    const good = `\n\n[MOKUN_TOOL_VISION:[{"id":"g","path":"/w/g.png","width":1,"height":1}]]`;
    const content = `first\n\n[MOKUN_TOOL_VISION:[{"id":broken]]\nsecond${good}`;
    const parsed = parseToolVisionMarker(content);
    expect(parsed.refs.map((r) => r.id)).toEqual(["g"]);
    expect(parsed.text).toContain('[MOKUN_TOOL_VISION:[{"id":broken]]');
    expect(parsed.text.endsWith("second")).toBe(true);
  });

  it("returns content without a marker unchanged", () => {
    expect(parseToolVisionMarker("plain  ")).toEqual({ text: "plain  ", refs: [] });
  });

  it("takes the live turn's image answer, and attaches when no turn has given one", () => {
    const attach = async () => {
      throw new Error("unused");
    };
    expect(
      toolImageDeps(
        { attachImageFromPath: attach, getWarmTurnSurface: () => ({ imagesAccepted: false }) },
        "s1"
      )
    ).toEqual({ sessionId: "s1", attachImageFromPath: attach, visionAvailable: false });
    for (const surface of [{ imagesAccepted: true }, {}, undefined]) {
      expect(
        toolImageDeps({ attachImageFromPath: attach, getWarmTurnSurface: () => surface }, "s1")
      ).toEqual({ sessionId: "s1", attachImageFromPath: attach });
    }
    expect(toolImageDeps({}, undefined)).toEqual({});
  });
});
