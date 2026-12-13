import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import {
  isLocalReference,
  pageLinks,
  pageReferences,
  resolveContainedReference,
  resolveReference
} from "./page-references.js";

describe("pageLinks", () => {
  it("lists each distinct anchor href once, with a selector for it", () => {
    const html = `<nav><a class="x" href="cart.html">Cart</a> <A HREF='pay.html?step=1'>Pay</A>
<a href="cart.html">again</a><a name="top">no href</a>
<a href='it"s.html'>quote</a><link href="theme.css" rel="stylesheet"></nav>`;
    expect(pageLinks(html)).toEqual([
      { href: "cart.html", selector: 'a[href="cart.html"]' },
      { href: "pay.html?step=1", selector: 'a[href="pay.html?step=1"]' }
    ]);
  });
});

describe("pageReferences", () => {
  it("reads every way an HTML page names a file, with what each one is", () => {
    const html = `<!doctype html><head>
<link rel="stylesheet" href="css/site.css"><link href='theme.css' rel='stylesheet'>
<link rel="icon" href="icon.png"><script src="js/app.js"></script></head>
<body style="background:url(img/bg.svg)"><img src="a.png" srcset="a.png 1x, a@2x.png 2x">
<video poster="poster.jpg" src="clip.mp4"></video><object data="chart.svg"></object>
<style>@import "base.css"; .x{background:url('img/x.png')}</style></body>`;
    const refs = pageReferences(html);
    const of = (kind: string) =>
      refs
        .filter((ref) => ref.kind === kind)
        .map((ref) => ref.ref)
        .sort();
    expect(of("stylesheet")).toEqual(["base.css", "css/site.css", "theme.css"]);
    expect(of("script")).toEqual(["js/app.js"]);
    expect(of("asset")).toEqual(
      [
        "a.png",
        "a.png",
        "a@2x.png",
        "chart.svg",
        "clip.mp4",
        "icon.png",
        "img/bg.svg",
        "img/x.png",
        "poster.jpg"
      ].sort()
    );
  });

  it("reads the href of SVG use and image elements, plain or xlink", () => {
    const refs = pageReferences(
      `<svg><use href="design-system/icons.svg#star"/><use xlink:href='sprite.svg#a'/>` +
        `<image href="logo.png"/><image xlink:href=art.png /></svg><a href="next.html">n</a>`
    );
    expect(refs).toEqual([
      { ref: "design-system/icons.svg#star", kind: "asset" },
      { ref: "sprite.svg#a", kind: "asset" },
      { ref: "logo.png", kind: "asset" },
      { ref: "art.png", kind: "asset" }
    ]);
  });

  it("reads a stylesheet's url() and @import only", () => {
    const css = `@import 'fonts.css'; @import "theme/dark.css";
.a{background:url( "../bg.svg" )} .b{src:url(f.woff2)} /* src="not-a-ref.png" */`;
    expect(pageReferences(css, { css: true })).toEqual([
      { ref: "../bg.svg", kind: "asset" },
      { ref: "f.woff2", kind: "asset" },
      { ref: "fonts.css", kind: "stylesheet" },
      { ref: "theme/dark.css", kind: "stylesheet" }
    ]);
  });

  it("tells a local reference from a remote, rooted or fragment one", () => {
    for (const local of ["a.png", "./a.png", "../a.png", "dir/a b.png?v=2"]) {
      expect(isLocalReference(local), local).toBe(true);
    }
    for (const other of [
      "https://x.test/a.png",
      "//cdn.test/a.png",
      "/a.png",
      "#top",
      "data:x",
      ""
    ]) {
      expect(isLocalReference(other), other).toBe(false);
    }
  });

  it("resolves a reference from the referencing file's folder, reading % escapes and dropping query and fragment", () => {
    expect(resolveReference("img/100%25.png?v=1#x", "/site/pages")).toBe(
      "/site/pages/img/100%.png"
    );
    expect(resolveReference("100%.png", "/site")).toBe("/site/100%.png");
  });
});

describe("resolveContainedReference", () => {
  it("resolves a file inside the root and refuses `..` and link escapes", () => {
    const base = makeTempDirSync("mokun-contained-ref-");
    const root = path.join(realpathSync(base), "page");
    mkdirSync(root);
    writeFileSync(path.join(path.dirname(root), "secret.js"), "secret");
    writeFileSync(path.join(root, "own.js"), "own");
    symlinkSync(path.join(path.dirname(root), "secret.js"), path.join(root, "link.js"));
    expect(resolveContainedReference("own.js", root, root)).toBe(path.join(root, "own.js"));
    expect(resolveContainedReference("../secret.js", root, root)).toBeNull();
    expect(resolveContainedReference("link.js", root, root)).toBeNull();
    expect(resolveContainedReference("missing.js", root, root)).toBeNull();
  });
});
