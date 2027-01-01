import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCompanionTokenPath, getGlobalConfigDir } from "@mokun/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSeatbeltProfile, escapeSeatbeltPath } from "./profile-generator.js";
import { PACKAGE_REGISTRY_HOSTS } from "./network-policy.js";
import {
  canonicalizeSandboxPath,
  ensureSandboxSocketDir,
  resolveSandboxSecretDenyPaths,
  sandboxSocketDirFor,
  systemSpelledTempPath,
  resolveToolchainCachePaths,
  withSandboxTempOf
} from "./cache-paths.js";
import {
  applyShellSandboxSettings,
  getShellSandboxRuntimeConfig,
  isOsSandboxHelperAvailable,
  isInUserDataArea,
  isOsShellSandboxActive,
  isSandboxExecAvailable,
  resetShellSandboxRuntimeConfig,
  resolveAgentShellExecutable,
  resolveShellSpawnPlan,
  setShellSandboxRuntimeConfig
} from "./index.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { posixShellCommandArgv } from "./agent-shell-path.js";
import { getSkillStateRoot } from "../utils/skill-paths.js";
import { prepareWindowsSandboxSession } from "./windows-sandbox-session.js";
import { setWindowsSandboxModulesForTest } from "./windows-sandbox-session.js";
import { type WindowsSandboxModules } from "./windows-sandbox-library.js";

describe("buildSeatbeltProfile", () => {
  it("scopes signals to the sandbox so a command cannot kill unrelated processes", () => {
    const profile = buildSeatbeltProfile({ workspaceRoot: "/ws", fullNetwork: false });
    expect(profile).toContain("(allow signal (target same-sandbox))");
    expect(profile).not.toContain("(allow signal)");
  });

  it("denies writes to shell startup files when the workspace is the home folder", () => {
    const home = fs.realpathSync(os.homedir());
    const profile = buildSeatbeltProfile({ workspaceRoot: home, fullNetwork: false });
    const allow = profile.indexOf(`(allow file-write* (subpath ${escapeSeatbeltPath(home)}))`);
    const deny = profile.indexOf(
      `(deny file-write* (subpath ${escapeSeatbeltPath(path.join(home, ".zshrc"))}))`
    );
    expect(allow).toBeGreaterThan(-1);
    expect(deny).toBeGreaterThan(allow);
  });

  it("grants file watching and the account lookup over mach, so app launches stay escalations", () => {
    const profile = buildSeatbeltProfile({ workspaceRoot: "/ws", fullNetwork: false });
    const lookups = profile.match(/\(allow mach-lookup[^)]*\)\)/g) ?? [];
    expect(lookups).toEqual([
      '(allow mach-lookup (global-name "com.apple.FSEvents"))',
      '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))'
    ]);
    expect(profile).not.toContain("launchservices");
  });

  it("includes workspace, temp, devices, and admits only loopback outbound when offline", () => {
    const profile = buildSeatbeltProfile({
      workspaceRoot: "/Users/me/project",
      fullNetwork: false,
      extraWritablePaths: ["/Users/me/Library/Application Support/mokun/skill-state"]
    });
    expect(profile).toContain("(deny default)");
    expect(profile).toContain('(subpath "/Users/me/project")');
    expect(profile).toContain(
      '(subpath "/Users/me/Library/Application Support/mokun/skill-state")'
    );
    expect(profile).toContain('(literal "/dev/null")');
    expect(profile).toContain('(allow network-outbound (remote ip "localhost:*"))');
    expect(profile).not.toContain("(allow network-outbound)");
  });

  it("keeps loopback outbound open minus the denied ports, with the proxy port never denied", () => {
    const base = { workspaceRoot: "/ws", fullNetwork: false };
    const profile = buildSeatbeltProfile({
      ...base,
      registryProxyPort: 1080,
      protectedLoopbackPorts: [51234]
    });
    const allowAll = profile.indexOf('(allow network-outbound (remote ip "localhost:*"))');
    expect(allowAll).toBeGreaterThan(-1);
    // Last match wins: every deny sits after the broad allow.
    for (const port of [2375, 2376, 9050, 9051, 51234]) {
      const deny = profile.indexOf(
        `(deny network-outbound (remote ip "localhost:${port}") (with no-log))`
      );
      expect(deny, `deny ${port}`).toBeGreaterThan(allowAll);
    }
    // 1080 is a SOCKS port, but it is the registry proxy here.
    expect(profile).not.toContain('"localhost:1080"');
    expect(profile).not.toContain("(allow network-outbound)");
  });

  it("leaves local databases, caches and dev-server ports open", () => {
    const profile = buildSeatbeltProfile({ workspaceRoot: "/ws", fullNetwork: false });
    for (const port of [5432, 3306, 6379, 27017, 5984, 9200, 11211, 1234, 11434, 8888]) {
      expect(profile, `port ${port}`).not.toContain(`"localhost:${port}"`);
    }
  });

  it("denies the SOCKS/Tor proxies always and the Docker TCP API unless Docker access is on", () => {
    const base = { workspaceRoot: "/ws", fullNetwork: false };
    const closed = buildSeatbeltProfile(base);
    const opted = buildSeatbeltProfile({ ...base, dockerAccess: true });
    for (const port of [1080, 9050, 9051]) {
      for (const profile of [closed, opted]) expect(profile).toContain(`"localhost:${port}"`);
    }
    for (const port of [2375, 2376]) {
      expect(closed).toContain(`"localhost:${port}"`);
      expect(opted).not.toContain(`"localhost:${port}"`);
    }
  });

  it("omits workspace writes when workspaceWritable is false", () => {
    const profile = buildSeatbeltProfile({
      workspaceRoot: "/Users/me/project",
      fullNetwork: false,
      workspaceWritable: false
    });
    expect(profile).not.toContain('(allow file-write* (subpath "/Users/me/project"))');
    expect(profile).toContain("(allow file-write* (subpath");
  });

  it("allows full network when configured", () => {
    const profile = buildSeatbeltProfile({
      workspaceRoot: "/Users/me/project",
      fullNetwork: true
    });
    expect(profile).toContain("(allow network-outbound)");
    expect(PACKAGE_REGISTRY_HOSTS.length).toBeGreaterThan(5);
  });

  it("lets local servers listen only when configured, without opening outbound", () => {
    const base = { workspaceRoot: "/Users/me/project", fullNetwork: false };
    const withServers = buildSeatbeltProfile({ ...base, localServers: true });
    expect(withServers).toContain('(allow network-bind (local ip "localhost:*"))');
    expect(withServers).toContain('(allow network-inbound (local ip "localhost:*"))');
    expect(withServers).not.toContain("(allow network-outbound)");
    // Without a socket dir the project tree is the only unix-socket root (its own
    // servers' sockets), never the shared temp roots.
    const workspaceSocket = '(local unix-socket (subpath "/Users/me/project"))';
    expect(withServers).toContain(`(allow network-bind ${workspaceSocket})`);
    expect(withServers).not.toMatch(/unix-socket \(subpath "\/private\/(tmp|var\/folders)"\)/);
    expect(
      buildSeatbeltProfile({ ...base, localServers: true, workspaceWritable: false })
    ).not.toContain("unix-socket");
    const withSocketDir = buildSeatbeltProfile({
      ...base,
      localServers: true,
      unixSocketDir: "/private/var/folders/xx/yy/T/cdq-0123456789"
    });
    expect(withSocketDir).toContain(
      '(allow network-bind (local unix-socket (subpath "/private/var/folders/xx/yy/T/cdq-0123456789")))'
    );
    expect(withSocketDir).toContain(
      '(allow network-outbound (remote unix-socket (subpath "/private/var/folders/xx/yy/T/cdq-0123456789")))'
    );
    expect(withSocketDir).not.toMatch(/unix-socket \(subpath "\/private\/var\/folders"\)/);
    expect(buildSeatbeltProfile({ ...base, unixSocketDir: "/private/tmp/cdq-x" })).not.toContain(
      "unix-socket"
    );
    expect(buildSeatbeltProfile(base)).not.toContain("network-bind");
    expect(buildSeatbeltProfile(base)).not.toContain("unix-socket");
  });

  it("gates the Docker socket and auth config behind dockerAccess", () => {
    withSecretHome(({ home }) => {
      const base = { workspaceRoot: home, fullNetwork: false };
      const configPath = path.join(home, ".docker", "config.json");
      const configDeny = `(deny file-read* file-read-data file-write* (literal ${escapeSeatbeltPath(configPath)}))`;
      const withDocker = buildSeatbeltProfile({ ...base, dockerAccess: true });
      // The socket filter must name the resolved target (symlink into ~/.docker/run).
      expect(withDocker).toContain(
        '(allow network-outbound (remote unix-socket (regex "^/private/var/run/docker\\.sock$")))'
      );
      expect(withDocker).toContain(
        '(allow network-outbound (remote unix-socket (regex "^/Users/[^/]+/\\.docker/run/docker\\.sock$")))'
      );
      // Readable under read confinement; the secret deny for the file is lifted.
      expect(withDocker).toContain(
        `(allow file-read* file-read-data (literal ${escapeSeatbeltPath(configPath)}))`
      );
      expect(withDocker).not.toContain("config\\.json");
      expect(withDocker).not.toContain(configDeny);

      const plain = buildSeatbeltProfile(base);
      expect(plain).not.toContain("docker.sock");
      expect(plain).toContain(configDeny);
    });
  });

  it("admits exactly the resolved daemon sockets of OrbStack, Colima and the like", () => {
    const orb = "/Users/me/.orbstack/run/docker.sock";
    const colima = "/Users/me/.colima/default/docker.sock";
    const profile = buildSeatbeltProfile({
      workspaceRoot: "/ws",
      fullNetwork: false,
      dockerAccess: true,
      dockerSocketPaths: [orb, colima]
    });
    for (const socket of [orb, colima]) {
      expect(profile).toContain(
        `(allow network-outbound (remote unix-socket (literal ${escapeSeatbeltPath(socket)})))`
      );
    }
    const withoutOptIn = buildSeatbeltProfile({
      workspaceRoot: "/ws",
      fullNetwork: false,
      dockerSocketPaths: [orb]
    });
    expect(withoutOptIn).not.toContain(".orbstack/run");
  });

  it("escapes quotes in paths", () => {
    expect(escapeSeatbeltPath('/tmp/a"b')).toBe('"/tmp/a\\"b"');
  });
});

