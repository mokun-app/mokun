import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  assertSherpaNativePackage,
  isForeignNativeDir,
  nativeArchTokens,
  nodeBinaryName,
  pruneForeignNativeBinaries,
  sherpaNativePackageName,
  stageBackendBundle,
  targetTriple
} from "./stage-backend-bundle.mjs";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("nodeBinaryName", () => {
  it("uses the .exe suffix on Windows only", () => {
    expect(nodeBinaryName("win32")).toBe("node.exe");
    expect(nodeBinaryName("linux")).toBe("node");
    expect(nodeBinaryName("darwin")).toBe("node");
  });
});

describe("targetTriple", () => {
  it("maps platform/arch to the Tauri triple", () => {
    expect(targetTriple("win32", "x64")).toBe("x86_64-pc-windows-msvc");
    expect(targetTriple("linux", "x64")).toBe("x86_64-unknown-linux-gnu");
    expect(targetTriple("darwin", "arm64")).toBe("aarch64-apple-darwin");
    expect(targetTriple("linux", "arm64")).toBe("aarch64-unknown-linux-gnu");
  });
});

describe("nativeArchTokens", () => {
  it("includes the common aliases for each CPU", () => {
    expect(nativeArchTokens("x64")).toEqual(["x64", "x86_64", "amd64"]);
    expect(nativeArchTokens("arm64")).toEqual(["arm64", "aarch64"]);
  });
});

describe("isForeignNativeDir", () => {
  it("keeps the target platform/arch and prunes the rest", () => {
    expect(isForeignNativeDir("linux-x64", "linux", "x64")).toBe(false);
    expect(isForeignNativeDir("linux", "linux", "x64")).toBe(false);
    expect(isForeignNativeDir("linux-arm64", "linux", "x64")).toBe(true);
    expect(isForeignNativeDir("linux-x64", "linux", "arm64")).toBe(true);
    expect(isForeignNativeDir("darwin-arm64", "linux", "x64")).toBe(true);
    expect(isForeignNativeDir("win32-x64", "linux", "x64")).toBe(true);
  });

  it("treats musl as foreign on a glibc Linux target", () => {
    expect(isForeignNativeDir("linuxmusl-x64", "linux", "x64")).toBe(true);
  });

  it("ignores non-native directory names", () => {
    expect(isForeignNativeDir("prebuilds", "linux", "x64")).toBe(false);
    expect(isForeignNativeDir("src", "linux", "x64")).toBe(false);
  });
});

