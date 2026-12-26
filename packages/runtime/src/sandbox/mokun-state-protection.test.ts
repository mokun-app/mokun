import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getGlobalConfigDir } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalizeSandboxPath, resolveMokunStateProtection } from "./cache-paths.js";
import {
  checkpointStorePath,
  commandNamesProjectConsentFiles,
  projectConsentPaths
} from "./project-protected-paths.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import { setShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import { buildWindowsSandboxArgv } from "./windows-sandbox.js";
import { setWindowsSandboxModulesForTest } from "./windows-sandbox-session.js";
import { prepareWindowsSandboxSession } from "./windows-sandbox-session.js";
import { type WindowsSandboxModules } from "./windows-sandbox-library.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** A fake home with a config dir (state files + skill state) and a project workspace. */
function seedHome() {
  const home = canonicalizeSandboxPath(makeTempDirSync("mokun-state-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
  const skillState = path.join(configDir, "skill-state");
  fs.mkdirSync(skillState, { recursive: true });
  fs.writeFileSync(path.join(configDir, "hooks.json"), "{}");
  fs.writeFileSync(path.join(configDir, "permissions.json"), "{}");
  fs.mkdirSync(path.join(home, ".mokun"), { recursive: true });
  fs.writeFileSync(path.join(home, ".mokun", "memory.db"), "");
  const project = path.join(home, "proj");
  fs.mkdirSync(path.join(project, ".mokun", "checkpoints", "run1"), { recursive: true });
  return { home, configDir, skillState, project };
}

describe("resolveMokunStateProtection", () => {
  it("protects the config dir and ~/.mokun, and names the write roots inside them", () => {
    const { home, configDir, skillState, project } = seedHome();
    const state = resolveMokunStateProtection([home, skillState, project]);
    expect(state.directories).toEqual(
      expect.arrayContaining([configDir, path.join(home, ".mokun")])
    );
    expect(state.writableInside).toEqual([skillState]);
  });

  it("holds the same for a fictional Linux and Windows home", () => {
    expect(
      resolveMokunStateProtection([], { homeDir: "/home/me", platform: "linux" }).directories
    ).toEqual(expect.arrayContaining(["/home/me/.config/mokun", "/home/me/.mokun"]));
    expect(
      resolveMokunStateProtection([], {
        homeDir: "/home/me",
        platform: "win32",
        appData: "/appdata"
      }).directories
    ).toContain(path.resolve("/appdata/mokun"));
  });
});

describe("canonicalizeSandboxPath", () => {
  it("resolves the existing ancestor of a path that does not exist yet", () => {
    const real = makeTempDirSync("mokun-canon-");
    const link = path.join(makeTempDirSync("mokun-canon-link-"), "link");
    fs.symlinkSync(real, link);
    expect(canonicalizeSandboxPath(path.join(link, "later", "file.json"))).toBe(
      path.join(fs.realpathSync(real), "later", "file.json")
    );
  });
});

describe("Seatbelt profile", () => {
  it("denies writes to the config dir, keeps skill state writable and protects the rewind store", () => {
    const { home, configDir, skillState, project } = seedHome();
    const profile = buildSeatbeltProfile({
      workspaceRoot: home,
      fullNetwork: false,
      extraWritablePaths: [skillState]
    });
    const deny = `(deny file-write* (subpath "${configDir}"))`;
    const allow = `(allow file-write* (subpath "${skillState}"))`;
    expect(profile).toContain(deny);
    expect(profile).toContain(`(deny file-write* (subpath "${path.join(home, ".mokun")}"))`);
    // Last match wins: the skill-state allow must come after the config deny.
    expect(profile.lastIndexOf(allow)).toBeGreaterThan(profile.indexOf(deny));

    const projectProfile = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    const { harnessDir, store } = checkpointStorePath(project);
    expect(projectProfile).toContain(`(deny file-write* (subpath "${store}"))`);
    expect(projectProfile).toContain(`(deny file-write-unlink (literal "${harnessDir}"))`);
    expect(projectProfile).not.toContain(`(deny file-write* (subpath "${harnessDir}"))`);
  });

  it("denies the store before it exists and leaves a missing .mokun renamable", () => {
    const { project } = seedHome();
    const bare = path.join(project, "bare");
    fs.mkdirSync(bare);
    const { harnessDir, store } = checkpointStorePath(bare);
    const profile = buildSeatbeltProfile({ workspaceRoot: bare, fullNetwork: false });
    expect(profile).toContain(`(deny file-write* (subpath "${store}"))`);
    expect(profile).not.toContain(`(deny file-write-unlink (literal "${harnessDir}"))`);
  });
});

describe("agent definition folders", () => {
  it("are denied in the Seatbelt profile before they exist, with unlink denied on an existing parent", () => {
    const { project } = seedHome();
    const bare = path.join(project, "bare");
    fs.mkdirSync(path.join(bare, ".claude"), { recursive: true });
    const { dirs } = projectConsentPaths(bare);
    const agentDirs = dirs.filter((dir) => dir.endsWith("agents"));
    const profile = buildSeatbeltProfile({ workspaceRoot: bare, fullNetwork: false });
    for (const dir of dirs) expect(profile).toContain(`(deny file-write* (subpath "${dir}"))`);
    expect(profile).toContain(
      `(deny file-write-unlink (literal "${path.dirname(agentDirs[1]!)}"))`
    );
    expect(profile).not.toContain(
      `(deny file-write-unlink (literal "${path.dirname(agentDirs[0]!)}"))`
    );
  });

  it("are bound read-only by bwrap when they exist", async () => {
    const { project } = seedHome();
    const existing = projectConsentPaths(project).dirs[0]!;
    fs.mkdirSync(existing, { recursive: true });
    const bin = makeTempDirSync("mokun-agentdefs-bwrap-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { argv } = buildBwrapArgv({ workspaceRoot: project, fullNetwork: false }, ["/bin/sh"]);
    expect(argv.some((arg, i) => arg === "--ro-bind" && argv[i + 1] === existing)).toBe(true);
  });

  it("refuse a command that names them when no sandbox encloses it (fail closed)", () => {
    const { project } = seedHome();
    setShellSandboxRuntimeConfig({ mode: "off" });
    const plan = (command: string, escalate = false) =>
      resolveShellSpawnPlan({
        command,
        workspaceRoot: project,
        env: {},
        wrapCommand: (cmd) => cmd,
        transport: "pipe",
        escalate
      });
    try {
      expect(() => plan("echo x > .mokun/agents/a.md")).toThrow(/names a file Mokun trusts/);
      expect(() => plan("cp x .CLAUDE\\agents\\a.md")).toThrow(/names a file Mokun trusts/);
      expect(plan("ls src").sandboxed).toBe(false);
      expect(plan("echo x > .mokun/agents/a.md", true).sandboxed).toBe(false);
    } finally {
      setShellSandboxRuntimeConfig({ mode: "prefer" });
    }
  });

  it("are matched in a command text by separator and case", () => {
    expect(commandNamesProjectConsentFiles("rm -rf ./.mokun//agents")).toBe(true);
    expect(commandNamesProjectConsentFiles("cat .mokun/checkpoints/x")).toBe(false);
  });
});

describe("bwrap argv", () => {
  it("binds the config dir and the rewind store read-only, skill state writable after it", async () => {
    const { home, configDir, skillState, project } = seedHome();
    const bin = makeTempDirSync("mokun-state-bwrap-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { argv } = buildBwrapArgv(
      { workspaceRoot: home, fullNetwork: false, extraWritablePaths: [skillState] },
      ["/bin/sh"]
    );
    const masked = (dir: string) =>
      argv.findIndex((arg, i) => arg === "--tmpfs" && argv[i + 1] === dir);
    const mask = masked(configDir);
    expect(mask).toBeGreaterThan(-1);
    expect(masked(path.join(home, ".mokun"))).toBeGreaterThan(-1);
    expect(argv[argv.indexOf("--remount-ro", mask) + 1]).toBe(configDir);
    const rebinds = argv.flatMap((arg, i) =>
      arg === "--bind" && argv[i + 1] === skillState ? [i] : []
    );
    expect(Math.max(...rebinds)).toBeGreaterThan(mask);

    const projectArgv = buildBwrapArgv({ workspaceRoot: project, fullNetwork: false }, [
      "/bin/sh"
    ]).argv;
    const { store } = checkpointStorePath(project);
    expect(projectArgv.some((arg, i) => arg === "--ro-bind" && projectArgv[i + 1] === store)).toBe(
      true
    );
  });
});

describe("Windows deny ACEs", () => {
  it("denies the config entries that are not a write root, the rewind store and home startup files", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { home, configDir, skillState, project } = seedHome();
    const startup = path.join(home, ".zshrc");
    fs.writeFileSync(startup, "");
    const wrap = vi.fn((_params: Record<string, unknown>) => ({ argv: ["srt-win.exe"], env: {} }));
    setWindowsSandboxModulesForTest({
      srt: {
        SandboxManager: {
          initialize: vi.fn(async () => undefined),
          getProxyPort: () => 1,
          getSocksProxyPort: () => 2,
          getProxyAuthToken: () => "t"
        },
        getWindowsSandboxUserStatusAsync: vi.fn(async () => ({ sid: "S-1-5-21-1" })),
        expandWindowsFsPaths: (paths: readonly string[]) => [...paths],
        parseWindowsBinShell: (shell: string) => ({ exe: shell, args: ["-c"] })
      },
      wrapCommandWithSandboxWindows: wrap,
      grantKept: vi.fn(async () => undefined),
      grantKeptSync: vi.fn()
    } as unknown as WindowsSandboxModules);
    const profile = {
      workspaceRoot: home,
      fullNetwork: false,
      extraWritablePaths: [skillState]
    };
    await prepareWindowsSandboxSession(profile);
    buildWindowsSandboxArgv(profile, "echo", "C:\\Git\\bin\\bash.exe");
    const denied = (wrap.mock.calls[0]?.[0] as { denyWrite: string[] }).denyWrite;
    expect(denied).toEqual(
      expect.arrayContaining([
        path.join(configDir, "hooks.json"),
        path.join(configDir, "permissions.json"),
        startup
      ])
    );
    expect(denied).not.toContain(skillState);
    expect(denied).not.toContain(configDir);

    buildWindowsSandboxArgv(
      { workspaceRoot: project, fullNetwork: false },
      "echo",
      "C:\\Git\\bin\\bash.exe"
    );
    const projectDenied = (wrap.mock.calls[1]?.[0] as { denyWrite: string[] }).denyWrite;
    expect(projectDenied).toContain(checkpointStorePath(project).store);
  });
});