describe("isInUserDataArea", () => {
  it("counts a path in the platform's user-data areas, never a system tree", () => {
    if (process.platform === "win32") return;
    const home = process.platform === "darwin" ? "/Users/me/venv" : "/home/me/venv";
    expect(isInUserDataArea(home)).toBe(true);
    expect(isInUserDataArea("/usr")).toBe(false);
    expect(isInUserDataArea("/usr/lib/python3")).toBe(false);
    expect(isInUserDataArea(`${home.split("/").slice(0, 2).join("/")}x/venv`)).toBe(false);
  });
});

describe("resolveShellSpawnPlan", () => {
  afterEach(() => {
    resetShellSandboxRuntimeConfig();
  });

  it("passthrough when mode is off", () => {
    setShellSandboxRuntimeConfig({ mode: "off", fullNetwork: false });
    const plan = resolveShellSpawnPlan({
      command: "echo hi",
      workspaceRoot: "/tmp/ws",
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe"
    });
    expect(plan.sandboxed).toBe(false);
    expect(plan.containment).toBeUndefined();
    const shell = resolveAgentShellExecutable();
    expect(plan.argv[0]).toBe(shell);
    expect(plan.argv).toEqual(posixShellCommandArgv(shell, "echo hi"));
  });

  it("wraps with sandbox-exec on darwin when available", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const plan = resolveShellSpawnPlan({
      command: "npm test",
      workspaceRoot: "/Users/me/project",
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => `setopt NO_NOMATCH\n${cmd}`,
      transport: "pipe"
    });
    expect(plan.sandboxed).toBe(true);
    // The pinned socket paths depend on what runs on the machine.
    expect(plan.containment).toMatchObject({ helper: "sandbox-exec", offline: true });
    expect(plan.argv[0]).toBe("/usr/bin/sandbox-exec");
    expect(plan.argv[1]).toBe("-p");
    expect(plan.argv[2]).toContain("(deny default)");
    expect(plan.argv[3]).toBe(resolveAgentShellExecutable());
  });

  it("never grants the skill-state root; a spawn gets only the skill dir it names", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const writeRoots = (extra: string[]): string[] => {
      const plan = resolveShellSpawnPlan({
        command: "npm test",
        workspaceRoot: "/Users/me/project",
        env: { PATH: "/usr/bin" },
        wrapCommand: (cmd) => cmd,
        transport: "pipe",
        extraWritablePaths: extra
      });
      return [...plan.argv[2]!.matchAll(/\(allow file-write\* \(subpath "([^"]+)"\)\)/g)].map(
        (m) => m[1]!
      );
    };
    const root = canonicalizeSandboxPath(getSkillStateRoot());
    expect(writeRoots([])).not.toContain(root);
    const dir = canonicalizeSandboxPath(path.join(getSkillStateRoot(), "demo"));
    const withSkill = writeRoots([path.join(getSkillStateRoot(), "demo")]);
    expect(withSkill).toContain(dir);
    expect(withSkill).not.toContain(root);
  });

  it("confines unix sockets to a per-workspace TMPDIR, not the shared temp roots", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const workspaceRoot = makeTempDirSync("mokun-sock-ws-");
    const plan = resolveShellSpawnPlan({
      command: "npm run dev",
      workspaceRoot,
      env: { PATH: "/usr/bin", TMPDIR: "/private/var/folders/xx/yy/T/" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe"
    });
    const socketDir = sandboxSocketDirFor(workspaceRoot);
    // The rule names the canonical path; TMPDIR keeps the system's own spelling of it.
    expect(plan.env.TMPDIR).toBe(systemSpelledTempPath(socketDir));
    expect(fs.realpathSync(plan.env.TMPDIR!)).toBe(socketDir);
    expect(plan.argv[2]).toContain(`(local unix-socket (subpath "${socketDir}"))`);
    expect(plan.argv[2]).not.toContain('unix-socket (subpath "/private/tmp")');
    expect(plan.argv[2]).not.toContain('unix-socket (subpath "/private/var/folders")');
    expect(sandboxSocketDirFor(workspaceRoot)).not.toBe(
      sandboxSocketDirFor(makeTempDirSync("mokun-sock-other-"))
    );
    fs.rmSync(socketDir, { recursive: true, force: true });
  });

  it("grants no socket dir when the path is a symlink planted in the temp root", () => {
    const tmp = makeTempDirSync("mokun-sock-tmp-");
    const workspaceRoot = makeTempDirSync("mokun-sock-ws-");
    const target = makeTempDirSync("mokun-sock-target-");
    fs.symlinkSync(target, sandboxSocketDirFor(workspaceRoot, tmp));
    expect(ensureSandboxSocketDir(workspaceRoot, tmp)).toBeNull();
    const fresh = makeTempDirSync("mokun-sock-ws2-");
    const dir = ensureSandboxSocketDir(fresh, tmp);
    expect(dir).toBe(sandboxSocketDirFor(fresh, tmp));
    expect(fs.statSync(dir!).mode & 0o777).toBe(0o700);
    fs.rmSync(dir!, { recursive: true, force: true });
    fs.rmSync(sandboxSocketDirFor(workspaceRoot, tmp), { force: true });
  });

  it("gives a mirrored tree the socket dir of the workspace it stands for", async () => {
    const tmp = makeTempDirSync("mokun-sock-tmp-");
    const workspaceRoot = makeTempDirSync("mokun-sock-ws-");
    const mirror = makeTempDirSync("mokun-sock-mirror-");
    const inScope = await withSandboxTempOf(workspaceRoot, async () => {
      await Promise.resolve();
      return ensureSandboxSocketDir(mirror, tmp);
    });
    expect(inScope).toBe(sandboxSocketDirFor(workspaceRoot, tmp));
    expect(ensureSandboxSocketDir(mirror, tmp)).toBe(sandboxSocketDirFor(mirror, tmp));
  });

  it("says so when a darwin sandboxed shell ends up fully offline", () => {
    if (process.platform !== "darwin" || !isSandboxExecAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const offline = resolveShellSpawnPlan({
      command: "npm test",
      workspaceRoot: "/Users/me/project",
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe"
    });
    expect(offline.sandboxed).toBe(true);
    expect(offline.networkNote).toContain(
      "Sandboxed shell is fully offline (no package-registry access)"
    );
    expect(offline.networkNote).toContain("registry proxy is not listening");

    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
    const open = resolveShellSpawnPlan({
      command: "npm test",
      workspaceRoot: "/Users/me/project",
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe"
    });
    expect(open.networkNote).toBeUndefined();
  });

  it("throws in require mode when no OS sandbox helper is available", () => {
    if (isOsSandboxHelperAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "require", fullNetwork: false });
    expect(() =>
      resolveShellSpawnPlan({
        command: "echo",
        workspaceRoot: "/tmp/ws",
        env: {},
        wrapCommand: (cmd) => cmd,
        transport: "pipe"
      })
    ).toThrow(/required/);
  });

  it("passthrough on user-approved escalate even when prefer would wrap", () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const plan = resolveShellSpawnPlan({
      command: "curl https://example.com",
      workspaceRoot: "/tmp/ws",
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe",
      escalate: true
    });
    expect(plan.sandboxed).toBe(false);
    expect(plan.containment).toBeUndefined();
    expect(plan.passthroughReason).toBe("user-approved escalate");
  });

  it("applyShellSandboxSettings keeps fullNetwork when the field is omitted", () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    applyShellSandboxSettings({ shellOsSandboxMode: "prefer" });
    expect(getShellSandboxRuntimeConfig().fullNetwork).toBe(false);
  });
});

