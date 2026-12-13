import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { resolveNodeAsset, stageNode } from "./stage-node.mjs";
import { nodePinFromShasums, withDevEnginesNode } from "./update-node-pin.mjs";

describe("withDevEnginesNode", () => {
  it("adds devEngines right after engines on first pin", () => {
    const pkg = withDevEnginesNode(
      { name: "demo", engines: { node: ">=22" }, workspaces: [] },
      "v26.4.2"
    );
    expect(Object.keys(pkg)).toEqual(["name", "engines", "devEngines", "workspaces"]);
    expect(pkg.devEngines.runtime).toEqual({ name: "node", version: "26.4.2", onFail: "error" });
  });

  it("moves the version and keeps the chosen onFail on a bump", () => {
    const pkg = withDevEnginesNode(
      { devEngines: { runtime: { name: "node", version: "26.4.2", onFail: "warn" } } },
      "v26.5.0"
    );
    expect(pkg.devEngines.runtime).toEqual({ name: "node", version: "26.5.0", onFail: "warn" });
  });
});

const SHASUMS = [
  ["a".repeat(64), "node-v26.4.2-darwin-arm64.tar.xz"],
  ["b".repeat(64), "node-v26.4.2-linux-x64.tar.xz"],
  ["c".repeat(64), "node-v26.4.2-linux-arm64.tar.xz"],
  ["d".repeat(64), "node-v26.4.2-win-x64.zip"],
  ["e".repeat(64), "node-v26.4.2-win-arm64.zip"],
  ["f".repeat(64), "node-v26.4.2-darwin-arm64.tar.gz"]
]
  .map(([sha, file]) => `${sha}  ${file}`)
  .join("\n");

describe("nodePinFromShasums", () => {
  it("pins the xz/zip archive and binary path of every bundle target", () => {
    const pin = nodePinFromShasums("v26.4.2", SHASUMS);
    expect(pin.version).toBe("v26.4.2");
    expect(pin.targets["aarch64-apple-darwin"]).toEqual({
      asset: "node-v26.4.2-darwin-arm64.tar.xz",
      sha256: "a".repeat(64),
      binaryPath: "node-v26.4.2-darwin-arm64/bin/node"
    });
    expect(pin.targets["x86_64-pc-windows-msvc"]).toEqual({
      asset: "node-v26.4.2-win-x64.zip",
      sha256: "d".repeat(64),
      binaryPath: "node-v26.4.2-win-x64/node.exe"
    });
    expect(Object.keys(pin.targets)).toHaveLength(5);
  });

  it("refuses a release whose checksums miss a target", () => {
    const partial = SHASUMS.split("\n").slice(1).join("\n");
    expect(() => nodePinFromShasums("v26.4.2", partial)).toThrow(/darwin-arm64\.tar\.xz/);
  });
});

describe("stageNode", () => {
  function repoWithPin(sha256) {
    const root = makeTempDirSync("mokun-node-pin-");
    mkdirSync(path.join(root, "scripts"));
    const node = nodePinFromShasums(
      "v26.4.2",
      SHASUMS.replace("a".repeat(64), sha256 ?? "a".repeat(64))
    );
    writeFileSync(path.join(root, "scripts/bundle-dep-pin.json"), JSON.stringify({ node }));
    return root;
  }

  it("names the update command when the pin lacks the target", () => {
    expect(() => resolveNodeAsset({ version: "v26.4.2", targets: {} }, "riscv64-linux")).toThrow(
      /update-node-pin\.mjs v26\.4\.2/
    );
  });

  it("refuses an archive whose bytes do not match the pinned sha256", async () => {
    const root = repoWithPin(createHash("sha256").update("the real archive").digest("hex"));
    const out = path.join(root, "out", "node");
    const fetchImpl = async () => new Response("a tampered archive");
    await expect(
      stageNode({
        root,
        out,
        target: "aarch64-apple-darwin",
        cacheDir: path.join(root, "cache"),
        fetchImpl,
        log: () => {}
      })
    ).rejects.toThrow(/sha256 mismatch/);
    expect(existsSync(out)).toBe(false);
  });
});
