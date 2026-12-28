import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  buildSidecarManifest,
  recordedSidecarFileProblems,
  REQUIRED_SIDECAR_FILES,
  sidecarBinaryName,
  SIDECAR_RESOURCE_DIRS,
  SIDECAR_SCHEMA_VERSION,
  verifySidecarManifest
} from "./sidecar-manifest.mjs";

const RELEASE_CONFIG = fileURLToPath(
  new URL("../src-tauri/tauri.release.conf.json", import.meta.url)
);

const base = {
  appVersion: "0.1.0",
  backendPackageVersion: "0.1.0",
  protocolVersion: 1,
  buildHash: "abc123",
  commit: "deadbeef",
  target: "aarch64-apple-darwin",
  node: { version: "22.15.0", arch: "arm64" }
};

describe("buildSidecarManifest", () => {
  it("stamps the schema version and identity fields", () => {
    const manifest = buildSidecarManifest(base);
    expect(manifest.schemaVersion).toBe(SIDECAR_SCHEMA_VERSION);
    expect(manifest.buildHash).toBe("abc123");
    expect(typeof manifest.generatedAt).toBe("string");
  });
});

describe("verifySidecarManifest", () => {
  it("accepts a complete manifest", () => {
    expect(
      verifySidecarManifest(buildSidecarManifest(base), {
        protocolVersion: 1,
        target: "aarch64-apple-darwin",
        buildHash: "abc123"
      })
    ).toEqual([]);
  });

  it("fails closed on missing fields, bad protocol, and drift", () => {
    expect(verifySidecarManifest(null)).toEqual(["manifest is not an object"]);
    const missing = verifySidecarManifest({ schemaVersion: 1 });
    expect(missing.some((problem) => problem.includes("buildHash"))).toBe(true);
    expect(
      verifySidecarManifest(buildSidecarManifest({ ...base, protocolVersion: 2 }), {
        protocolVersion: 1
      }).some((problem) => problem.includes("protocol mismatch"))
    ).toBe(true);
    expect(
      verifySidecarManifest(buildSidecarManifest(base), { buildHash: "other" }).some((problem) =>
        problem.includes("buildHash")
      )
    ).toBe(true);
    expect(
      verifySidecarManifest({
        ...buildSidecarManifest(base),
        node: { version: 22, arch: "arm64" }
      }).some((problem) => problem.includes("node"))
    ).toBe(true);
  });

  it("rejects an unexpected target", () => {
    expect(
      verifySidecarManifest(buildSidecarManifest(base), { target: "x86_64-pc-windows-msvc" }).some(
        (problem) => problem.includes("target mismatch")
      )
    ).toBe(true);
  });
});

const chromium = {
  revision: "1243",
  browserVersion: "153.0.8010.12",
  executables: {
    chromium: { path: "ms-playwright/chromium-1243/chrome-linux64/chrome", sha256: "d".repeat(64) },
    "chromium-headless-shell": {
      path: "ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell",
      sha256: "e".repeat(64)
    }
  }
};

const whisper = {
  path: "tools/bin/whisper-cli",
  sha256: "b".repeat(64),
  version: "v1.9.4",
  model: { path: "runtime/models/whisper/ggml-base-q5_1.bin", sha256: "c".repeat(64) }
};

const llamaCpp = { path: "llama-cpp/llama-server", sha256: "f".repeat(64), tag: "b13656" };

describe("bundled ffmpeg in the manifest", () => {
  const ffmpeg = {
    path: "ffmpeg/ffmpeg",
    sha256: "a".repeat(64),
    version: "n8.1.3-9-g29e619e767",
    tag: "autobuild-2026-09-30-13-08"
  };
  const linux = { ...base, target: "x86_64-unknown-linux-gnu" };

  it("requires ffmpeg in Linux and Windows releases only", () => {
    const missing = (input) =>
      verifySidecarManifest(buildSidecarManifest(input)).some((problem) =>
        problem.includes("staged no ffmpeg")
      );
    expect(missing({ ...linux, release: true })).toBe(true);
    expect(missing({ ...base, target: "aarch64-pc-windows-msvc", release: true })).toBe(true);
    expect(missing({ ...base, release: true })).toBe(false);
    expect(missing({ ...linux, release: false })).toBe(false);
    expect(
      verifySidecarManifest(
        buildSidecarManifest({ ...linux, release: true, ffmpeg, whisper, chromium, llamaCpp })
      )
    ).toEqual([]);
  });

  it("rejects a malformed ffmpeg record", () => {
    expect(
      verifySidecarManifest(
        buildSidecarManifest({ ...linux, ffmpeg: { ...ffmpeg, sha256: "short" } })
      ).some((problem) => problem.includes("ffmpeg must record"))
    ).toBe(true);
  });
});

