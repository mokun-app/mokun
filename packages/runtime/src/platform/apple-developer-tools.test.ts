import { describe, expect, it } from "vitest";

import {
  findAppleDeveloperTool,
  isAppleToolStandIn,
  type AppleToolProbe
} from "./apple-developer-tools.js";

const XCODE = "/Applications/Xcode.app/Contents/Developer";
const CLT = "/Library/Developer/CommandLineTools";

function probe(files: readonly string[], overrides: Partial<AppleToolProbe> = {}): AppleToolProbe {
  return {
    platform: "darwin",
    developerDir: undefined,
    isExecutable: (filePath) => files.includes(filePath),
    fileIdentity: () => null,
    realPath: () => null,
    ...overrides
  };
}

describe("findAppleDeveloperTool", () => {
  it("finds a toolchain program and one beside it", () => {
    const clangd = `${XCODE}/Toolchains/XcodeDefault.xctoolchain/usr/bin/clangd`;
    const lldb = `${XCODE}/usr/bin/lldb-dap`;
    const files = probe([clangd, lldb]);
    expect(findAppleDeveloperTool("clangd", files)).toBe(clangd);
    expect(findAppleDeveloperTool("lldb-dap", files)).toBe(lldb);
    expect(findAppleDeveloperTool("gopls", files)).toBeNull();
  });

  it("takes the selected developer folder before the default ones", () => {
    const beta = "/Applications/Xcode-next.app/Contents/Developer";
    const files = probe([`${beta}/usr/bin/lldb-dap`, `${CLT}/usr/bin/lldb-dap`], {
      realPath: () => beta
    });
    expect(findAppleDeveloperTool("lldb-dap", files)).toBe(`${beta}/usr/bin/lldb-dap`);
  });

  it("falls back to an installed one when the selected folder is gone", () => {
    const files = probe([`${CLT}/usr/bin/clangd`], { developerDir: "/Applications/Gone.app" });
    expect(findAppleDeveloperTool("clangd", files)).toBe(`${CLT}/usr/bin/clangd`);
  });

  it("answers only on macOS", () => {
    const files = probe([`${CLT}/usr/bin/clangd`], { platform: "linux" });
    expect(findAppleDeveloperTool("clangd", files)).toBeNull();
  });
});

describe("isAppleToolStandIn", () => {
  const identities: Record<string, string> = {
    "/usr/bin/git": "1:7",
    "/usr/bin/clangd": "1:7",
    "/usr/bin/ruby": "1:9"
  };
  const files = probe([], { fileIdentity: (filePath) => identities[filePath] ?? null });

  it("tells the shared stand-in from a real program", () => {
    expect(isAppleToolStandIn("/usr/bin/clangd", files)).toBe(true);
    expect(isAppleToolStandIn("/usr/bin/ruby", files)).toBe(false);
    expect(isAppleToolStandIn("/opt/homebrew/bin/clangd", files)).toBe(false);
  });

  it("knows none on other systems", () => {
    expect(isAppleToolStandIn("/usr/bin/clangd", { ...files, platform: "linux" })).toBe(false);
  });
});
