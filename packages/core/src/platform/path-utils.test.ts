import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  getCompanionTokenPath,
  getGlobalConfigDir,
  getGlobalConfigDirFromEnv,
  getRuntimeRunDir,
  isPathInside,
  isPathInsideOrSame,
  stripWindowsVerbatimPrefix
} from "./path-utils.js";

describe("getGlobalConfigDir", () => {
  it("uses APPDATA on Windows when available", () => {
    const result = getGlobalConfigDir({
      platform: "win32",
      homeDir: "C:\\Users\\dev",
      appData: "C:\\Users\\dev\\AppData\\Roaming"
    });

    expect(result).toBe(path.join("C:\\Users\\dev\\AppData\\Roaming", "mokun"));
  });

  it("uses macOS Application Support path", () => {
    const result = getGlobalConfigDir({
      platform: "darwin",
      homeDir: "/Users/dev"
    });

    expect(result).toBe(path.join("/Users/dev", "Library", "Application Support", "mokun"));
  });
});

describe("getGlobalConfigDirFromEnv", () => {
  it("reads the home folder and APPDATA from the given environment", () => {
    expect(
      getGlobalConfigDirFromEnv({
        platform: "win32",
        env: { USERPROFILE: "C:\\Users\\dev", APPDATA: "C:\\Users\\dev\\Roaming" }
      })
    ).toBe(path.join("C:\\Users\\dev\\Roaming", "mokun"));
    expect(getGlobalConfigDirFromEnv({ platform: "linux", env: { HOME: "/home/dev" } })).toBe(
      path.join("/home/dev", ".config", "mokun")
    );
  });

  it("lets a caller name the home folder over the environment", () => {
    expect(
      getGlobalConfigDirFromEnv({ platform: "darwin", homeDir: "/Users/ada", env: { HOME: "/x" } })
    ).toBe(path.join("/Users/ada", "Library", "Application Support", "mokun"));
  });
});

describe("IPC secret locations", () => {
  it("keeps the runtime lease dir under ~/.mokun/run", () => {
    expect(getRuntimeRunDir("/Users/dev")).toBe(path.join("/Users/dev", ".mokun", "run"));
  });

  it("keeps the companion token in the global config dir", () => {
    expect(getCompanionTokenPath("/cfg/mokun")).toBe(path.join("/cfg/mokun", "companion-token"));
  });
});

describe("workspace path helpers", () => {
  it("detects child path containment", () => {
    expect(isPathInside("/repo", "/repo/src/index.ts")).toBe(true);
    expect(isPathInside("/repo", "/repo")).toBe(false);
    expect(isPathInside("/repo", "/outside/file.ts")).toBe(false);
    expect(isPathInside("/repo", "/repo/../etc")).toBe(false);
  });

  it("treats a name that starts with two dots as inside, not as a way out", () => {
    expect(isPathInside("/repo", "/repo/..notes/a.md")).toBe(true);
    expect(isPathInside("/repo", "/repo/..hidden")).toBe(true);
    expect(isPathInsideOrSame("/repo", "/repo")).toBe(true);
    expect(isPathInsideOrSame("/repo", "/repo/..x")).toBe(true);
    expect(isPathInsideOrSame("/repo", "/repo-sibling")).toBe(false);
    expect(isPathInsideOrSame("/repo", "/")).toBe(false);
  });
});

describe("stripWindowsVerbatimPrefix", () => {
  it("turns a verbatim disk path into its plain spelling", () => {
    expect(stripWindowsVerbatimPrefix("\\\\?\\C:\\Users\\alice\\site")).toBe(
      "C:\\Users\\alice\\site"
    );
    expect(stripWindowsVerbatimPrefix("\\\\?\\d:")).toBe("d:");
  });

  it("turns a verbatim UNC path into the plain share path", () => {
    expect(stripWindowsVerbatimPrefix("\\\\?\\UNC\\files\\team\\site")).toBe(
      "\\\\files\\team\\site"
    );
  });

  it("leaves every other spelling alone", () => {
    for (const plain of [
      "C:\\Users\\alice",
      "\\\\files\\team",
      "\\\\?\\Volume{1b2c}\\x",
      "/Users/alice/site",
      "chats/abc/artifacts/x.html",
      ""
    ]) {
      expect(stripWindowsVerbatimPrefix(plain)).toBe(plain);
    }
  });
});
