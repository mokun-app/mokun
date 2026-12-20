import path from "node:path";

import { getGlobalConfigDir } from "@mokun/core";
import { describe, expect, it } from "vitest";

import { HOST_ONLY_ENV_KEYS } from "../platform/host-only-env.js";
import {
  buildMcpChildEnv,
  buildRichPath,
  hostLauncherCacheEnv,
  resolveStdioMcpChildSpawn
} from "./mcp-child-env.js";
import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";

describe("buildMcpChildEnv", () => {
  const parent = {
    PATH: "/usr/bin",
    HOME: "/Users/test",
    OPENAI_API_KEY: "sk-secret-should-not-leak",
    AWS_SECRET_ACCESS_KEY: "also-secret",
    NODE_ENV: "production",
    NODE_OPTIONS: "--inspect",
    NODE_COMPILE_CACHE: "/host/node-compile-cache",
    MOKUN_DEBUG: "1",
    RANDOM_SECRET: "nope"
  };

  it("strips secrets from child env by default", () => {
    const env = buildMcpChildEnv(parent, { systemTmpDir: "/tmp" });
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.RANDOM_SECRET).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
    expect(env.NODE_COMPILE_CACHE).toBeUndefined();
    expect(env.HOME).toBe("/Users/test");
    expect(env.NODE_ENV).toBe("production");
    expect(env.MOKUN_DEBUG).toBe("1");
    expect(env.TMPDIR).toBe("/tmp");
    expect(env.PATH).toBeTruthy();
  });

  it("keeps product credentials out of a filtered child but not its own per-server env", () => {
    const env = buildMcpChildEnv(
      {
        ...parent,
        MOKUN_API_KEY: "fake-1",
        MOKUN_TOKEN: "fake-2",
        MOKUN_IPC_TOKEN: "fake-3",
        MOKUN_RUNTIME_TOKEN: "fake-4"
      },
      { systemTmpDir: "/tmp", perServerEnv: { MOKUN_TOKEN: "server-chosen" } }
    );
    expect(env.MOKUN_API_KEY).toBeUndefined();
    expect(env.MOKUN_IPC_TOKEN).toBeUndefined();
    expect(env.MOKUN_RUNTIME_TOKEN).toBeUndefined();
    expect(env.MOKUN_TOKEN).toBe("server-chosen");
    expect(env.MOKUN_DEBUG).toBe("1");
  });

  it("drops every host-only key", () => {
    const hostOnly = Object.fromEntries(HOST_ONLY_ENV_KEYS.map((key) => [key, "host-value"]));
    const env = buildMcpChildEnv({ ...parent, ...hostOnly }, { systemTmpDir: "/tmp" });
    for (const key of HOST_ONLY_ENV_KEYS) expect(env[key], key).toBeUndefined();
  });

  it("allows per-server env override last", () => {
    const env = buildMcpChildEnv(parent, {
      systemTmpDir: "/tmp",
      perServerEnv: { CUSTOM: "value", HOME: "/override" }
    });
    expect(env.CUSTOM).toBe("value");
    expect(env.HOME).toBe("/override");
  });
});

describe("resolveStdioMcpChildSpawn", () => {
  const parent = {
    PATH: "/usr/bin",
    HOME: "/Users/test",
    OPENAI_API_KEY: "sk-secret-should-not-leak"
  };

  it("spawns the configured command without an OS shell-sandbox wrap", () => {
    const spawn = resolveStdioMcpChildSpawn({
      command: "npx",
      args: ["-y", "@playwright/mcp@latest"],
      parentEnv: parent,
      systemTmpDir: "/tmp",
      homeDir: "/Users/test",
      workspaceRoot: "/Users/test/project"
    });
    expect(spawn.command).toBe("npx");
    expect(spawn.args).toEqual(["-y", "@playwright/mcp@latest"]);
    expect(spawn.command).not.toBe("/usr/bin/sandbox-exec");
    expect(spawn.args).not.toContain("-p");
    expect(spawn.env.OPENAI_API_KEY).toBeUndefined();
    expect(spawn.cwd).toBe("/Users/test/project");
  });

  it("never uses the workspace as cwd unless the caller passes it for a trusted server", () => {
    const spawn = resolveStdioMcpChildSpawn({
      command: "npx",
      args: ["-y", "some-mcp"],
      parentEnv: parent,
      systemTmpDir: "/tmp",
      homeDir: "/Users/test"
    });
    expect(spawn.cwd).toBe(hostSpawnCwd());
    expect(spawn.cwd).not.toBe("/Users/test/project");
  });

  it("prefers explicit cwd over workspaceRoot", () => {
    const spawn = resolveStdioMcpChildSpawn({
      command: "node",
      args: ["server.js"],
      parentEnv: parent,
      systemTmpDir: "/tmp",
      homeDir: "/Users/test",
      cwd: "/opt/mcp",
      workspaceRoot: "/Users/test/project"
    });
    expect(spawn.cwd).toBe("/opt/mcp");
  });

  it("rejects a blank command", () => {
    expect(() =>
      resolveStdioMcpChildSpawn({
        command: "  ",
        parentEnv: parent,
        systemTmpDir: "/tmp",
        homeDir: "/Users/test"
      })
    ).toThrow(/missing command/);
  });
});

