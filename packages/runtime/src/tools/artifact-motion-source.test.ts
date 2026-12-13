import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { collectMotionSources, formatMotionFindings } from "./artifact-motion-check.js";
import {
  animatedLayoutProperties,
  clockReadInFrameLoop,
  remoteHosts,
  scanMotionSource,
  type MotionPageSources
} from "./artifact-motion-source.js";

const sources = (partial: Partial<MotionPageSources>): MotionPageSources => ({
  html: "<html></html>",
  scripts: [],
  styles: [],
  ...partial
});

describe("animated layout properties", () => {
  it("finds layout keys in timeline calls, not in other objects or longer names", () => {
    const script = `
      const tl = anime.createTimeline({ autoplay: false });
      tl.add("#title", { y: [40, 0], opacity: [0, 1], duration: 600 }, 0)
        .add(".bar", { width: [0, 320], "left": "40px", ease: "outQuad" }, 400);
      const layout = { top: 12, height: 40 };
      el.style.maxWidth = "10px"; const scrollTop = 4;
    `;
    expect(animatedLayoutProperties([script], [])).toEqual(["width", "left"]);
  });

  it("reads WAAPI keyframes and CSS @keyframes, and ignores max-width and plain rules", () => {
    const style = `
      .card { width: 200px; top: 10px; }
      @keyframes slide { from { left: -100px; opacity: 0 } to { left: 0; opacity: 1 } }
      @keyframes grow { 0% { max-width: 10px } 100% { height: 80px } }
    `;
    expect(
      animatedLayoutProperties([`box.animate([{ top: 0 }, { top: "9px" }], 800);`], [style]).sort()
    ).toEqual(["height", "left", "top"]);
  });

  it("is quiet for transform-only motion", () => {
    expect(
      animatedLayoutProperties(
        [`tl.add("#a", { x: [0, 300], scale: [1, 1.2], rotate: 8 }, 0);`],
        [`@keyframes pop { to { transform: scale(1.1); opacity: 1 } }`]
      )
    ).toEqual([]);
  });
});

describe("remote hosts", () => {
  it("names hosts the page loads from, not local files or links", () => {
    const html = `<link rel="stylesheet" href="https://fonts.example.org/css?family=Sora">
      <script src="vendor/anime.umd.min.js"></script><img src="//cdn.example.net/hero.png">
      <a href="https://docs.example.com/">docs</a>`;
    const hosts = remoteHosts(
      sources({
        html,
        styles: [`@font-face { src: url(https://files.example.org/sora.woff2) }`],
        scripts: [`fetch("https://api.example.dev/data.json")`]
      })
    );
    expect(hosts.sort()).toEqual([
      "api.example.dev",
      "cdn.example.net",
      "files.example.org",
      "fonts.example.org"
    ]);
  });
});

describe("library hosts", () => {
  it("leaves out the hosts the viewer and the export allow, and keeps every other", () => {
    const html = `<link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@600&display=swap">
      <script src="https://cdn.jsdelivr.net/npm/animejs@4.0.0/dist/bundles/anime.umd.min.js"></script>
      <img src="https://images.example.org/hero.png">`;
    const styles = [`@font-face { src: url(https://fonts.gstatic.com/s/sora/v1/a.woff2) }`];
    expect(remoteHosts(sources({ html, styles }))).toEqual(["images.example.org"]);
    const found = scanMotionSource(sources({ html, styles }), true);
    expect(found).toEqual([
      expect.objectContaining({
        code: "remote_asset",
        line: expect.stringContaining("(images.example.org)")
      })
    ]);
  });

  it("reports nothing for a page whose only remote files are library hosts", () => {
    const html = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora">`;
    expect(scanMotionSource(sources({ html }), true)).toEqual([]);
  });
});

describe("clock read in a frame loop", () => {
  const loop = `const start = 0;
    function frame() {
      const t = (performance.now() - start) / 1000; // don't stop
      draw(t);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);`;

  it("sees a read in a function that schedules the next frame, and in the callback itself", () => {
    expect(clockReadInFrameLoop(loop)).toBe(true);
    expect(clockReadInFrameLoop(`requestAnimationFrame(() => draw(Date.now()));`)).toBe(true);
    expect(
      clockReadInFrameLoop(`const go = () => { paint(new Date()); requestAnimationFrame(go) };`)
    ).toBe(true);
  });

  it("does not see a read outside any frame callback, or a script without a frame loop", () => {
    expect(clockReadInFrameLoop(`const seed = Date.now(); el.textContent = seed;`)).toBe(false);
    expect(
      clockReadInFrameLoop(
        `const seed = Date.now(); function tick() { n += 1; } requestAnimationFrame(tick);`
      )
    ).toBe(false);
    expect(clockReadInFrameLoop(`const s = "requestAnimationFrame(x)"; performance.now();`)).toBe(
      false
    );
  });

  it("names MokunMotion.clock for a loop and keeps the counter hint for any other read", () => {
    const inLoop = scanMotionSource(sources({ scripts: [loop] }), true).find(
      (finding) => finding.code === "clock_source"
    );
    expect(inLoop?.line).toContain("requestAnimationFrame loop");
    expect(inLoop?.line).toContain("MokunMotion.clock(tl, t => draw(t), seconds)");
    const plain = scanMotionSource(
      sources({ scripts: [`setInterval(() => { el.textContent = Date.now(); }, 40);`] }),
      true
    ).find((finding) => finding.code === "clock_source");
    expect(plain?.line).toContain("anime.utils.round(0)");
    expect(plain?.line).not.toContain("MokunMotion.clock");
  });
});

