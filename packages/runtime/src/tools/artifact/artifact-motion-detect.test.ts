import { mkdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { pageHasMotion, sourceHasMotion } from "./artifact-motion-detect.js";

describe("motion in a page's source", () => {
  it("finds motion from code structure only", () => {
    expect(sourceHasMotion("<style>.a{animation: spin 1s linear infinite}</style>")).toBe(true);
    expect(sourceHasMotion("<style>.a{animation-iteration-count:infinite}</style>")).toBe(true);
    expect(sourceHasMotion("<script>requestAnimationFrame(tick)</script>")).toBe(true);
    expect(sourceHasMotion("<script>renderer.setAnimationLoop(draw)</script>")).toBe(true);
    expect(sourceHasMotion('<html data-duration="8">')).toBe(true);
    expect(sourceHasMotion("<video autoplay muted src=a.mp4>")).toBe(true);
    // A one-shot entrance fade or a page that merely talks about animation is not motion.
    expect(sourceHasMotion("<style>.a{animation: fade .4s ease-out}</style>")).toBe(false);
    expect(sourceHasMotion("<p>Infinite animation ideas</p>")).toBe(false);
  });
});

describe("motion scan of a page's local files", () => {
  it("reads a script in the folder but not one a link points outside of", () => {
    const base = makeTempDirSync("mokun-motion-scan-");
    const dir = path.join(base, "page");
    mkdirSync(dir);
    writeFileSync(path.join(base, "loop.js"), "requestAnimationFrame(tick);");
    writeFileSync(path.join(dir, "own.js"), "requestAnimationFrame(tick);");
    symlinkSync(path.join(base, "loop.js"), path.join(dir, "linked.js"));
    const scan = (name: string): boolean => {
      const abs = path.join(dir, `${name}.html`);
      writeFileSync(abs, `<script src="${name}.js"></script>`);
      return pageHasMotion(abs, statSync(abs));
    };
    writeFileSync(path.join(dir, "own.html"), "");
    expect(scan("own")).toBe(true);
    writeFileSync(path.join(dir, "linked.html"), "");
    expect(scan("linked")).toBe(false);
  });
});
