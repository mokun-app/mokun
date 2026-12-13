import { describe, expect, it } from "vitest";
import { answerImageRef, stepImageName, stepImageRef } from "./step-image-host.js";

describe("stepImageRef", () => {
  it("passes absolute paths and chat refs through", () => {
    expect(stepImageRef("/work/demo/layouts/hero.png", null)).toBe("/work/demo/layouts/hero.png");
    expect(stepImageRef("C:\\work\\demo\\hero.JPG", null)).toBe("C:\\work\\demo\\hero.JPG");
    expect(stepImageRef("artifacts/mock/shot.webp", "/work/demo")).toBe("artifacts/mock/shot.webp");
  });

  it("resolves a relative path against the working folder", () => {
    expect(stepImageRef("layouts/hero.png", "/work/demo/")).toBe("/work/demo/layouts/hero.png");
    expect(stepImageRef("./hero.png", "/work/demo")).toBe("/work/demo/hero.png");
    expect(stepImageRef("layouts/hero.png", null)).toBeNull();
  });

  it("refuses non-images, traversal and empty paths", () => {
    expect(stepImageRef("notes/readme.md", "/work/demo")).toBeNull();
    expect(stepImageRef("../secret.png", "/work/demo")).toBeNull();
    expect(stepImageRef("layouts/../../secret.png", "/work/demo")).toBeNull();
    expect(stepImageRef("  ", "/work/demo")).toBeNull();
    expect(stepImageRef(undefined, "/work/demo")).toBeNull();
    // TIFF does not render in the webview's <img>.
    expect(stepImageRef("scan.tiff", "/work/demo")).toBeNull();
  });

  it("names the file for labels", () => {
    expect(stepImageName("/work/demo/layouts/hero.png")).toBe("hero.png");
    expect(stepImageName("C:\\work\\hero.png")).toBe("hero.png");
  });
});

describe("answerImageRef", () => {
  it("takes file URLs and absolute paths to images", () => {
    expect(answerImageRef("file:///work/demo/shot%20one.png")).toBe("/work/demo/shot one.png");
    expect(answerImageRef("file:///C:/work/shot.png")).toBe("C:/work/shot.png");
    expect(answerImageRef("/work/demo/shot.webp")).toBe("/work/demo/shot.webp");
  });

  it("refuses remote hosts, non-images, relative paths and traversal", () => {
    expect(answerImageRef("file://evil.example/share/a.png")).toBeNull();
    expect(answerImageRef("https://example.com/a.png")).toBeNull();
    expect(answerImageRef("file:///work/demo/notes.md")).toBeNull();
    expect(answerImageRef("shots/a.png")).toBeNull();
    expect(answerImageRef("/work/../etc/a.png")).toBeNull();
  });
});
