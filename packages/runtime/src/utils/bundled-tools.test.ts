import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getBundledToolsRoot, resolveTool, toolExecEnv } from "./bundled-tools.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("toolExecEnv", () => {
  it("keeps Windows' Path key and separator, without Unix directories", () => {
    const env = toolExecEnv({ Path: "C:\\Windows\\System32;C:\\Tools", OTHER: "1" }, "win32");
    expect(env.Path?.endsWith("C:\\Windows\\System32;C:\\Tools")).toBe(true);
    expect(env.Path).not.toContain("/usr/bin");
    expect(env.Path).not.toContain(":C:");
    expect(env.PATH).toBeUndefined();
    expect(env.OTHER).toBe("1");
  });

  it("prepends the common tool directories on Unix with ':'", () => {
    const env = toolExecEnv({ PATH: "/custom/bin" }, "linux");
    expect(env.PATH?.endsWith(":/usr/bin:/bin:/custom/bin")).toBe(true);
  });
});

describe("bundled tools in an installed Tauri app", () => {
  // The installed resources root as tauri.release.conf.json lays it out:
  // runtime/ (the sidecar) beside tools/bin/ with only whisper-cli in it.
  function installedResources(tool: string): string {
    const resources = makeTempDirSync("mokun-tauri-resources-");
    mkdirSync(path.join(resources, "runtime"), { recursive: true });
    mkdirSync(path.join(resources, "tools", "bin"), { recursive: true });
    writeFileSync(path.join(resources, "tools", "bin", tool), "");
    return resources;
  }

  it.each(["whisper-cli", "whisper-cli.exe"])("resolves %s under MOKUN_RESOURCES/tools", (tool) => {
    const resources = installedResources(tool);
    vi.stubEnv("MOKUN_RESOURCES", resources);
    vi.stubEnv("MOKUN_BUNDLED_TOOLS", "");
    expect(getBundledToolsRoot()).toBe(path.join(resources, "tools"));
    expect(resolveTool(tool)).toBe(path.join(resources, "tools", "bin", tool));
  });

  it("finds a Windows tool by its plain name, as every caller spells it", () => {
    const resources = installedResources("rg.exe");
    vi.stubEnv("MOKUN_RESOURCES", resources);
    vi.stubEnv("MOKUN_BUNDLED_TOOLS", "");
    expect(resolveTool("rg", "win32")).toBe(path.join(resources, "tools", "bin", "rg.exe"));
    expect(resolveTool("rg", "linux")).toBe("rg");
  });

  it("leaves tools the installer does not ship to PATH", () => {
    vi.stubEnv("MOKUN_RESOURCES", installedResources("whisper-cli"));
    vi.stubEnv("MOKUN_BUNDLED_TOOLS", "");
    expect(resolveTool("rg")).toBe("rg");
  });

  it("finds nothing when the resources root has no tools/bin", () => {
    const resources = makeTempDirSync("mokun-tauri-resources-");
    vi.stubEnv("MOKUN_RESOURCES", resources);
    vi.stubEnv("MOKUN_BUNDLED_TOOLS", "");
    expect(getBundledToolsRoot()).toBeUndefined();
    expect(resolveTool("whisper-cli")).toBe("whisper-cli");
  });
});