describe("pruneForeignNativeBinaries", () => {
  it("removes other-arch payloads from prebuilds and onnxruntime layouts", () => {
    const root = makeTempDirSync("mokun-prune-test-");
    const nodeModules = path.join(root, "node_modules");
    const dirs = [
      "bare-fs/prebuilds/linux-x64",
      "bare-fs/prebuilds/linux-arm64",
      "bare-fs/prebuilds/darwin-x64",
      "onnxruntime-node/bin/napi-v6/linux/x64",
      "onnxruntime-node/bin/napi-v6/linux/arm64",
      "onnxruntime-node/bin/napi-v6/darwin/arm64",
      "onnxruntime-node/bin/napi-v6/win32/x64"
    ];
    try {
      for (const rel of dirs) mkdirSync(path.join(nodeModules, rel), { recursive: true });
      const onnxX64 = path.join(nodeModules, "onnxruntime-node/bin/napi-v6/linux/x64");
      for (const file of [
        "onnxruntime_binding.node",
        "libonnxruntime.so.1",
        "libonnxruntime_providers_cuda.so",
        "libonnxruntime_providers_tensorrt.so"
      ]) {
        writeFileSync(path.join(onnxX64, file), "");
      }
      pruneForeignNativeBinaries(nodeModules, "linux", "x64", () => {});
      expect(existsSync(path.join(nodeModules, "bare-fs/prebuilds/linux-x64"))).toBe(true);
      expect(existsSync(path.join(nodeModules, "bare-fs/prebuilds/linux-arm64"))).toBe(false);
      expect(existsSync(path.join(nodeModules, "bare-fs/prebuilds/darwin-x64"))).toBe(false);
      expect(existsSync(path.join(nodeModules, "onnxruntime-node/bin/napi-v6/linux/x64"))).toBe(
        true
      );
      expect(existsSync(path.join(onnxX64, "onnxruntime_binding.node"))).toBe(true);
      expect(existsSync(path.join(onnxX64, "libonnxruntime_providers_cuda.so"))).toBe(false);
      expect(existsSync(path.join(onnxX64, "libonnxruntime_providers_tensorrt.so"))).toBe(false);
      expect(existsSync(path.join(nodeModules, "onnxruntime-node/bin/napi-v6/linux/arm64"))).toBe(
        false
      );
      expect(existsSync(path.join(nodeModules, "onnxruntime-node/bin/napi-v6/darwin/arm64"))).toBe(
        false
      );
      expect(existsSync(path.join(nodeModules, "onnxruntime-node/bin/napi-v6/win32/x64"))).toBe(
        false
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("sherpa-onnx native packages", () => {
  const packages = [
    "sherpa-onnx-node",
    "sherpa-onnx-darwin-arm64",
    "sherpa-onnx-darwin-x64",
    "sherpa-onnx-linux-x64",
    "sherpa-onnx-linux-arm64",
    "sherpa-onnx-win-x64",
    "sherpa-onnx-win-arm64"
  ];

  it("names the target's package like the registry does", () => {
    expect(sherpaNativePackageName("win32", "x64")).toBe("sherpa-onnx-win-x64");
    expect(sherpaNativePackageName("darwin", "arm64")).toBe("sherpa-onnx-darwin-arm64");
  });

  it.each([
    ["darwin", "arm64"],
    ["win32", "arm64"],
    ["linux", "x64"]
  ])("keeps only the %s-%s package", (platform, arch) => {
    const root = makeTempDirSync("mokun-sherpa-prune-");
    const nodeModules = path.join(root, "node_modules");
    try {
      for (const name of packages) mkdirSync(path.join(nodeModules, name), { recursive: true });
      pruneForeignNativeBinaries(nodeModules, platform, arch, () => {});
      const left = packages.filter((name) => existsSync(path.join(nodeModules, name)));
      expect(left).toEqual(["sherpa-onnx-node", sherpaNativePackageName(platform, arch)]);
      expect(() => assertSherpaNativePackage(nodeModules, platform, arch)).not.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails closed when the engine is bundled without its native package, passes without the engine", () => {
    const root = makeTempDirSync("mokun-sherpa-assert-");
    const nodeModules = path.join(root, "node_modules");
    try {
      mkdirSync(nodeModules, { recursive: true });
      expect(() => assertSherpaNativePackage(nodeModules, "linux", "x64")).not.toThrow();
      mkdirSync(path.join(nodeModules, "sherpa-onnx-node"));
      expect(() => assertSherpaNativePackage(nodeModules, "linux", "x64")).toThrow(
        /sherpa-onnx-linux-x64 is missing/
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function fakeRepo() {
  const root = makeTempDirSync("mokun-stage-test-");
  for (const [rel, file] of [
    ["packages/host/dist", "bin.js"],
    ["packages/runtime/dist", "index.js"],
    ["packages/core/dist", "index.js"]
  ]) {
    mkdirSync(path.join(root, rel), { recursive: true });
    writeFileSync(path.join(root, rel, file), "// built\n");
  }
  // Stands in for the real build (scripts/tui-standalone.test.mjs runs that one).
  mkdirSync(path.join(root, "apps/tui"), { recursive: true });
  writeFileSync(
    path.join(root, "apps/tui/build.mjs"),
    `import { mkdirSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const out = args[args.indexOf("--standalone") + 1];
mkdirSync(out, { recursive: true });
writeFileSync(out + "/main.mjs", args.slice(2).join(" "));
`
  );
  const node = path.join(root, "fake-node");
  writeFileSync(node, '#!/bin/sh\nexec node "$@"\n', { mode: 0o755 });
  return { root, node, dest: path.join(root, "out", "runtime") };
}

describe("stageBackendBundle", () => {
  it("fails closed when the repo has not been built", () => {
    const root = makeTempDirSync("mokun-stage-missing-");
    try {
      expect(() =>
        stageBackendBundle({ root, dest: path.join(root, "dest"), skipInstall: true })
      ).toThrow(/missing built output/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("stages dist outputs and a target-native node without installing deps", () => {
    const { root, node, dest } = fakeRepo();
    try {
      const summary = stageBackendBundle({
        root,
        dest,
        nodeExecutable: node,
        skipInstall: true,
        log: () => {}
      });
      expect(summary.dist).toEqual(["host-dist", "runtime-dist", "core-dist"]);
      expect(summary.nodeModules).toBe(false);
      expect(existsSync(path.join(dest, "host-dist/bin.js"))).toBe(true);
      expect(existsSync(path.join(dest, "runtime-dist/index.js"))).toBe(true);
      expect(existsSync(path.join(dest, nodeBinaryName(process.platform)))).toBe(true);
      expect(existsSync(path.join(dest, "node_modules"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("ships the donsetch pin beside the runtime, where the runtime looks it up", () => {
    const { root, node, dest } = fakeRepo();
    try {
      mkdirSync(path.join(root, "scripts"), { recursive: true });
      writeFileSync(path.join(root, "scripts/donsetch-pin.json"), '{"tag":"v0.0.1"}\n');
      stageBackendBundle({ root, dest, nodeExecutable: node, skipInstall: true, log: () => {} });
      expect(readFileSync(path.join(dest, "donsetch-pin.json"), "utf8")).toBe('{"tag":"v0.0.1"}\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("stages the terminal client beside host-dist for the target platform", () => {
    const { root, node, dest } = fakeRepo();
    stageBackendBundle({
      root,
      dest,
      platform: "linux",
      arch: "arm64",
      nodeExecutable: node,
      skipInstall: true,
      log: () => {}
    });
    expect(readFileSync(path.join(dest, "tui-dist/main.mjs"), "utf8")).toBe(
      "--platform linux --arch arm64"
    );
  });

  it("fails when the terminal client does not build", () => {
    const { root, node, dest } = fakeRepo();
    writeFileSync(path.join(root, "apps/tui/build.mjs"), "process.exit(3);\n");
    expect(() =>
      stageBackendBundle({ root, dest, nodeExecutable: node, skipInstall: true, log: () => {} })
    ).toThrow(/Command failed/);
  });
});
