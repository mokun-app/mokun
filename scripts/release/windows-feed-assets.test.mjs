import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { flattenFeed, pointerFile } from "./windows-feed-assets.mjs";

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);

/** A feed as `mokun-pack release` lays it out, with invented contents. */
function feedTree({ signed = true } = {}) {
  const feed = makeTempDirSync("feed-");
  mkdirSync(path.join(feed, "412"), { recursive: true });
  mkdirSync(path.join(feed, "packs"), { recursive: true });
  writeFileSync(path.join(feed, "412", "manifest.json"), '{"build":412}');
  if (signed) writeFileSync(path.join(feed, "412", "manifest.json.sig"), "c2ln");
  writeFileSync(path.join(feed, "packs", `${HEX_A}.tar.zst`), "pack a");
  writeFileSync(path.join(feed, "packs", `${HEX_B}.tar.zst`), "pack b");
  writeFileSync(
    path.join(feed, "latest.json"),
    JSON.stringify({
      schema: 1,
      version: "1.2.0",
      build: 412,
      manifest: "412/manifest.json",
      signature: "412/manifest.json.sig",
      downloadSizeFull: 12
    })
  );
  return feed;
}

describe("flattenFeed", () => {
  it("writes the pointer, the signed manifest and every pack as top-level assets", () => {
    const out = makeTempDirSync("assets-");
    const target = "x86_64-pc-windows-msvc";
    const names = flattenFeed({ feed: feedTree(), target, out });
    expect(readdirSync(out).sort()).toEqual(
      [
        `${HEX_A}.tar.zst`,
        `${HEX_B}.tar.zst`,
        "latest-x86_64-pc-windows-msvc.json",
        "manifest-x86_64-pc-windows-msvc-412.json",
        "manifest-x86_64-pc-windows-msvc-412.json.sig"
      ].sort()
    );
    expect(names).toHaveLength(5);
    const pointer = JSON.parse(readFileSync(path.join(out, pointerFile(target)), "utf8"));
    expect(pointer).toMatchObject({
      build: 412,
      version: "1.2.0",
      manifest: "manifest-x86_64-pc-windows-msvc-412.json",
      signature: "manifest-x86_64-pc-windows-msvc-412.json.sig"
    });
    expect(readFileSync(path.join(out, pointer.manifest), "utf8")).toBe('{"build":412}');
  });

  it("refuses an unsigned feed, which no client would accept", () => {
    expect(() =>
      flattenFeed({
        feed: feedTree({ signed: false }),
        target: "aarch64-pc-windows-msvc",
        out: makeTempDirSync("a-")
      })
    ).toThrow(/manifest.json.sig/);
  });

  it("refuses a target that is not a triple", () => {
    expect(() =>
      flattenFeed({ feed: feedTree(), target: "../x", out: makeTempDirSync("a-") })
    ).toThrow(/target triple/);
  });
});
