import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { resolveServedFile } from "./served-files.js";

function layout() {
  const root = makeTempDirSync("served-files-");
  const page = path.join(root, "page");
  const first = path.join(root, "first");
  const second = path.join(root, "second");
  for (const dir of [page, first, second]) mkdirSync(dir);
  writeFileSync(path.join(page, "style.css"), "a");
  writeFileSync(path.join(first, "kit.js"), "first");
  writeFileSync(path.join(second, "kit.js"), "second");
  writeFileSync(path.join(second, "only-second.js"), "x");
  writeFileSync(path.join(root, "secret.js"), "secret");
  return { root, page, first, second };
}

describe("resolveServedFile", () => {
  it("serves siblings of the page folder when nothing is mounted", () => {
    const { page } = layout();
    expect(resolveServedFile("style.css", page)).toBe(path.join(realpathSync(page), "style.css"));
    expect(resolveServedFile("missing.css", page)).toBeNull();
  });

  it("serves a prefix from the first mounted folder that holds the file", () => {
    const { page, first, second } = layout();
    const mounts = [{ prefix: "vendor/", dirs: [first, second] }];
    expect(resolveServedFile("vendor/kit.js", page, mounts)).toBe(
      path.join(realpathSync(first), "kit.js")
    );
    expect(resolveServedFile("vendor/only-second.js", page, mounts)).toBe(
      path.join(realpathSync(second), "only-second.js")
    );
    expect(resolveServedFile("vendor/none.js", page, mounts)).toBeNull();
  });

  it("keeps every other path a sibling of the page, mounted or not", () => {
    const { page, first } = layout();
    const mounts = [{ prefix: "vendor", dirs: [first] }];
    expect(resolveServedFile("style.css", page, mounts)).toBe(
      path.join(realpathSync(page), "style.css")
    );
    expect(resolveServedFile("vendorish/kit.js", page, mounts)).toBeNull();
  });

  it("refuses a way out of the page folder or of a mounted folder", () => {
    const { root, page, first } = layout();
    const mounts = [{ prefix: "vendor/", dirs: [first] }];
    expect(resolveServedFile("../secret.js", page, mounts)).toBeNull();
    expect(resolveServedFile("vendor/../../secret.js", page, mounts)).toBeNull();
    expect(resolveServedFile("vendor/../style.css", page, mounts)).toBe(
      path.join(realpathSync(page), "style.css")
    );
    symlinkSync(path.join(root, "secret.js"), path.join(first, "link.js"));
    symlinkSync(path.join(root, "secret.js"), path.join(page, "link.js"));
    expect(resolveServedFile("vendor/link.js", page, mounts)).toBeNull();
    expect(resolveServedFile("link.js", page, mounts)).toBeNull();
  });

  it("skips a mounted folder that does not exist", () => {
    const { page, first } = layout();
    const mounts = [{ prefix: "vendor/", dirs: [path.join(page, "nope"), first] }];
    expect(resolveServedFile("vendor/kit.js", page, mounts)).toBe(
      path.join(realpathSync(first), "kit.js")
    );
  });
});