describe("bundled whisper.cpp in the manifest", () => {
  const linux = { ...base, target: "x86_64-unknown-linux-gnu" };
  const ffmpeg = { path: "ffmpeg/ffmpeg", sha256: "a".repeat(64), version: "n8", tag: "t" };
  const missing = (input) =>
    verifySidecarManifest(buildSidecarManifest(input)).some((problem) =>
      problem.includes("staged no whisper-cli")
    );

  it("requires whisper-cli in Linux and Windows releases, where it is the only speech engine", () => {
    expect(missing({ ...linux, release: true, ffmpeg })).toBe(true);
    expect(missing({ ...base, target: "x86_64-pc-windows-msvc", release: true, ffmpeg })).toBe(
      true
    );
    // macOS transcribes through the platform helper; dev staging may skip assets.
    expect(missing({ ...base, release: true })).toBe(false);
    expect(missing({ ...linux, release: false })).toBe(false);
    expect(missing({ ...linux, release: true, ffmpeg, whisper })).toBe(false);
  });

  it("rejects a malformed whisper record", () => {
    for (const bad of [
      { ...whisper, sha256: "short" },
      { ...whisper, model: undefined },
      { ...whisper, model: { ...whisper.model, sha256: 1 } }
    ]) {
      expect(
        verifySidecarManifest(buildSidecarManifest({ ...linux, whisper: bad })).some((problem) =>
          problem.includes("whisper must record")
        )
      ).toBe(true);
    }
  });
});

describe("bundled Chromium in the manifest", () => {
  const linux = { ...base, target: "x86_64-unknown-linux-gnu" };
  const missing = (input) =>
    verifySidecarManifest(buildSidecarManifest(input)).some((problem) =>
      problem.includes("staged no Chromium")
    );

  it("requires Chromium in every release and nowhere else", () => {
    expect(missing({ ...linux, release: true })).toBe(true);
    expect(missing({ ...base, target: "x86_64-pc-windows-msvc", release: true })).toBe(true);
    expect(missing({ ...base, release: true })).toBe(true);
    // A dev sidecar may skip assets: the runtime then downloads on first use.
    expect(missing({ ...linux, release: false })).toBe(false);
    expect(missing({ ...linux, release: true, chromium })).toBe(false);
  });

  it("rejects a record without both executables or their digests", () => {
    for (const bad of [
      { ...chromium, revision: 1243 },
      { ...chromium, executables: { chromium: chromium.executables.chromium } },
      {
        ...chromium,
        executables: {
          ...chromium.executables,
          chromium: { ...chromium.executables.chromium, sha256: "short" }
        }
      }
    ]) {
      expect(
        verifySidecarManifest(buildSidecarManifest({ ...linux, chromium: bad })).some((problem) =>
          problem.includes("chromium must record")
        )
      ).toBe(true);
    }
  });
});

describe("bundled llama.cpp in the manifest", () => {
  const problems = (input) =>
    verifySidecarManifest(buildSidecarManifest({ ...base, chromium, ...input }));

  it("requires the engine in every release and nowhere else", () => {
    expect(problems({ release: true })).toEqual([expect.stringContaining("staged no llama.cpp")]);
    expect(problems({ release: true, llamaCpp })).toEqual([]);
    expect(problems({ release: false })).toEqual([]);
  });

  it("rejects an incomplete record", () => {
    expect(problems({ llamaCpp: { ...llamaCpp, sha256: "short" } })).toEqual([
      "llamaCpp must record { path, sha256, tag }"
    ]);
  });
});