describe("containment on the spawn plan", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    resetShellSandboxRuntimeConfig();
  });

  function stubPlatform(platform: NodeJS.Platform): void {
    const original = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: platform });
    cleanups.push(() => Object.defineProperty(process, "platform", original));
  }

  function planFor(fullNetwork: boolean) {
    return resolveShellSpawnPlan({
      command: "npm test",
      workspaceRoot: makeTempDirSync("mokun-containment-ws-"),
      env: { PATH: "/usr/bin" },
      wrapCommand: (cmd) => cmd,
      transport: "pipe",
      config: { mode: "prefer", fullNetwork }
    });
  }

  it("names bubblewrap and whether the network is off", () => {
    const bwrapDir = makeTempDirSync("mokun-containment-bwrap-");
    const fakeBwrap = path.join(bwrapDir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", fakeBwrap);
    cleanups.push(() => vi.unstubAllEnvs());
    stubPlatform("linux");
    expect(planFor(false).containment).toMatchObject({ helper: "bwrap", offline: true });
    expect(planFor(true).containment).toMatchObject({ helper: "bwrap", offline: false });
  });

  it("names srt-win and whether the network is off", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    cleanups.push(() => {
      vi.unstubAllEnvs();
      setWindowsSandboxModulesForTest(null);
    });
    setWindowsSandboxModulesForTest({
      srt: {
        SandboxManager: {
          initialize: async () => undefined,
          getProxyPort: () => 60080,
          getSocksProxyPort: () => 60081,
          getProxyAuthToken: () => "token"
        },
        checkWindowsDependenciesAsync: async () => ({ errors: [], warnings: [] }),
        getWindowsSandboxUserStatusAsync: async () => ({ sid: "S-1-5-21-1" }),
        installWindowsSandboxAsync: async () => ({ cancelled: true }),
        expandWindowsFsPaths: (paths: readonly string[]) => [...paths],
        parseWindowsBinShell: (shell: string) => ({ exe: shell, args: ["-c"] })
      },
      grantKept: async () => undefined,
      grantKeptSync: () => undefined,
      wrapCommandWithSandboxWindows: (params: Record<string, unknown>) => ({
        argv: ["srt-win.exe", "--", String(params.command)],
        env: {}
      })
    } as unknown as WindowsSandboxModules);
    await prepareWindowsSandboxSession({
      workspaceRoot: makeTempDirSync("mokun-containment-win-"),
      fullNetwork: false
    });
    stubPlatform("win32");
    expect(planFor(false).containment).toEqual({ helper: "srt-win", offline: true });
    expect(planFor(true).containment).toEqual({ helper: "srt-win", offline: false });
  });
});

