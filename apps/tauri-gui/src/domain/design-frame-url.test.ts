import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESIGN_FRAME_READY_TIMEOUT_MS,
  designFrameFolder,
  isPageInFolder,
  designFrameBase,
  designFrameLoad,
  designFrameRef,
  designFrameSrc,
  designFrameVersion
} from "./design-frame-url.js";

const TOKEN = "0123456789abcdef".repeat(2);

describe("design frame URLs", () => {
  it("finds the token base on both scheme forms", () => {
    expect(designFrameBase(`mokun-design://localhost/${TOKEN}/artifacts/a/index.html`)).toBe(
      `mokun-design://localhost/${TOKEN}/`
    );
    expect(designFrameBase(`http://mokun-design.localhost/${TOKEN}/artifacts/a/i.html`)).toBe(
      `http://mokun-design.localhost/${TOKEN}/`
    );
    expect(designFrameBase("mokun-design://localhost/short/a.html")).toBeNull();
  });

  it("maps a frame URL back to the ref it shows, and nothing outside the base", () => {
    const base = `mokun-design://localhost/${TOKEN}/`;
    const staged = "artifacts/landing page/index.html";
    expect(
      designFrameRef(base, `${base}artifacts/landing%20page/about.html?r=2#team`, staged)
    ).toBe("artifacts/landing page/about.html");
    for (const url of [
      `mokun-design://localhost/${"f".repeat(32)}/artifacts/a.html`,
      `${base}artifacts/.mokun/a.html`,
      `${base}artifacts//a.html`,
      `${base}artifacts/a%2Fb.html`,
      `${base}artifacts/%E0%A4%A.html`
    ]) {
      expect(designFrameRef(base, url, staged), url).toBeNull();
    }
  });

  it("refuses a ready that names a file outside the staged page's folder or not a page", () => {
    const base = `mokun-design://localhost/${TOKEN}/`;
    const staged = "artifacts/landing page/index.html";
    for (const forged of [
      "library/x.html",
      "artifacts/other/index.html",
      "artifacts/landing page/script.js",
      "artifacts/landing page/data.json",
      "uploads/secret.html"
    ]) {
      const url = `${base}${forged.split("/").map(encodeURIComponent).join("/")}`;
      expect(designFrameRef(base, url, staged), forged).toBeNull();
    }
    expect(designFrameRef(base, `${base}artifacts/landing%20page/sub/deep.HTM`, staged)).toBe(
      "artifacts/landing page/sub/deep.HTM"
    );
  });

  it("scopes a followed page to the staged page's folder", () => {
    expect(designFrameFolder("artifacts/a/index.html")).toBe("artifacts/a/");
    expect(isPageInFolder("artifacts/a/index.html", "artifacts/a/two.html")).toBe(true);
    expect(isPageInFolder("artifacts/a/index.html", "artifacts/ab/two.html")).toBe(false);
    expect(isPageInFolder("artifacts/a/index.html", "artifacts/a/app.js")).toBe(false);
  });

  it("waits longer for a page than the scheme waits for the runtime", () => {
    const rust = readFileSync(
      new URL("../../src-tauri/src/design_preview.rs", import.meta.url),
      "utf8"
    );
    const seconds = Number(/UPSTREAM_TIMEOUT_SECS: u64 = (\d+)/.exec(rust)?.[1]);
    expect(Number.isFinite(seconds)).toBe(true);
    expect(DESIGN_FRAME_READY_TIMEOUT_MS).toBeGreaterThan(seconds * 1000);
  });

  it("reads the version and the load number; a link target has neither", () => {
    const src = designFrameSrc("mokun-design://localhost/t/a.html", "run-7", 3);
    expect(src).toBe("mokun-design://localhost/t/a.html?version=run-7&r=3");
    expect(designFrameVersion(src)).toBe("run-7");
    expect(designFrameLoad(src)).toBe(3);
    expect(designFrameLoad("mokun-design://localhost/t/b.html")).toBeNull();
    expect(designFrameLoad("mokun-design://localhost/t/b.html?r=x")).toBeNull();
    expect(designFrameVersion("mokun-design://localhost/t/b.html#v")).toBeNull();
  });

  it("asks for the draft of a page being written, one URL per revision, never with a version", () => {
    const first = designFrameSrc("mokun-design://localhost/t/a.html", "run-7", 4, 12);
    expect(first).toBe("mokun-design://localhost/t/a.html?draft=1&rev=12&r=4");
    expect(designFrameVersion(first)).toBeNull();
    expect(designFrameLoad(first)).toBe(4);
    expect(designFrameSrc("mokun-design://localhost/t/a.html", null, 5, 13)).not.toBe(
      designFrameSrc("mokun-design://localhost/t/a.html", null, 5, 12)
    );
  });
});
