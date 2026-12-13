import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { pruneStaleCompileCaches } from "./compile-cache-prune.js";

describe("pruneStaleCompileCaches", () => {
  it("removes only folders of other Node versions", async () => {
    const owner = makeTempDirSync("mokun-cc-owner-");
    const root = path.join(owner, "node-compile-cache");
    fs.mkdirSync(root);
    const outside = makeTempDirSync("mokun-cc-outside-");
    fs.writeFileSync(path.join(outside, "keep.txt"), "x");
    const mk = (name: string) => {
      fs.mkdirSync(path.join(root, name));
      fs.writeFileSync(path.join(root, name, "blob"), "x");
    };
    mk("v26.12.1-arm64-310b2ce3-501");
    mk("v26.13.0-arm64-310b2ce3-501");
    mk("v24.1.0-x64-aa-501");
    mk("scratch");
    fs.writeFileSync(path.join(root, "v20.0.0-notes"), "file");
    fs.symlinkSync(outside, path.join(root, "v22.0.0-arm64-link"));

    await pruneStaleCompileCaches(owner, root, "v26.13.0");

    expect(fs.readdirSync(root).sort()).toEqual([
      "scratch",
      "v20.0.0-notes",
      "v22.0.0-arm64-link",
      "v26.13.0-arm64-310b2ce3-501"
    ]);
    expect(fs.readFileSync(path.join(outside, "keep.txt"), "utf8")).toBe("x");
  });

  it("leaves a cache folder outside the owner directory alone", async () => {
    const owner = makeTempDirSync("mokun-cc-owner-");
    const foreign = makeTempDirSync("mokun-cc-foreign-");
    fs.mkdirSync(path.join(foreign, "v24.1.0-x64-aa-501"));

    await pruneStaleCompileCaches(owner, foreign, "v26.13.0");
    await pruneStaleCompileCaches(foreign, foreign, "v26.13.0");

    expect(fs.readdirSync(foreign)).toEqual(["v24.1.0-x64-aa-501"]);
  });

  it("does nothing when unset or missing", async () => {
    const owner = makeTempDirSync("mokun-cc-owner-");
    await expect(pruneStaleCompileCaches(owner, undefined, "v26.13.0")).resolves.toBeUndefined();
    await expect(pruneStaleCompileCaches(owner, "", "v26.13.0")).resolves.toBeUndefined();
    await expect(
      pruneStaleCompileCaches(owner, path.join(owner, "nope"), "v26.13.0")
    ).resolves.toBeUndefined();
  });
});
