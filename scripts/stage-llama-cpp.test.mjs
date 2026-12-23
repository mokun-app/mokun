import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  LLAMA_CPP_ASSETS,
  checkStagedServer,
  missingOptions,
  resolveLlamaCppAsset,
  shipsArchiveFile,
  stageLlamaCpp
} from "./stage-llama-cpp.mjs";
import { COOLDOWN_DAYS, pickRelease, pinnedTargets } from "./update-llama-cpp-pin.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PIN = JSON.parse(readFileSync(path.join(ROOT, "scripts", "llama-cpp-pin.json"), "utf8"));
const LINUX = "x86_64-unknown-linux-gnu";
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const quiet = () => undefined;

describe("llama.cpp pin", () => {
  it.each(Object.entries(LLAMA_CPP_ASSETS))("pins the official archive for %s", (target, name) => {
    expect(resolveLlamaCppAsset(PIN, target).url.endsWith(`/${name(PIN.tag)}`)).toBe(true);
  });

  it("refuses an unpinned target, a malformed digest and a foreign address", () => {
    const entry = PIN.targets[LINUX];
    const pinOf = (change) => ({ ...PIN, targets: { [LINUX]: { ...entry, ...change } } });
    expect(() => resolveLlamaCppAsset(PIN, "riscv64-unknown-linux-gnu")).toThrow(/no asset/);
    expect(() => resolveLlamaCppAsset(pinOf({ sha256: "nope" }), LINUX)).toThrow(/sha256/);
    expect(() =>
      resolveLlamaCppAsset(pinOf({ url: "https://example.test/engine.tar.gz" }), LINUX)
    ).toThrow(/not a ggml-org/);
  });
});

describe("shipsArchiveFile", () => {
  const ships = (names, target) => names.filter((name) => shipsArchiveFile(name, target));

  it("keeps the two programs, their libraries and licences", () => {
    expect(
      ships(
        [
          "LICENSE-LLVM-OpenMP",
          "ggml-cpu-zen4.dll",
          "ggml-rpc-server.exe",
          "ggml-rpc.dll",
          "libomp.dll",
          "llama-bench-impl.dll",
          "llama-bench.exe",
          "llama-common.dll",
          "llama-server-impl.dll",
          "llama-server.exe",
          "llama.dll",
          "llama.exe"
        ],
        "x86_64-pc-windows-msvc"
      )
    ).toEqual([
      "LICENSE-LLVM-OpenMP",
      "ggml-cpu-zen4.dll",
      "libomp.dll",
      "llama-common.dll",
      "llama-server-impl.dll",
      "llama-server.exe",
      "llama.dll"
    ]);
  });

  it("keeps the RPC library only where the build links it", () => {
    expect(shipsArchiveFile("libggml-rpc.so", LINUX)).toBe(false);
    expect(shipsArchiveFile("libggml-rpc.1.dylib", "aarch64-apple-darwin")).toBe(true);
  });
});

/** A temp repo root whose pin points at a small archive already in the cache. */
function fixture() {
  const root = makeTempDirSync("mokun-llama-stage-");
  const folder = path.join(root, "src", "llama-b1");
  mkdirSync(folder, { recursive: true });
  for (const name of ["llama-server", "llama-fit-params", "llama-bench", "libggml.so.1.3.0"]) {
    writeFileSync(path.join(folder, name), `fake ${name}`);
  }
  symlinkSync("libggml.so.1.3.0", path.join(folder, "libggml.so.1"));
  symlinkSync("libggml.so.1", path.join(folder, "libggml.so"));
  writeFileSync(path.join(folder, "libggml-vulkan.so"), "fake vulkan");
  const cacheDir = path.join(root, "cache");
  mkdirSync(cacheDir);
  const asset = "llama-b1-bin-ubuntu-vulkan-x64.tar.gz";
  execFileSync("tar", ["-czf", path.join(cacheDir, asset), "-C", path.join(root, "src"), "."]);
  writeFileSync(path.join(cacheDir, "LICENSE-b1"), "MIT text");
  const pin = {
    ...PIN,
    tag: "b1",
    licenseText: { url: "https://example.test/LICENSE", sha256: sha256("MIT text") },
    targets: {
      [LINUX]: {
        url: `https://github.com/${PIN.repo}/releases/download/b1/${asset}`,
        sha256: sha256(readFileSync(path.join(cacheDir, asset)))
      }
    }
  };
  mkdirSync(path.join(root, "scripts"));
  writeFileSync(path.join(root, "scripts", "llama-cpp-pin.json"), JSON.stringify(pin));
  return { root, target: LINUX, cacheDir, dest: path.join(root, "out"), log: quiet };
}