describe("source findings", () => {
  it("reports random, clock, layout, remote and a missing timeline, each once", () => {
    const findings = scanMotionSource(
      sources({
        html: `<script src="https://cdn.example.net/lib.js"></script>`,
        scripts: [
          `function loop(){ const t = performance.now(); dot.style.left = Math.random() * t + "px"; requestAnimationFrame(loop); } loop();
           anime.animate(".dot", { left: [0, 200] });`
        ]
      }),
      false
    );
    expect(findings.map((finding) => finding.code)).toEqual([
      "layout_animated",
      "random_source",
      "clock_source",
      "remote_asset",
      "no_timeline"
    ]);
    expect(findings.every((finding) => finding.at === undefined)).toBe(true);
  });

  it("names the concrete fix on every line", () => {
    const lines = Object.fromEntries(
      scanMotionSource(
        sources({
          scripts: [
            `setInterval(() => { el.textContent = Math.round(Date.now() / 10 + Math.random()); }, 40);
             anime.animate(".dot", { width: [0, 200] });`
          ]
        }),
        false
      ).map((finding) => [finding.code, finding.line])
    );
    expect(lines.clock_source).toContain("anime.utils.round(0)");
    expect(lines.clock_source).toContain("innerHTML");
    expect(lines.random_source).toContain("MokunMotion.random(seed)");
    expect(lines.layout_animated).toContain("transform");
    expect(lines.layout_animated).toContain("opacity");
    expect(lines.no_timeline).toContain("film starter");
  });

  it("accepts a page whose timeline is registered with the kit", () => {
    const script = `const { createTimeline } = anime;
      const rand = MokunMotion.random(7);
      const tl = createTimeline({ autoplay: false });
      tl.add("#title", { y: [40, 0], opacity: [0, 1], duration: 600 }, 0);
      MokunMotion.register(tl);`;
    expect(scanMotionSource(sources({ scripts: [script] }), true)).toEqual([]);
    expect(scanMotionSource(sources({ scripts: [script] }), false)).toEqual([]);
  });

  it("does not call a CSS-only page script-driven", () => {
    expect(
      scanMotionSource(
        sources({
          styles: [`.dot { animation: pulse 2s infinite } @keyframes pulse { to { opacity: .4 } }`]
        }),
        false
      )
    ).toEqual([]);
  });
});

describe("page sources", () => {
  it("collects inline and local scripts, and leaves vendored libraries out", () => {
    const dir = makeTempDirSync("mokun-motion-sources-");
    mkdirSync(path.join(dir, "vendor"));
    writeFileSync(path.join(dir, "vendor/motion-kit.js"), "Date.now(); Math.random();");
    writeFileSync(path.join(dir, "scenes.js"), "tl.add('#a', { width: 10 });");
    writeFileSync(path.join(dir, "film.css"), "@keyframes k { to { top: 4px } }");
    const html = `<html><head><link rel="stylesheet" href="film.css"><style>.a{color:red}</style></head><body>
      <script src="vendor/motion-kit.js"></script><script src="scenes.js"></script>
      <script type="text/vnd.abc" id="mokun-score">X:1</script>
      <script>const x = 1;</script></body></html>`;
    const collected = collectMotionSources(html, dir);
    expect(collected.scripts).toEqual(["const x = 1;", "tl.add('#a', { width: 10 });"]);
    expect(collected.styles).toEqual([".a{color:red}", "@keyframes k { to { top: 4px } }"]);
  });
});

describe("page sources and links", () => {
  it("does not read a script that a link inside the folder points outside of", () => {
    const base = makeTempDirSync("mokun-motion-link-");
    const dir = path.join(base, "page");
    mkdirSync(dir);
    writeFileSync(path.join(base, "outside.js"), "tl.add('#a', { width: 10 });");
    symlinkSync(path.join(base, "outside.js"), path.join(dir, "scenes.js"));
    const collected = collectMotionSources('<script src="scenes.js"></script>', dir);
    expect(collected.scripts).toEqual([]);
  });
});

describe("report text", () => {
  it("joins findings with their time, capped", () => {
    const findings = Array.from({ length: 8 }, (_, i) => ({
      code: "dead_stretch" as const,
      at: i + 0.5,
      line: `frozen ${i}`
    }));
    const text = formatMotionFindings(findings);
    expect(
      text.startsWith("dead_stretch at 0.5 s: frozen 0; dead_stretch at 1.5 s: frozen 1")
    ).toBe(true);
    expect(text.endsWith("(+2 more)")).toBe(true);
  });
});
