import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  buildOffer,
  fetchSources,
  offerText,
  planSources,
  readTarEntry,
  resolveSources,
  tarCommitId
} from "./lgpl-sources.mjs";

const COMMIT_A = "a".repeat(40);

function tarEntry(name, content, type = "0") {
  const header = Buffer.alloc(512);
  header.write(name, 0, "latin1");
  header.write(`${content.length.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  header.write(type, 156, "latin1");
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  Buffer.from(content).copy(body);
  return Buffer.concat([header, body]);
}
const tarball = (...entries) => Buffer.concat([...entries, Buffer.alloc(1024)]);
const githubArchive = (commit) =>
  gzipSync(
    tarball(
      tarEntry("pax_global_header", `52 comment=${commit}\n`, "g"),
      tarEntry("src/a.c", "int x;")
    )
  );
const npmTarball = (versions) =>
  gzipSync(tarball(tarEntry("package/versions.json", JSON.stringify(versions))));

function fakeIo(files) {
  return {
    bytes: async (url) => {
      if (!(url in files)) throw new Error(`unexpected ${url}`);
      return files[url];
    }
  };
}

describe("tarCommitId / readTarEntry", () => {
  it("reads the commit GitHub records and a named entry", () => {
    expect(
      tarCommitId(
        Buffer.from(tarball(tarEntry("pax_global_header", `52 comment=${COMMIT_A}\n`, "g")))
      )
    ).toBe(COMMIT_A);
    expect(tarCommitId(tarball(tarEntry("a.txt", "x")))).toBeUndefined();
    expect(
      readTarEntry(npmTarball({ vips: "8.1.0" }), "package/versions.json")?.toString()
    ).toContain("8.1.0");
    expect(readTarEntry(npmTarball({}), "package/nothing")).toBeUndefined();
  });
});

describe("planSources", () => {
  it("derives the LGPL set from this repository's pins", () => {
    const plan = planSources();
    expect(plan.libvips.length).toBeGreaterThan(0);
    expect(plan.ffmpeg.ffmpegSource.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(plan.python.map((p) => p.name)).toContain("enum-tools");
    expect(plan.python.every((p) => /^LGPL/i.test(p.license))).toBe(true);
  });
});

describe("resolveSources + fetchSources", () => {
  const plan = {
    libvips: [
      { version: "1.3.5", resolved: "https://npm.example/sharp-libvips.tgz", integrity: "" }
    ],
    ffmpeg: {
      repo: "BtbN/FFmpeg-Builds",
      tag: "autobuild-x",
      license: "LGPL-3.0-or-later",
      ffmpegVersion: "n1.0",
      buildScriptsCommit: "b".repeat(40),
      ffmpegSource: { mirror: "https://github.com/FFmpeg/FFmpeg", commit: COMMIT_A }
    },
    python: [{ name: "enum-tools", version: "0.13.0", license: "LGPL-3.0-or-later" }],
    archives: [],
    replace: { libvips: "swap the lib", ffmpeg: "swap the exe", python: "swap the folder" }
  };
  const npm = npmTarball({ vips: "8.9.9", glib: "2.0" });
  plan.libvips[0].integrity = `sha512-${createHash("sha512").update(npm).digest("base64")}`;
  const sdist = Buffer.from("sdist bytes");
  const files = {
    "https://npm.example/sharp-libvips.tgz": npm,
    "https://pypi.org/pypi/enum-tools/0.13.0/json": Buffer.from(
      JSON.stringify({
        urls: [
          {
            packagetype: "sdist",
            url: "https://files.example/enum_tools-0.13.0.tar.gz",
            digests: { sha256: createHash("sha256").update(sdist).digest("hex") }
          }
        ]
      })
    ),
    "https://github.com/libvips/libvips/releases/download/v8.9.9/vips-8.9.9.tar.xz":
      Buffer.from("vips"),
    "https://github.com/lovell/sharp-libvips/archive/refs/tags/v1.3.5.tar.gz":
      Buffer.from("recipe"),
    [`https://github.com/FFmpeg/FFmpeg/archive/${COMMIT_A}.tar.gz`]: githubArchive(COMMIT_A),
    [`https://github.com/BtbN/FFmpeg-Builds/archive/${"b".repeat(40)}.tar.gz`]: githubArchive(
      "b".repeat(40)
    ),
    "https://files.example/enum_tools-0.13.0.tar.gz": sdist
  };

  it("names the libvips release from the npm package and verifies every download", async () => {
    const io = fakeIo(files);
    const items = await resolveSources(plan, io);
    expect(items.map((i) => i.id)).toEqual([
      "libvips-8.9.9",
      "sharp-libvips-1.3.5",
      `ffmpeg-${COMMIT_A.slice(0, 12)}`,
      `btbn-build-scripts-${"b".repeat(12)}`,
      "enum-tools-0.13.0"
    ]);
    const records = await fetchSources(items, io, makeTempDirSync("src-"));
    expect(records.find((r) => r.id === "enum-tools-0.13.0")?.verifiedAgainst).toBe("sha256");
    expect(offerText("1.2.0", records)).toContain("swap the exe");
  });

  it("fails on a tampered npm package, a wrong commit and a wrong sdist", async () => {
    await expect(
      resolveSources(
        plan,
        fakeIo({ ...files, "https://npm.example/sharp-libvips.tgz": npmTarball({ vips: "1" }) })
      )
    ).rejects.toThrow(/integrity/);
    const items = await resolveSources(plan, fakeIo(files));
    await expect(
      fetchSources(
        items,
        fakeIo({
          ...files,
          [`https://github.com/FFmpeg/FFmpeg/archive/${COMMIT_A}.tar.gz`]: githubArchive(
            "c".repeat(40)
          )
        }),
        makeTempDirSync("s-")
      )
    ).rejects.toThrow(/expected a{40}/);
    await expect(
      fetchSources(
        items,
        fakeIo({
          ...files,
          "https://files.example/enum_tools-0.13.0.tar.gz": Buffer.from("other")
        }),
        makeTempDirSync("s-")
      )
    ).rejects.toThrow(/not the published/);
  });
});