describe("stageLlamaCpp", () => {
  it("ships each library once, under the name programs load it by", async () => {
    const options = fixture();
    const fetchImpl = () => {
      throw new Error("no network in tests");
    };
    const staged = await stageLlamaCpp({ ...options, fetchImpl });
    expect(staged).toMatchObject({ staged: true, tag: "b1", sha256: sha256("fake llama-server") });
    expect(readdirSync(options.dest).sort()).toEqual([
      "LICENSE",
      "NOTICE.txt",
      "libggml-vulkan.so",
      "libggml.so.1",
      "llama-fit-params",
      "llama-server"
    ]);
    expect(statSync(staged.binary).mode & 0o111).not.toBe(0);
  });

  it("always fails on a changed archive", async () => {
    const options = { ...fixture(), fetchImpl: async () => new Response("tampered") };
    options.cacheDir = path.join(options.root, "empty");
    await expect(stageLlamaCpp(options)).rejects.toThrow(/sha256 mismatch/);
  });

  it("warns when offline in dev and fails in strict mode", async () => {
    const options = {
      ...fixture(),
      fetchImpl: async () => {
        throw new Error("getaddrinfo ENOTFOUND github.com");
      }
    };
    options.cacheDir = path.join(options.root, "empty");
    expect(await stageLlamaCpp(options)).toMatchObject({ staged: false });
    expect(readdirSync(options.dest)).toEqual([]);
    await expect(stageLlamaCpp({ ...options, strict: true })).rejects.toThrow(/ENOTFOUND/);
  });
});

describe.skipIf(process.platform === "win32")("checkStagedServer", () => {
  function server(script) {
    const file = path.join(makeTempDirSync("mokun-llama-server-"), "llama-server");
    writeFileSync(file, `#!/bin/sh\n${script}\n`);
    chmodSync(file, 0o755);
    return file;
  }
  const pin = { tag: "b2", requiredOptions: ["--no-ui", "--port"] };

  it("accepts a server that lists every option Mokun passes", () => {
    expect(checkStagedServer(server("echo '--port PORT  --no-ui, --no-webui'"), pin)).toBe(
      undefined
    );
  });

  it("refuses one that lost an option or does not start", () => {
    expect(() => checkStagedServer(server("echo '--port PORT --no-ui-config'"), pin)).toThrow(
      /b2 no longer knows --no-ui$/
    );
    expect(() => checkStagedServer(server("echo broken >&2; exit 3"), pin)).toThrow(/3\): broken/);
  });

  it("does not blame the engine for a build host with an old C library", () => {
    const old = 'echo "libc.so.6: version \\`GLIBC_2.38\' not found" >&2; exit 1';
    expect(checkStagedServer(server(old), pin)).toMatch(/not started here/);
  });

  it("does not take a longer option for a shorter one", () => {
    expect(missingOptions("--ctx-size-draft N", ["--ctx-size"])).toEqual(["--ctx-size"]);
  });
});

describe("moving the pin", () => {
  const NOW = Date.parse("2030-06-10T12:00:00Z");
  function release(tag, daysAgo, assets = Object.values(LLAMA_CPP_ASSETS)) {
    return {
      tag_name: tag,
      published_at: new Date(NOW - daysAgo * 86_400_000).toISOString(),
      assets: assets.map((name) => ({
        name: name(tag),
        browser_download_url: `https://github.com/${PIN.repo}/releases/download/${tag}/${name(tag)}`,
        digest: `sha256:${sha256(name(tag))}`
      }))
    };
  }

  it("takes the newest complete release that has been out for the cooldown", () => {
    const complete = Object.values(LLAMA_CPP_ASSETS);
    const releases = [
      release("b900", 0),
      release("b890", COOLDOWN_DAYS, complete.slice(1)),
      release("b880", COOLDOWN_DAYS),
      release("b870", COOLDOWN_DAYS + 1)
    ];
    expect(pickRelease(releases, NOW).tag_name).toBe("b880");
    expect(pickRelease(releases.slice(0, 1), NOW)).toBe(undefined);
  });

  it("waits as long as Dependabot does", () => {
    const config = readFileSync(path.join(ROOT, ".github", "dependabot.yml"), "utf8");
    const days = [...config.matchAll(/default-days: (\d+)/g)].map((match) => Number(match[1]));
    expect(new Set(days)).toEqual(new Set([COOLDOWN_DAYS]));
  });

  it("records a digest for every target or refuses", () => {
    const targets = pinnedTargets(release("b880", 3));
    expect(Object.keys(targets)).toEqual(Object.keys(LLAMA_CPP_ASSETS));
    const undigested = release("b880", 3);
    delete undigested.assets[0].digest;
    expect(() => pinnedTargets(undigested)).toThrow(/no sha256 digest/);
  });
});
