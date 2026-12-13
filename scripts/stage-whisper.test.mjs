import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  MACOS_DEPLOYMENT_TARGET,
  whisperBuildDirName,
  whisperCmakeArgs
} from "./stage-whisper.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const TARGETS = [
  ["linux", "x64"],
  ["linux", "arm64"],
  ["win32", "x64"],
  ["win32", "arm64"],
  ["darwin", "arm64"]
];
const flag = (args, name) => args.find((arg) => arg.startsWith(`-D${name}=`))?.split("=")[1];

describe("whisperCmakeArgs", () => {
  it.each(TARGETS)("never tunes for the build host or links OpenMP (%s-%s)", (platform, arch) => {
    const args = whisperCmakeArgs(platform, arch);
    expect(flag(args, "GGML_NATIVE")).toBe("OFF");
    expect(flag(args, "GGML_OPENMP")).toBe("OFF");
    expect(flag(args, "BUILD_SHARED_LIBS")).toBe("OFF");
    expect(args.join(" ")).not.toMatch(/=native\b/);
  });

  it("pins x86-64-v3 on x86_64 regardless of ggml's SOURCE_DATE_EPOCH default", () => {
    const linux = whisperCmakeArgs("linux", "x64");
    for (const name of [
      "GGML_SSE42",
      "GGML_AVX",
      "GGML_AVX2",
      "GGML_BMI2",
      "GGML_FMA",
      "GGML_F16C"
    ])
      expect(flag(linux, name)).toBe("ON");
    expect(flag(linux, "GGML_AVX512")).toBe("OFF");
    expect(flag(linux, "GGML_AVX_VNNI")).toBe("OFF");
    expect(flag(linux, "CMAKE_MSVC_RUNTIME_LIBRARY")).toBeUndefined();
  });

  it("links the MSVC runtime statically, with the policy that makes the setting count", () => {
    const args = whisperCmakeArgs("win32", "x64");
    expect(flag(args, "CMAKE_POLICY_DEFAULT_CMP0091")).toBe("NEW");
    expect(flag(args, "CMAKE_MSVC_RUNTIME_LIBRARY")).toBe("MultiThreaded");
    expect(flag(args, "GGML_AVX2")).toBe("ON");
    // MSVC declares no FMA/F16C options — /arch:AVX2 implies them.
    expect(flag(args, "GGML_FMA")).toBeUndefined();
    expect(args).not.toContain("ClangCL");
    // Named even on an arm64 build host, where the generator would default to ARM64.
    expect(args.slice(args.indexOf("-A"), args.indexOf("-A") + 2)).toEqual(["-A", "x64"]);
  });

  it("builds Windows arm64 with clang-cl (ggml rejects MSVC for ARM)", () => {
    const args = whisperCmakeArgs("win32", "arm64");
    expect(args.slice(args.indexOf("-T"))).toEqual(["-T", "ClangCL"]);
    expect(flag(args, "GGML_AVX2")).toBeUndefined();
  });

  it("targets plain armv8-a on Linux arm64", () => {
    const args = whisperCmakeArgs("linux", "arm64");
    expect(flag(args, "GGML_CPU_ARM_ARCH")).toBe("armv8-a");
    expect(flag(args, "GGML_AVX2")).toBeUndefined();
  });

  it("keeps the macOS minimum at the app's deployment target", () => {
    const project = readFileSync(
      path.join(ROOT, "packages", "swift-gui", "Mokun.xcodeproj", "project.pbxproj"),
      "utf8"
    );
    const targets = new Set(
      [...project.matchAll(/MACOSX_DEPLOYMENT_TARGET = ([\d.]+);/g)].map((match) => match[1])
    );
    expect([...targets]).toEqual([MACOS_DEPLOYMENT_TARGET]);
    const args = whisperCmakeArgs("darwin", "arm64");
    expect(flag(args, "CMAKE_OSX_DEPLOYMENT_TARGET")).toBe(MACOS_DEPLOYMENT_TARGET);
    expect(flag(args, "GGML_CPU_ARM_ARCH")).toBeUndefined();
  });
});

describe("whisperBuildDirName", () => {
  it("is stable for the same target and flags", () => {
    const args = whisperCmakeArgs("linux", "x64");
    expect(whisperBuildDirName("linux", "x64", args)).toBe(
      whisperBuildDirName("linux", "x64", [...args])
    );
    expect(whisperBuildDirName("linux", "x64", args)).toMatch(/^build-linux-x64-[0-9a-f]{12}$/);
  });

  it("changes with any configure flag", () => {
    const args = whisperCmakeArgs("linux", "x64");
    expect(whisperBuildDirName("linux", "x64", [...args, "-DGGML_AVX512=ON"])).not.toBe(
      whisperBuildDirName("linux", "x64", args)
    );
  });

  it("separates targets that share a bind-mounted cache", () => {
    const names = TARGETS.map(([platform, arch]) =>
      whisperBuildDirName(platform, arch, whisperCmakeArgs("linux", "x64"))
    );
    expect(new Set(names).size).toBe(TARGETS.length);
  });
});

describe("Linux builder image", () => {
  it("installs cmake — release staging builds whisper-cli strictly", () => {
    const dockerfile = readFileSync(
      path.join(ROOT, "apps", "tauri-gui", "scripts", "docker", "Dockerfile.linux"),
      "utf8"
    );
    expect(dockerfile).toMatch(/^\s+cmake \\$/m);
  });
});