describe("isOsShellSandboxActive", () => {
  afterEach(() => resetShellSandboxRuntimeConfig());

  it("returns false when mode is off", () => {
    setShellSandboxRuntimeConfig({ mode: "off" });
    expect(isOsShellSandboxActive()).toBe(false);
  });

  it("returns false in require mode when no helper is available", () => {
    if (isOsSandboxHelperAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "require" });
    expect(isOsShellSandboxActive()).toBe(false);
  });

  it("returns true only when a helper can actually wrap", () => {
    if (!isOsSandboxHelperAvailable()) return;
    setShellSandboxRuntimeConfig({ mode: "prefer" });
    expect(isOsShellSandboxActive()).toBe(true);
  });
});

describe("non-downgradable sandbox floor (TSEC-3)", () => {
  afterEach(() => {
    delete process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR;
    resetShellSandboxRuntimeConfig();
  });

  it("keeps the floor when persisted settings try to downgrade", () => {
    process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR = "require";
    resetShellSandboxRuntimeConfig();
    setShellSandboxRuntimeConfig({ mode: "off", fullNetwork: false });
    expect(getShellSandboxRuntimeConfig().mode).toBe("require");
  });

  it("floor applies through the settings sync path", () => {
    process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR = "require";
    resetShellSandboxRuntimeConfig();
    applyShellSandboxSettings({ shellOsSandboxMode: "prefer", shellSandboxFullNetwork: false });
    expect(getShellSandboxRuntimeConfig().mode).toBe("require");
  });

  it("stricter settings above the floor still win", () => {
    process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR = "prefer";
    resetShellSandboxRuntimeConfig();
    setShellSandboxRuntimeConfig({ mode: "require" });
    expect(getShellSandboxRuntimeConfig().mode).toBe("require");
    // And require cannot be lowered to prefer, only to the floor value itself
    // when the floor is the strictest mode.
    process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR = "require";
    setShellSandboxRuntimeConfig({ mode: "prefer" });
    expect(getShellSandboxRuntimeConfig().mode).toBe("require");
  });

  it("require floor fails shell spawns closed without an adapter", () => {
    if (isOsSandboxHelperAvailable()) return;
    process.env.MOKUN_OS_SHELL_SANDBOX_FLOOR = "require";
    resetShellSandboxRuntimeConfig();
    expect(() =>
      resolveShellSpawnPlan({
        command: "echo",
        workspaceRoot: "/tmp/ws",
        env: {},
        wrapCommand: (cmd) => cmd,
        transport: "pipe"
      })
    ).toThrow(/required/);
  });
});