describe("host launcher caches", () => {
  const parent = { PATH: "/usr/bin", HOME: "/Users/test" };
  const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: "/Users/test" });
  const spawnWith = (extra: object = {}) =>
    resolveStdioMcpChildSpawn({
      command: "npx",
      parentEnv: parent,
      systemTmpDir: "/tmp",
      homeDir: "/Users/test",
      ...extra
    });

  it("points every launcher cache under the sandbox-denied config dir", () => {
    const env = spawnWith().env;
    for (const key of [
      "npm_config_cache",
      "UV_CACHE_DIR",
      "BUN_INSTALL_CACHE_DIR",
      "DENO_DIR",
      "PIP_CACHE_DIR"
    ]) {
      expect(env[key]?.startsWith(`${configDir}${path.sep}`)).toBe(true);
    }
    expect(Object.keys(hostLauncherCacheEnv("/Users/test")).length).toBeGreaterThan(5);
  });

  it("keeps a cache the server config sets itself", () => {
    const env = spawnWith({ perServerEnv: { UV_CACHE_DIR: "/data/uv" } }).env;
    expect(env.UV_CACHE_DIR).toBe("/data/uv");
    expect(env.DENO_DIR?.startsWith(configDir)).toBe(true);
  });
});

describe("buildRichPath", () => {
  const winPath =
    "C:\\Windows\\system32;C:\\Program Files\\R\\R-4.5.1\\bin;C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps";

  it("keeps every Windows entry and adds no POSIX directories", () => {
    expect(buildRichPath(winPath, "win32", {})).toBe(winPath);
  });

  it("dedupes Windows entries by case and trailing separator", () => {
    const result = buildRichPath("C:\\Tools\\bin;c:\\tools\\BIN\\;D:\\x", "win32", {});
    expect(result).toBe("C:\\Tools\\bin;D:\\x");
  });

  it("joins the bundled tool dirs with Windows separators", () => {
    const env = { MOKUN_RESOURCES: "C:\\Mokun\\resources" };
    expect(buildRichPath("C:\\Windows", "win32", env)).toBe(
      "C:\\Windows;C:\\Mokun\\resources;C:\\Mokun\\resources\\tools\\bin"
    );
    expect(buildRichPath("C:\\Windows", "win32", { MOKUN_BUNDLED_TOOLS: "C:\\bt" })).toBe(
      "C:\\Windows;C:\\bt\\bin"
    );
  });

  it("reads the Windows `Path` spelling from a plain env object", () => {
    const env = buildMcpChildEnv(
      { Path: winPath },
      { systemTmpDir: "C:\\tmp", platform: "win32", runtimeNodeDir: "C:\\Mokun\\runtime" }
    );
    expect(env.PATH).toBe(`${winPath};C:\\Mokun\\runtime`);
  });

  it("puts the Node that runs Mokun last, after every tool folder", () => {
    const result = buildRichPath("/usr/bin", "darwin", { HOME: "/Users/demo" }, "/App/node-dir");
    const parts = result.split(":");
    expect(parts.at(-1)).toBe("/App/node-dir");
    expect(parts.indexOf("/opt/homebrew/bin")).toBeLessThan(parts.indexOf("/App/node-dir"));
  });

  it("keeps the POSIX layout", () => {
    const result = buildRichPath("/usr/bin:/custom/bin", "darwin", {
      HOME: "/Users/demo",
      MOKUN_RESOURCES: "/App/Resources"
    });
    expect(result.split(":")).toEqual([
      "/usr/bin",
      "/custom/bin",
      "/App/Resources",
      "/App/Resources/tools/bin",
      "/opt/homebrew/bin",
      "/opt/homebrew/sbin",
      "/usr/local/bin",
      "/usr/local/sbin",
      "/Users/demo/.npm-global/bin",
      "/Users/demo/.nvm/versions/node/current/bin",
      "/Users/demo/.local/share/fnm/aliases/default/bin",
      "/Users/demo/.bun/bin",
      "/Users/demo/.local/bin",
      "/Users/demo/Library/pnpm",
      "/Users/demo/.cargo/bin",
      "/bin",
      "/usr/sbin",
      "/sbin"
    ]);
  });
});