describe("recordedSidecarFileProblems", () => {
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

  function stagedResources() {
    const root = makeTempDirSync("mokun-sidecar-resources-");
    const files = {
      "ffmpeg/ffmpeg": "ffmpeg-bytes",
      "tools/bin/whisper-cli": "whisper-bytes",
      [llamaCpp.path]: "engine-bytes",
      "runtime/models/whisper/ggml-base-q5_1.bin": "model-bytes",
      [chromium.executables.chromium.path]: "chrome-bytes",
      [chromium.executables["chromium-headless-shell"].path]: "shell-bytes"
    };
    for (const [relative, bytes] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
      writeFileSync(path.join(root, relative), bytes);
    }
    const manifest = buildSidecarManifest({
      ...base,
      target: "x86_64-unknown-linux-gnu",
      release: true,
      ffmpeg: { path: "ffmpeg/ffmpeg", sha256: sha("ffmpeg-bytes"), version: "n8", tag: "t" },
      whisper: {
        path: "tools/bin/whisper-cli",
        sha256: sha("whisper-bytes"),
        version: "v1.9.4",
        model: { path: "runtime/models/whisper/ggml-base-q5_1.bin", sha256: sha("model-bytes") }
      },
      llamaCpp: { ...llamaCpp, sha256: sha("engine-bytes") },
      chromium: {
        ...chromium,
        executables: {
          chromium: { ...chromium.executables.chromium, sha256: sha("chrome-bytes") },
          "chromium-headless-shell": {
            ...chromium.executables["chromium-headless-shell"],
            sha256: sha("shell-bytes")
          }
        }
      }
    });
    return { root, manifest };
  }

  it("accepts recorded files that are on disk and unchanged", () => {
    const { root, manifest } = stagedResources();
    expect(verifySidecarManifest(manifest)).toEqual([]);
    expect(recordedSidecarFileProblems(manifest, root)).toEqual([]);
  });

  it("fails on a missing or replaced whisper-cli and model", () => {
    const { root, manifest } = stagedResources();
    writeFileSync(path.join(root, "tools/bin/whisper-cli"), "other");
    const problems = recordedSidecarFileProblems(
      {
        ...manifest,
        whisper: { ...manifest.whisper, model: { ...manifest.whisper.model, path: "gone.bin" } }
      },
      root
    );
    expect(problems.some((p) => p.startsWith("whisper-cli digest does not match"))).toBe(true);
    expect(problems.some((p) => p.startsWith("whisper model recorded but missing"))).toBe(true);
  });

  it("fails on a replaced Chromium executable", () => {
    const { root, manifest } = stagedResources();
    writeFileSync(path.join(root, chromium.executables["chromium-headless-shell"].path), "other");
    expect(recordedSidecarFileProblems(manifest, root)).toEqual([
      expect.stringMatching(/^chromium-headless-shell digest does not match/)
    ]);
  });
});

describe("tauri.release.conf.json", () => {
  it("installs every staged resource folder under its own name", () => {
    // A staged folder without a mapping never reaches the installers (whisper-cli in tools/ did not).
    const resources = JSON.parse(readFileSync(RELEASE_CONFIG, "utf8")).bundle.resources;
    const expected = Object.fromEntries(
      Object.values(SIDECAR_RESOURCE_DIRS).map((dir) => [`resources/${dir}`, dir])
    );
    // The tray's hicolor icon theme is committed, not staged: Linux's StatusNotifierItem reads it by IconThemePath.
    expected["icons/tray/hicolor"] = "tray-icons/hicolor";
    expect(resources).toEqual(expected);
  });

  it.skipIf(process.platform === "win32")(
    "gives both Linux packages a mokun command that starts the packaged runtime",
    () => {
      const folder = path.dirname(RELEASE_CONFIG);
      const read = (file) => JSON.parse(readFileSync(path.join(folder, file), "utf8"));
      const { linux } = read("tauri.release.conf.json").bundle;
      for (const format of [linux.deb, linux.rpm]) {
        const command = path.join(folder, format.files["/usr/bin/mokun"]);
        expect(statSync(command).mode & 0o111).not.toBe(0);
        expect(readFileSync(command, "utf8")).toContain(
          `=/usr/lib/${read("tauri.conf.json").productName}/runtime\n`
        );
      }
    }
  );
});

describe("sidecarBinaryName", () => {
  it("builds Tauri target-triple names including the Windows suffix", () => {
    expect(sidecarBinaryName("mokun-runtime", "arm64", "darwin")).toBe(
      "mokun-runtime-aarch64-apple-darwin"
    );
    expect(sidecarBinaryName("mokun-runtime", "x64", "win32")).toBe(
      "mokun-runtime-x86_64-pc-windows-msvc.exe"
    );
    expect(sidecarBinaryName("mokun-runtime", "x64", "linux")).toBe(
      "mokun-runtime-x86_64-unknown-linux-gnu"
    );
  });
});

describe("REQUIRED_SIDECAR_FILES", () => {
  it("names the knowledge index worker, whose absence only shows as a main thread that stalls again", () => {
    expect(REQUIRED_SIDECAR_FILES).toContain(
      "runtime-dist/project-knowledge/project-knowledge-worker.js"
    );
  });

  it("lists only files a build of this repo produces", () => {
    const sourceOf = (required) => {
      const [dist, ...rest] = required.split("/");
      const workspaces = {
        "host-dist": "packages/host",
        "runtime-dist": "packages/runtime",
        "tui-dist": "apps/tui"
      };
      return path.join(
        fileURLToPath(new URL(`../../../${workspaces[dist]}/src`, import.meta.url)),
        rest.join("/").replace(/\.m?js$/, ".ts")
      );
    };
    for (const required of REQUIRED_SIDECAR_FILES) {
      expect(existsSync(sourceOf(required)), required).toBe(true);
    }
  });
});