describe("linux bwrap argv (unit)", () => {
  it("binds workspace and unshares net when fullNetwork is false", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = makeTempDirSync("mokun-bwrap-");
    const fakeBwrap = path.join(dir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    const prev = process.env.MOKUN_BWRAP_PATH;
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    try {
      const { buildBwrapArgv, resolveBwrapExecutable } = await import("./linux-bwrap.js");
      expect(resolveBwrapExecutable()).toBe(fakeBwrap);
      const { argv } = buildBwrapArgv({ workspaceRoot: process.cwd(), fullNetwork: false }, [
        "/bin/sh",
        "-c",
        "echo hi"
      ]);
      expect(argv[0]).toBe(fakeBwrap);
      expect(argv).toContain("--unshare-net");
      expect(argv).toContain("--bind");
      const sep = argv.indexOf("--");
      expect(sep).toBeGreaterThan(0);
      expect(argv.slice(sep + 1)).toEqual(["/bin/sh", "-c", "echo hi"]);
      // Mounts made before the root bind are hidden by it (nodev, so
      // /dev/null fails with EACCES for an unprivileged user).
      const rootBind = argv.findIndex((arg, i) => arg === "--ro-bind" && argv[i + 1] === "/");
      expect(rootBind).toBeGreaterThan(0);
      expect(argv.indexOf("--dev")).toBeGreaterThan(rootBind);
      expect(argv.indexOf("--proc")).toBeGreaterThan(rootBind);
    } finally {
      if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
      else process.env.MOKUN_BWRAP_PATH = prev;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("linux bwrap private socket scope (unit)", () => {
  async function withFakeBwrap<T>(run: (mod: typeof import("./linux-bwrap.js")) => T): Promise<T> {
    const dir = makeTempDirSync("mokun-bwrap-scope-");
    const fakeBwrap = path.join(dir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    const prev = process.env.MOKUN_BWRAP_PATH;
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    try {
      return run(await import("./linux-bwrap.js"));
    } finally {
      if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
      else process.env.MOKUN_BWRAP_PATH = prev;
    }
  }

  const input = (extra: Record<string, unknown> = {}) => ({
    workspaceRoot: process.cwd(),
    fullNetwork: false,
    ...extra
  });

  it("gives the shell the workspace's socket dir as /tmp, before any other mount", async () => {
    const socketDir = canonicalizeSandboxPath(makeTempDirSync("cdq-scope-"));
    await withFakeBwrap(({ buildBwrapArgv }) => {
      const { argv } = buildBwrapArgv(input({ unixSocketDir: socketDir }), ["/bin/true"]);
      const tmp = argv.findIndex((arg, i) => arg === "--bind" && argv[i + 2] === "/tmp");
      expect(argv[tmp + 1]).toBe(socketDir);
      expect(tmp).toBeGreaterThan(argv.indexOf("--dev"));
      expect(tmp).toBeLessThan(argv.indexOf(canonicalizeSandboxPath(process.cwd())));
      // The host's own temp dir is no longer a writable bind.
      const host = canonicalizeSandboxPath(os.tmpdir());
      expect(argv.some((arg, i) => arg === "--bind" && argv[i + 1] === host)).toBe(false);
    });
  });

  it("falls back to an empty /tmp when there is no private dir", async () => {
    await withFakeBwrap(({ buildBwrapArgv }) => {
      const { argv } = buildBwrapArgv(input(), ["/bin/true"]);
      expect(argv.some((arg, i) => arg === "--tmpfs" && argv[i + 1] === "/tmp")).toBe(true);
    });
  });

  describe("host daemon sockets under /run", () => {
    const hostWith = (present: string[], realDirs: string[] = []) => ({
      exists: (target: string) => present.includes(target),
      isRealDirectory: (target: string) => realDirs.includes(target)
    });
    const DOCKER = "/run/docker.sock";
    const ROOTLESS = "/run/user/1000/docker.sock";

    it("hides /run (and /var/run when it is not an alias) so no daemon socket is connectable", async () => {
      await withFakeBwrap(({ buildDaemonSocketMaskArgs }) => {
        const present = ["/run", "/var/run", DOCKER, "/run/containerd/containerd.sock"];
        const aliased = buildDaemonSocketMaskArgs(
          input({ dockerSocketPaths: [DOCKER] }),
          hostWith(present)
        );
        expect(aliased).toEqual(["--tmpfs", "/run"]);
        const separate = buildDaemonSocketMaskArgs(input(), hostWith(present, ["/var/run"]));
        expect(separate).toEqual(["--tmpfs", "/run", "--tmpfs", "/var/run"]);
        // Nothing to mask on a host without /run.
        expect(buildDaemonSocketMaskArgs(input(), hostWith([]))).toEqual([]);
      });
    });

    it("keeps name resolution and a NixOS system tree readable, read-only", async () => {
      await withFakeBwrap(({ buildDaemonSocketMaskArgs }) => {
        const args = buildDaemonSocketMaskArgs(
          input(),
          hostWith(["/run", "/run/systemd/resolve/stub-resolv.conf", "/run/current-system"])
        );
        expect(args).toEqual([
          "--tmpfs",
          "/run",
          "--ro-bind",
          "/run/current-system",
          "/run/current-system",
          "--ro-bind",
          "/run/systemd/resolve/stub-resolv.conf",
          "/run/systemd/resolve/stub-resolv.conf"
        ]);
        // The resolver's varlink socket sits beside the files and stays hidden.
        expect(args).not.toContain("/run/systemd/resolve");
      });
    });

    it("binds back only the resolved daemon sockets with the Docker opt-in", async () => {
      await withFakeBwrap(({ buildDaemonSocketMaskArgs }) => {
        const host = hostWith(["/run", DOCKER, ROOTLESS, "/run/podman/podman.sock"]);
        const sockets = [DOCKER, ROOTLESS, "/home/dev/.docker/desktop/docker.sock"];
        const plain = buildDaemonSocketMaskArgs(input({ dockerSocketPaths: sockets }), host);
        expect(plain).toEqual(["--tmpfs", "/run"]);
        const opted = buildDaemonSocketMaskArgs(
          input({ dockerAccess: true, dockerSocketPaths: sockets }),
          host
        );
        expect(opted).toEqual([
          "--tmpfs",
          "/run",
          "--bind",
          DOCKER,
          DOCKER,
          "--bind",
          ROOTLESS,
          ROOTLESS
        ]);
        // podman, containerd and the buses are never part of the opt-in.
        expect(opted).not.toContain("/run/podman/podman.sock");
      });
    });

    it("masks /run right after /dev, before the read-root and writable binds", async () => {
      await withFakeBwrap(({ buildBwrapArgv }) => {
        const { argv } = buildBwrapArgv(input(), ["/bin/true"]);
        const mask = argv.findIndex((arg, i) => arg === "--tmpfs" && argv[i + 1] === "/run");
        if (!fs.existsSync("/run")) return;
        expect(mask).toBeGreaterThan(argv.indexOf("--dev"));
        expect(mask).toBeLessThan(argv.indexOf(canonicalizeSandboxPath(process.cwd())));
      });
    });
  });

  it("lifts the registry auth mask only with the Docker opt-in", async () => {
    const home = canonicalizeSandboxPath(makeTempDirSync("cdq-docker-home-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    try {
      fs.mkdirSync(path.join(home, ".docker"));
      const config = path.join(home, ".docker", "config.json");
      fs.writeFileSync(config, "{}");
      await withFakeBwrap(({ buildBwrapArgv }) => {
        const masked = (argv: string[]) =>
          argv.some(
            (arg, i) => arg === "--ro-bind" && argv[i + 1] === "/dev/null" && argv[i + 2] === config
          );
        expect(masked(buildBwrapArgv(input({ workspaceRoot: home }), ["/bin/true"]).argv)).toBe(
          true
        );
        const opted = buildBwrapArgv(input({ workspaceRoot: home, dockerAccess: true }), [
          "/bin/true"
        ]).argv;
        expect(masked(opted)).toBe(false);
        // Under read confinement /home is empty again, so the file is bound back.
        const confined = buildBwrapArgv(
          input({ workspaceRoot: home, dockerAccess: true, readRoots: [] }),
          ["/bin/true"]
        ).argv;
        expect(
          confined.some(
            (arg, i) =>
              arg === "--ro-bind" && confined[i + 1] === config && confined[i + 2] === config
          )
        ).toBe(true);
      });
    } finally {
      vi.restoreAllMocks();
    }
  });
});

/** The areas only `readRoots` closes; the others are closed by `userFolderReads` as well. */
const maskedByReadRoots = (areas: readonly string[]): string[] =>
  areas.filter((area) => area === "/home" || area === "/root");

describe("linux bwrap read confinement (unit)", () => {
  it("masks the user-data areas and binds the read roots back before the writable binds", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = makeTempDirSync("mokun-bwrap-read-");
    const fakeBwrap = path.join(dir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    const root = makeTempDirSync("mokun-bwrap-root-");
    const workspace = makeTempDirSync("mokun-bwrap-ws-");
    const prev = process.env.MOKUN_BWRAP_PATH;
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    try {
      const { buildBwrapArgv, LINUX_USER_DATA_ROOTS } = await import("./linux-bwrap.js");
      const { argv } = buildBwrapArgv(
        { workspaceRoot: workspace, fullNetwork: false, readRoots: [root] },
        ["/bin/true"]
      );
      const rootBind = argv.findIndex(
        (arg, i) => arg === "--ro-bind" && argv[i + 1] === fs.realpathSync(root)
      );
      const workspaceBind = argv.findIndex(
        (arg, i) => arg === "--bind" && argv[i + 1] === fs.realpathSync(workspace)
      );
      expect(rootBind).toBeGreaterThan(0);
      expect(workspaceBind).toBeGreaterThan(rootBind);
      for (const area of LINUX_USER_DATA_ROOTS.filter((candidate) => fs.existsSync(candidate))) {
        expect(argv.indexOf(area)).toBeLessThan(rootBind);
      }
      // Without read roots the home folders stay; mounted disks are closed for every shell.
      const plain = buildBwrapArgv({ workspaceRoot: workspace, fullNetwork: false }, [
        "/bin/true"
      ]).argv;
      expect(
        plain.filter(
          (arg, i) =>
            arg === "--tmpfs" && maskedByReadRoots(LINUX_USER_DATA_ROOTS).includes(plain[i + 1]!)
        )
      ).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
      else process.env.MOKUN_BWRAP_PATH = prev;
    }
  });
});

describe("linux bwrap read-only extras (unit)", () => {
  it("binds them back read-only after the private /tmp, without masking user data", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = makeTempDirSync("mokun-bwrap-extra-");
    const fakeBwrap = path.join(dir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    const packageCopy = makeTempDirSync("mokun-hook-package-");
    const workspace = makeTempDirSync("mokun-bwrap-ws-");
    const prev = process.env.MOKUN_BWRAP_PATH;
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    try {
      const { buildBwrapArgv, LINUX_USER_DATA_ROOTS } = await import("./linux-bwrap.js");
      const { argv } = buildBwrapArgv(
        { workspaceRoot: workspace, fullNetwork: false, extraReadOnlyPaths: [packageCopy] },
        ["/bin/true"]
      );
      const real = fs.realpathSync(packageCopy);
      const tmpScope = argv.findIndex((arg, i) => argv[i + 1] === "/tmp" || arg === "/tmp");
      const readOnly = argv.findIndex((arg, i) => arg === "--ro-bind" && argv[i + 1] === real);
      expect(tmpScope).toBeGreaterThan(0);
      expect(readOnly).toBeGreaterThan(tmpScope);
      expect(argv.some((arg, i) => arg === "--bind" && argv[i + 1] === real)).toBe(false);
      expect(
        argv.filter(
          (arg, i) =>
            arg === "--tmpfs" && maskedByReadRoots(LINUX_USER_DATA_ROOTS).includes(argv[i + 1]!)
        )
      ).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
      else process.env.MOKUN_BWRAP_PATH = prev;
    }
  });
});

describe("resolveToolchainCachePaths", () => {
  it("returns stable npm and cargo cache paths", () => {
    const paths = resolveToolchainCachePaths("/Users/test");
    expect(paths.some((p) => p.includes(".npm"))).toBe(true);
    expect(paths.some((p) => p.includes(".cargo"))).toBe(true);
  });

  it("covers the platform caches installs actually write to", () => {
    const paths = resolveToolchainCachePaths("/Users/test");
    for (const suffix of [
      // platform mismatches that used to block ordinary installs
      "Library/Caches/pip",
      "Library/Caches/Yarn",
      // runtime and version-manager download caches
      ".bun/install/cache",
      ".nvm/.cache",
      ".pyenv/cache",
      ".cargo/registry",
      ".gradle/caches",
      ".m2/repository",
      // native toolchains (iOS simulator / Android)
      "Library/Developer/CoreSimulator/Caches",
      "Library/Developer/Xcode/DerivedData",
      ".android"
    ]) {
      expect(
        paths.some((p) => p.endsWith(suffix)),
        `missing toolchain root: ${suffix}`
      ).toBe(true);
    }
  });

  it("lets a sandboxed xcodebuild write its DerivedData without an escalate", () => {
    const derivedData = resolveToolchainCachePaths().find((root) =>
      root.endsWith("Library/Developer/Xcode/DerivedData")
    );
    expect(derivedData).toBeDefined();
    const profile = buildSeatbeltProfile({ workspaceRoot: "/ws", fullNetwork: false });
    expect(profile).toContain(`(allow file-write* (subpath ${escapeSeatbeltPath(derivedData!)}))`);
  });

  it("never makes a directory the shell runs or sources writable", () => {
    const home = "/Users/test";
    const paths = resolveToolchainCachePaths(home);
    // A root equal to, or above, one of these would let a sandboxed command plant
    // code that the user's next unsandboxed shell executes.
    for (const executable of [
      ".cargo",
      ".cargo/bin",
      ".cargo/env",
      ".rustup",
      ".rustup/toolchains",
      ".nvm",
      ".nvm/nvm.sh",
      ".nvm/versions",
      ".n",
      ".pyenv",
      ".pyenv/shims",
      ".pyenv/versions",
      ".bun",
      ".bun/bin",
      ".deno",
      ".deno/bin",
      "go",
      "go/bin",
      ".yarn",
      ".yarn/bin",
      ".gem",
      ".bundle",
      ".bundle/config",
      ".gradle",
      ".gradle/init.d",
      ".m2",
      ".m2/settings.xml",
      "Library/Android"
    ]) {
      const target = `${home}/${executable}`;
      const covering = paths.find((root) => target === root || target.startsWith(`${root}/`));
      expect(covering, `${executable} is writable through ${covering}`).toBeUndefined();
    }
    expect(paths.every((root) => root.startsWith(`${home}/`) && root !== home)).toBe(true);
  });
});

/** Fake HOME with a lease dir and companion token at the writers' locations. */
function withSecretHome(run: (paths: { home: string; runDir: string; token: string }) => void) {
  const home = canonicalizeSandboxPath(makeTempDirSync("mokun-secret-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  const runDir = path.join(home, ".mokun", "run");
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, "abc-code.json"), '{"authToken":"t"}');
  const configDir = getGlobalConfigDir({
    platform: process.platform,
    homeDir: home,
    ...(process.env.APPDATA ? { appData: process.env.APPDATA } : {})
  });
  fs.mkdirSync(configDir, { recursive: true });
  const token = getCompanionTokenPath(configDir);
  fs.writeFileSync(token, "t\n");
  try {
    run({ home, runDir, token });
  } finally {
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
  }
}

describe("resolveSandboxSecretDenyPaths", () => {
  it("covers the runtime lease dir and companion token on every platform", () => {
    const mac = resolveSandboxSecretDenyPaths({ homeDir: "/Users/me", platform: "darwin" });
    expect(mac.directories[0]).toBe("/Users/me/.mokun/run");
    expect(mac.files[0]).toBe("/Users/me/Library/Application Support/mokun/companion-token");
    const linux = resolveSandboxSecretDenyPaths({ homeDir: "/home/me", platform: "linux" });
    expect(linux.directories).toContain("/home/me/.mokun/run");
    expect(linux.files).toContain("/home/me/.config/mokun/companion-token");
    const win = resolveSandboxSecretDenyPaths({
      homeDir: "/home/me",
      platform: "win32",
      appData: "/appdata"
    });
    expect(win.files[0]).toBe(path.resolve("/appdata/mokun/companion-token"));
    // DPAPI blobs open under the user's own login — a sandboxed shell runs as that user.
    expect(win.directories).toContain(path.resolve("/appdata/mokun/secrets"));
  });

  it("hides the user's credential stores, keychains and browser profiles (D11)", () => {
    const mac = resolveSandboxSecretDenyPaths({ homeDir: "/Users/me", platform: "darwin" });
    for (const dir of [".ssh", ".aws", ".gnupg", ".config/gh", "Library/Keychains"]) {
      expect(mac.directories).toContain(`/Users/me/${dir}`);
    }
    expect(mac.directories).toContain("/Users/me/Library/Application Support/Google/Chrome");
    expect(mac.files).toContain("/Users/me/.netrc");
    // The Android SDK folder is writable (debug.keystore); the adb private key is not readable.
    expect(mac.files).toContain("/Users/me/.android/adbkey");
    expect(mac.files).not.toContain("/Users/me/.android/adbkey.pub");
    const linux = resolveSandboxSecretDenyPaths({ homeDir: "/home/me", platform: "linux" });
    expect(linux.directories).toContain("/home/me/.mozilla");
    expect(linux.directories).not.toContain("/home/me/Library/Keychains");
    // Registry and vault tokens sit in plain files of the home folder on every platform.
    for (const platformPaths of [mac, linux]) {
      const home = platformPaths === mac ? "/Users/me" : "/home/me";
      for (const file of [
        ".npmrc",
        ".pypirc",
        ".cargo/credentials",
        ".cargo/credentials.toml",
        ".config/composer/auth.json",
        ".vault-token",
        ".git-credentials",
        ".docker/config.json"
      ]) {
        expect(platformPaths.files).toContain(`${home}/${file}`);
      }
    }
    // Project-level config and the cargo registry cache stay readable.
    expect(linux.files).not.toContain("/home/me/.cargo/config.toml");
    expect(linux.directories).not.toContain("/home/me/.cargo");
    const win = resolveSandboxSecretDenyPaths({
      homeDir: "/home/me",
      platform: "win32",
      localAppData: "/local"
    });
    expect(win.directories).toContain(path.resolve("/local/Google/Chrome/User Data"));
  });

  it("lists canonical and literal spellings when a symlink is involved", () => {
    const real = canonicalizeSandboxPath(makeTempDirSync("mokun-real-"));
    const link = `${real}-link`;
    fs.symlinkSync(real, link);
    try {
      fs.mkdirSync(path.join(real, ".mokun", "run"), { recursive: true });
      const { directories } = resolveSandboxSecretDenyPaths({ homeDir: link, platform: "linux" });
      expect(directories.slice(0, 2)).toEqual([
        path.join(real, ".mokun", "run"),
        path.join(link, ".mokun", "run")
      ]);
    } finally {
      fs.rmSync(link, { force: true });
      fs.rmSync(real, { recursive: true, force: true });
    }
  });
});

describe("IPC secret deny (Seatbelt)", () => {
  it("denies the lease dir and token after every allow, even when the workspace is home", () => {
    withSecretHome(({ home, runDir, token }) => {
      const profile = buildSeatbeltProfile({ workspaceRoot: home, fullNetwork: true });
      const dirDeny = `(deny file-read* file-read-data file-write* (subpath ${escapeSeatbeltPath(runDir)}))`;
      const fileDeny = `(deny file-read* file-read-data file-write* (literal ${escapeSeatbeltPath(token)}))`;
      expect(profile).toContain(dirDeny);
      expect(profile).toContain(fileDeny);
      // SBPL is last-match-wins: the denies must follow the broad allows.
      const lastAllow = Math.max(
        profile.lastIndexOf("(allow file-read*)"),
        profile.lastIndexOf(`(allow file-write* (subpath ${escapeSeatbeltPath(home)}))`),
        profile.lastIndexOf("(allow network-outbound)")
      );
      expect(profile.indexOf(dirDeny)).toBeGreaterThan(lastAllow);
      expect(profile.indexOf(fileDeny)).toBeGreaterThan(lastAllow);
      // Renaming an ancestor would move the secrets out from under the filter.
      for (const ancestor of [path.join(home, ".mokun"), home, path.dirname(token)]) {
        expect(profile).toContain(
          `(deny file-write-unlink (literal ${escapeSeatbeltPath(ancestor)}))`
        );
      }
    });
  });

  it("keeps the deny in read-only and offline profiles", () => {
    withSecretHome(({ runDir }) => {
      const profile = buildSeatbeltProfile({
        workspaceRoot: "/Users/me/project",
        fullNetwork: false,
        workspaceWritable: false
      });
      expect(profile).toContain(
        `(deny file-read* file-read-data file-write* (subpath ${escapeSeatbeltPath(runDir)}))`
      );
    });
  });
});

describe("IPC secret deny (bwrap)", () => {
  function buildWithFakeBwrap(workspaceRoot: string, run: (argv: string[]) => void): Promise<void> {
    const dir = makeTempDirSync("mokun-bwrap-bin-");
    const fakeBwrap = path.join(dir, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    const prev = process.env.MOKUN_BWRAP_PATH;
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    return import("./linux-bwrap.js")
      .then(({ buildBwrapArgv }) => {
        run(buildBwrapArgv({ workspaceRoot, fullNetwork: false }, ["/bin/sh", "-c", "true"]).argv);
      })
      .finally(() => {
        if (prev === undefined) delete process.env.MOKUN_BWRAP_PATH;
        else process.env.MOKUN_BWRAP_PATH = prev;
        fs.rmSync(dir, { recursive: true, force: true });
      });
  }

  it("hides the lease dir and token behind the state tmpfs, after the writable binds", async () => {
    const home = canonicalizeSandboxPath(makeTempDirSync("mokun-secret-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    try {
      const runDir = path.join(home, ".mokun", "run");
      fs.mkdirSync(runDir, { recursive: true });
      const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
      fs.mkdirSync(configDir, { recursive: true });
      const token = getCompanionTokenPath(configDir);
      fs.writeFileSync(token, "t\n");
      await buildWithFakeBwrap(home, (argv) => {
        const sealed = (dir: string) => {
          const tmpfs = argv.findIndex((arg, i) => arg === "--tmpfs" && argv[i + 1] === dir);
          const remount = argv.findIndex((arg, i) => arg === "--remount-ro" && argv[i + 1] === dir);
          return { tmpfs, remount };
        };
        const run = sealed(path.dirname(runDir));
        const config = sealed(configDir);
        // Mounts apply in order: a later `--bind` of home would un-mask them.
        const lastBind = argv.lastIndexOf("--bind");
        expect(argv.indexOf(home)).toBeLessThan(run.tmpfs);
        for (const { tmpfs, remount } of [run, config]) {
          expect(tmpfs).toBeGreaterThan(lastBind);
          expect(remount).toBeGreaterThan(tmpfs);
          expect(argv.indexOf("--")).toBeGreaterThan(remount);
        }
        // Nothing is mounted inside a sealed tmpfs: its mount point could not be created.
        const inside = argv.filter(
          (arg) => arg.startsWith(`${path.dirname(runDir)}/`) || arg.startsWith(`${configDir}/`)
        );
        expect(inside).toEqual([]);
      });
    } finally {
      vi.restoreAllMocks();
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("skips masks for secrets that do not exist (bwrap cannot create mount points)", async () => {
    const home = canonicalizeSandboxPath(makeTempDirSync("mokun-empty-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    // The directory of the shared hosts exists where Mokun runs.
    vi.stubEnv("TMPDIR", home);
    try {
      await buildWithFakeBwrap(home, (argv) => {
        // Only the private /tmp, the host's /run and the mounted disks are masked, no secret path.
        const tmpfsTargets = argv.flatMap((arg, i) => (arg === "--tmpfs" ? [argv[i + 1]] : []));
        expect(
          tmpfsTargets.filter(
            (target) =>
              !["/tmp", "/run", "/var/run", "/Volumes", "/media", "/mnt"].includes(target!)
          )
        ).toEqual([]);
        expect(argv).not.toContain("/dev/null");
      });
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
