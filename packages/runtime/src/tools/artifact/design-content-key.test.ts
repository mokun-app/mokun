import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { assetDigests, sha256 } from "./design-content-key.js";

describe("assetDigests", () => {
  it("lists the page and the files it loads beside it, absent ones as -", () => {
    const root = makeTempDirSync("content-key-");
    mkdirSync(path.join(root, "assets"));
    const page = path.join(root, "page.html");
    writeFileSync(
      page,
      '<link href="assets/s.css"><img src="gone.png"><img src="https://x.test/a.png">'
    );
    writeFileSync(path.join(root, "assets", "s.css"), "a{background:url(../bg.png)}");
    writeFileSync(path.join(root, "bg.png"), "png");
    expect(assetDigests(page, root)).toEqual(
      [
        `assets/s.css=${sha256("a{background:url(../bg.png)}")}`,
        `bg.png=${sha256("png")}`,
        "gone.png=-",
        `page.html=${sha256(readFileSync(page))}`
      ].sort()
    );
  });

  it("follows a reference into a mounted folder and keys it by the served path", () => {
    const root = makeTempDirSync("content-key-mount-");
    const page = path.join(root, "page", "example.html");
    const vendor = path.join(root, "skill", "vendor");
    mkdirSync(path.dirname(page), { recursive: true });
    mkdirSync(path.join(vendor, "clip"), { recursive: true });
    writeFileSync(page, '<script src="vendor/clip/c.js"></script>');
    writeFileSync(path.join(vendor, "clip", "c.js"), "one");
    const mounts = [{ prefix: "vendor/", dirs: [vendor] }];
    const before = assetDigests(page, path.dirname(page), mounts);
    expect(before).toContain(`vendor/clip/c.js=${sha256("one")}`);
    writeFileSync(path.join(vendor, "clip", "c.js"), "two");
    expect(assetDigests(page, path.dirname(page), mounts)).not.toEqual(before);
    expect(assetDigests(page, path.dirname(page))).toContain("vendor/clip/c.js=-");
  });
});
