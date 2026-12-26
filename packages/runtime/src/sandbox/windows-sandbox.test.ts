import os from "node:os";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  buildWindowsSandboxArgv,
  installWindowsSandbox,
  probeWindowsSandbox,
  WINDOWS_REGISTRY_PROXY_PORTS
} from "./windows-sandbox.js";
import { setWindowsSandboxModulesForTest } from "./windows-sandbox-session.js";
import {
  isWindowsSandboxSessionReady,
  prepareWindowsSandboxSession,
  windowsLoopbackClosed,
  windowsProfileReadCurrent,
  windowsSandboxSessionError,
  windowsWritableRoots
} from "./windows-sandbox-session.js";
import { resolveSrtWinExecutable, type WindowsSandboxModules } from "./windows-sandbox-library.js";
import { sandboxEscalateHint } from "./escalate-guidance.js";
import { DEFAULT_WINDOWS_PROXY_PORT_RANGE } from "@anthropic-ai/sandbox-runtime";
import {
  getCachedOsSandboxReadiness,
  prepareOsShellSandbox,
  setCachedOsSandboxReadinessForTest
} from "./os-sandbox-readiness.js";

function fakeModules(
  overrides: {
    dependencyErrors?: string[];
    initializeError?: Error;
    profileState?: string;
    extraExclusions?: string[];
    /** The installed loopback mode: the library's egress probe refuses a session in the other one. */
    fence?: "open" | "closed";
    installCancelled?: boolean;
    /** The first install attempt is refused for a differing configuration. */
    installConflict?: boolean;
  } = {}
) {
  const initialize = vi.fn(async (config: unknown) => {
    if (overrides.initializeError) throw overrides.initializeError;
    const wantsOpen =
      (config as { network: { allowLocalBinding?: boolean } }).network.allowLocalBinding === true;
    if (wantsOpen !== ((overrides.fence ?? "open") === "open")) {
      throw Object.assign(new Error("loopback mode differs"), { code: "wfp_loopback_mismatch" });
    }
  });
  const grantKept = vi.fn(async (_options: unknown) => undefined);
  const grantKeptSync = vi.fn((_options: unknown) => undefined);
  const wrap = vi.fn((params: Record<string, unknown>) => ({
    argv: ["srt-win.exe", "--srt-win", "exec", "--", "shell", String(params.command)],
    env: { SANDBOX_RUNTIME: "1" }
  }));
  const reset = vi.fn(async () => undefined);
  const install = vi.fn(async (options: unknown) => {
    if (overrides.installConflict && !(options as { force?: boolean }).force) {
      throw Object.assign(new Error("filters already exist"), { code: "install_config_conflict" });
    }
    return { cancelled: overrides.installCancelled ?? false };
  });
  const modules = {
    srt: {
      SandboxManager: {
        initialize,
        reset,
        getProxyPort: () => 60080,
        getSocksProxyPort: () => 60081,
        getProxyAuthToken: () => "token"
      },
      checkWindowsDependenciesAsync: vi.fn(async () => ({
        errors: overrides.dependencyErrors ?? [],
        warnings: []
      })),
      getWindowsSandboxUserStatusAsync: vi.fn(async () => ({ sid: "S-1-5-21-1" })),
      getWindowsProfileReadStatusAsync: vi.fn(async () => ({
        state: overrides.profileState ?? "absent",
        extraExclusions: overrides.extraExclusions ?? []
      })),
      grantWindowsProfileRead: vi.fn(async () => ({})),
      installWindowsSandboxAsync: install,
      expandWindowsFsPaths: (paths: readonly string[]) => [...paths],
      parseWindowsBinShell: (shell: string) => ({ exe: shell, args: ["-c"] })
    },
    wrapCommandWithSandboxWindows: wrap,
    grantKept,
    grantKeptSync
  } as unknown as WindowsSandboxModules;
  return { modules, initialize, grantKept, grantKeptSync, wrap, install, reset };
}

afterEach(() => {
  setWindowsSandboxModulesForTest(null);
  setCachedOsSandboxReadinessForTest(null);
  vi.unstubAllEnvs();
});

describe("windows sandbox adapter", () => {
  it("resolves the broker from MOKUN_SRT_WIN only when the file exists", () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    expect(resolveSrtWinExecutable()).toBe(process.execPath);
    vi.stubEnv("MOKUN_SRT_WIN", path.join(makeTempDirSync("mokun-srt-"), "missing.exe"));
    expect(resolveSrtWinExecutable()).toBeNull();
  });

  it("falls back to the exe vendored in the pinned package", () => {
    vi.stubEnv("MOKUN_SRT_WIN", "");
    const resolved = resolveSrtWinExecutable();
    expect(
      resolved?.endsWith(
        path.join("vendor", "srt-win", process.arch === "arm64" ? "arm64" : "x64", "srt-win.exe")
      )
    ).toBe(true);
  });

  it("offers the one-time setup when the sandbox account is not provisioned", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules } = fakeModules({
      dependencyErrors: ["Sandbox user is not provisioned (user=false)"]
    });
    setWindowsSandboxModulesForTest(modules);

    const probe = await probeWindowsSandbox();
    expect(probe).toMatchObject({ ready: false, canInstall: true });
    expect(probe.reason).toContain("not provisioned");
    expect(probe.remediation).toContain("Shell commands › Set up sandbox");
  });

  it("fails closed before the session exists and wraps once it is prepared", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize, wrap } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    const workspace = makeTempDirSync("mokun-win-ws-");
    const profile = { workspaceRoot: workspace, fullNetwork: false };

    expect(() => buildWindowsSandboxArgv(profile, "npm test", "C:\\Git\\bin\\bash.exe")).toThrow(
      /Windows sandbox is not ready/
    );

    await prepareWindowsSandboxSession(profile);
    expect(isWindowsSandboxSessionReady()).toBe(true);
    const config = initialize.mock.calls[0]?.[0] as {
      network: { allowedDomains: string[] };
      filesystem: { allowWrite: string[]; denyRead: string[] };
    };
    expect(config.network.allowedDomains).toEqual(["*"]);
    expect(config.filesystem.allowWrite).toContain(path.resolve(workspace));

    const plan = buildWindowsSandboxArgv(profile, "npm test", "C:\\Git\\bin\\bash.exe");
    expect(plan.argv.at(-1)).toBe("npm test");
    // Offline profile: no proxy env and no token reach the child.
    expect(wrap.mock.calls[0]?.[0]).not.toHaveProperty("httpProxyPort");
    expect(wrap.mock.calls[0]?.[0]).not.toHaveProperty("proxyAuthToken");

    buildWindowsSandboxArgv({ ...profile, fullNetwork: true }, "npm ci", "C:\\Git\\bin\\bash.exe");

    // An offline shell's registry proxy reaches the child as its environment.
    buildWindowsSandboxArgv(profile, "npm ci", "C:\\Git\\bin\\bash.exe", undefined, {
      HTTPS_PROXY: "http://127.0.0.1:60089"
    });
    expect(wrap.mock.calls[2]?.[0]).toMatchObject({
      setEnvVars: { HTTPS_PROXY: "http://127.0.0.1:60089" }
    });
    expect(wrap.mock.calls[1]?.[0]).toMatchObject({
      httpProxyPort: 60080,
      proxyAuthToken: "token"
    });
  });

  it("starts the session on the first prepare after boot, not only on the next one", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize } = fakeModules();
    setWindowsSandboxModulesForTest(modules);

    const readiness = await prepareOsShellSandbox(
      { workspaceRoot: makeTempDirSync("mokun-win-boot-"), fullNetwork: false },
      { probe: { platform: "win32" } }
    );

    expect(initialize).toHaveBeenCalledTimes(1);
    expect(readiness.ready).toBe(true);
    expect(isWindowsSandboxSessionReady()).toBe(true);
  });

  it("does not offer the machine setup again when only this process's session failed", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules } = fakeModules({
      initializeError: new Error("The session would grant a path the profile excludes.")
    });
    setWindowsSandboxModulesForTest(modules);
    setCachedOsSandboxReadinessForTest({
      platform: "win32",
      helper: "srt-win",
      helperPath: process.execPath,
      ready: true,
      canInstall: false,
      checkedAt: 0
    });
    await prepareWindowsSandboxSession({
      workspaceRoot: makeTempDirSync("mokun-win-s-"),
      fullNetwork: false
    });

    const readiness = getCachedOsSandboxReadiness();
    expect(readiness).toMatchObject({
      ready: false,
      canInstall: false,
      reason: "The session would grant a path the profile excludes."
    });
    expect(readiness?.remediation).toBeUndefined();
  });

  it("grants a folder inside the user's temp, never the temp folder itself", () => {
    const workspace = makeTempDirSync("mokun-win-temp-");
    const outputDir = makeTempDirSync("mokun-shell-");
    const roots = windowsWritableRoots({
      workspaceRoot: workspace,
      fullNetwork: false,
      extraWritablePaths: [outputDir]
    });
    expect(roots).not.toContain(path.resolve(os.tmpdir()));
    expect(roots).toContain(path.resolve(outputDir));
    expect(roots).toContain(path.resolve(workspace));
  });

  it("scopes each spawn's write allowance to its own writable roots", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, wrap } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    const projectA = makeTempDirSync("mokun-win-a-");
    const projectB = makeTempDirSync("mokun-win-b-");
    const profileA = { workspaceRoot: projectA, fullNetwork: false };
    const profileB = { workspaceRoot: projectB, fullNetwork: false };
    await prepareWindowsSandboxSession(profileA);
    buildWindowsSandboxArgv(profileA, "a", "cmd.exe");
    buildWindowsSandboxArgv(profileB, "b", "cmd.exe");

    const [planA, planB] = wrap.mock.calls.map(
      (call) => call[0] as { allowWrite: string[]; writeRoots: string[] }
    );
    // The adapter's allowance equals the profile's writable roots, as on mac/linux.
    expect(planA?.allowWrite).toEqual(windowsWritableRoots(profileA));
    expect(planB?.allowWrite).toEqual(windowsWritableRoots(profileB));
    expect(planB?.writeRoots).toEqual(planB?.allowWrite);
    // A root granted for project A earlier in the process is not writable for B.
    expect(planB?.allowWrite).not.toContain(path.resolve(projectA));
    expect(planA?.allowWrite).not.toContain(path.resolve(projectB));
  });

  it("grants a new writable root once, as a kept grant that only adds", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, grantKeptSync } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    const workspace = makeTempDirSync("mokun-win-ws-");
    const plotDir = makeTempDirSync("mokun-win-plots-");
    await prepareWindowsSandboxSession({ workspaceRoot: workspace, fullNetwork: false });

    const profile = { workspaceRoot: workspace, fullNetwork: false, extraWritablePaths: [plotDir] };
    buildWindowsSandboxArgv(profile, "python", "cmd.exe");
    buildWindowsSandboxArgv(profile, "python", "cmd.exe");

    expect(grantKeptSync).toHaveBeenCalledTimes(1);
    expect(grantKeptSync.mock.calls[0]?.[0]).toMatchObject({
      sandboxUserSid: "S-1-5-21-1",
      read: [],
      write: [path.resolve(plotDir)],
      denyWrite: []
    });
  });

  it("grants a new chat's folder even when its parent is granted already", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, grantKeptSync } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    const chats = makeTempDirSync("mokun-win-chats-");
    await prepareWindowsSandboxSession({ workspaceRoot: chats, fullNetwork: false });
    const chat = path.join(chats, "chat-1");
    mkdirSync(chat);

    buildWindowsSandboxArgv({ workspaceRoot: chat, fullNetwork: false }, "dir", "cmd.exe");

    // srt-win wants a recorded grant for every --write-root, not just for an ancestor.
    expect(grantKeptSync).toHaveBeenCalledTimes(1);
    expect((grantKeptSync.mock.calls[0]?.[0] as { write: string[] }).write).toEqual([
      path.resolve(chat)
    ]);
  });

  it("a kept grant denies only the secrets the profile grant has not recorded", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize, grantKeptSync } = fakeModules({
      profileState: "current",
      extraExclusions: [".aws", ".ssh"]
    });
    setWindowsSandboxModulesForTest(modules);
    const chats = makeTempDirSync("mokun-win-chats-");
    await prepareWindowsSandboxSession({ workspaceRoot: chats, fullNetwork: false });
    const chat = path.join(chats, "chat-2");
    mkdirSync(chat);

    buildWindowsSandboxArgv({ workspaceRoot: chat, fullNetwork: false }, "dir", "cmd.exe");

    const sessionDenies = (initialize.mock.calls[0]?.[0] as { filesystem: { denyRead: string[] } })
      .filesystem.denyRead;
    const keptDenies = (grantKeptSync.mock.calls[0]?.[0] as { denyRead: string[] }).denyRead;
    expect(keptDenies).not.toContain(path.join(os.homedir(), ".aws"));
    expect(keptDenies).toEqual(sessionDenies);
  });

  it("names a denied directory as one, so a missing one is not created as a file", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession({
      workspaceRoot: makeTempDirSync("mokun-win-denies-"),
      fullNetwork: false
    });
    const { denyRead } = (initialize.mock.calls[0]?.[0] as { filesystem: { denyRead: string[] } })
      .filesystem;
    const home = (...parts: string[]) => path.join(os.homedir(), ...parts);
    expect(denyRead).toContain(home(".ssh") + path.sep);
    expect(denyRead).not.toContain(home(".ssh"));
    expect(denyRead).toContain(home(".netrc"));
    expect(denyRead).toContain(home(".pulumi", "credentials.json"));
  });

  it("grants another project's folder through the async kept grant before its commands", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, grantKept, grantKeptSync } = fakeModules();
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession({
      workspaceRoot: makeTempDirSync("mokun-win-chat-"),
      fullNetwork: false
    });
    const project = makeTempDirSync("mokun-win-project-");
    await prepareWindowsSandboxSession({ workspaceRoot: project, fullNetwork: false });

    expect(grantKept).toHaveBeenCalledTimes(1);
    expect((grantKept.mock.calls[0]?.[0] as { write: string[] }).write).toContain(
      path.resolve(project)
    );
    buildWindowsSandboxArgv({ workspaceRoot: project, fullNetwork: false }, "dir", "cmd.exe");
    expect(grantKeptSync).not.toHaveBeenCalled();
  });

  it("records a failed session setup as the readiness reason and retries later", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules } = fakeModules({ initializeError: new Error("WFP fence absent\ndetail") });
    setWindowsSandboxModulesForTest(modules);

    await prepareWindowsSandboxSession({
      workspaceRoot: makeTempDirSync("mokun-win-ws-"),
      fullNetwork: false
    });
    expect(isWindowsSandboxSessionReady()).toBe(false);
    expect(windowsSandboxSessionError()).toBe("WFP fence absent");
  });

  it("reports a cancelled administrator prompt without an error", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    setWindowsSandboxModulesForTest(fakeModules({ installCancelled: true }).modules);
    await expect(installWindowsSandbox()).resolves.toEqual({ cancelled: true });
  });
});

describe("windows sandbox loopback", () => {
  const input = { workspaceRoot: os.tmpdir(), fullNetwork: false };
  const bindings = (initialize: { mock: { calls: unknown[][] } }) =>
    initialize.mock.calls.map(
      (call) => (call[0] as { network: { allowLocalBinding?: boolean } }).network.allowLocalBinding
    );

  it("asks for loopback open first and keeps it when the install matches", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize, wrap, reset } = fakeModules({ fence: "open" });
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession(input);

    expect(bindings(initialize)).toEqual([true]);
    expect(reset).not.toHaveBeenCalled();
    expect(windowsLoopbackClosed()).toBe(false);
    buildWindowsSandboxArgv(input, "node -v", "bash.exe");
    expect(wrap.mock.calls[0]?.[0]).toMatchObject({ allowLoopback: true });
  });

  it("falls back to closed once on a loopback mismatch and records it", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize, wrap, reset } = fakeModules({ fence: "closed" });
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession(input);

    expect(bindings(initialize)).toEqual([true, false]);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(isWindowsSandboxSessionReady()).toBe(true);
    expect(windowsLoopbackClosed()).toBe(true);
    buildWindowsSandboxArgv(input, "node -v", "bash.exe");
    expect(wrap.mock.calls[0]?.[0]).toMatchObject({ allowLoopback: false });
  });

  it("retries no other initialize error", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, initialize } = fakeModules({ initializeError: new Error("fence absent") });
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession(input);

    expect(initialize).toHaveBeenCalledTimes(1);
    expect(windowsSandboxSessionError()).toBe("fence absent");
  });

  it("installs open and replaces an install the session found closed", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const closed = fakeModules({ fence: "closed" });
    setWindowsSandboxModulesForTest(closed.modules);
    await prepareWindowsSandboxSession(input);
    await installWindowsSandbox();
    expect(closed.install).toHaveBeenCalledTimes(1);
    expect(closed.install.mock.calls[0]?.[0]).toMatchObject({ allowLoopback: true, force: true });
    expect(closed.reset).toHaveBeenCalledTimes(2);
    expect(isWindowsSandboxSessionReady()).toBe(false);

    const open = fakeModules({ fence: "open" });
    setWindowsSandboxModulesForTest(open.modules);
    await prepareWindowsSandboxSession(input);
    await installWindowsSandbox();
    expect(open.install.mock.calls[0]?.[0]).toMatchObject({ allowLoopback: true });
    expect(open.install.mock.calls[0]?.[0]).not.toHaveProperty("force");
  });

  it("retries a refused install with force when the mode was unknown", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, install } = fakeModules({ installConflict: true });
    setWindowsSandboxModulesForTest(modules);
    await expect(installWindowsSandbox()).resolves.toEqual({ cancelled: false });
    expect(install).toHaveBeenCalledTimes(2);
    expect(install.mock.calls[0]?.[0]).not.toHaveProperty("force");
    expect(install.mock.calls[1]?.[0]).toMatchObject({ allowLoopback: true, force: true });
  });

  it("offers the setup again only once the session found loopback closed", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    setWindowsSandboxModulesForTest(fakeModules({ fence: "closed" }).modules);
    const before = await prepareOsShellSandbox(input, { probe: { platform: "win32" } });
    expect(before.ready).toBe(true);
    expect(before).toMatchObject({ canInstall: true, loopbackClosed: true });

    setWindowsSandboxModulesForTest(fakeModules({ fence: "open" }).modules);
    setCachedOsSandboxReadinessForTest(null);
    const open = await prepareOsShellSandbox(input, { probe: { platform: "win32" } });
    expect(open).toMatchObject({ ready: true, canInstall: false });
    expect(open).not.toHaveProperty("loopbackClosed");
  });

  it("names localhost to the model only while the session runs closed", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    setWindowsSandboxModulesForTest(fakeModules({ fence: "closed" }).modules);
    await prepareWindowsSandboxSession(input);
    expect(sandboxEscalateHint("srt-win")).toContain("servers on localhost are not reachable");

    setWindowsSandboxModulesForTest(fakeModules({ fence: "open" }).modules);
    await prepareWindowsSandboxSession(input);
    expect(sandboxEscalateHint("srt-win")).not.toContain("localhost");
  });
});

describe("windows registry proxy ports", () => {
  it("are the library's fence permit range, highest first", () => {
    const [low, high] = DEFAULT_WINDOWS_PROXY_PORT_RANGE;
    expect(WINDOWS_REGISTRY_PROXY_PORTS[0]).toBe(high);
    expect(WINDOWS_REGISTRY_PROXY_PORTS.at(-1)).toBe(low);
    expect(WINDOWS_REGISTRY_PROXY_PORTS).toHaveLength(high - low + 1);
  });
});

describe("windows sandbox profile read and command line", () => {
  const profileOf = () => ({
    workspaceRoot: makeTempDirSync("mokun-win-env-"),
    fullNetwork: false
  });

  it.each([
    ["current", true],
    ["absent", false]
  ])("records a %s profile read grant at session start", async (state, expected) => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    setWindowsSandboxModulesForTest(fakeModules({ profileState: state }).modules);
    await prepareWindowsSandboxSession(profileOf());
    expect(windowsProfileReadCurrent()).toBe(expected);
  });

  it("treats an unreadable grant status as not current", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules } = fakeModules();
    (
      modules.srt as unknown as { getWindowsProfileReadStatusAsync: unknown }
    ).getWindowsProfileReadStatusAsync = async () => {
      throw new Error("status unavailable");
    };
    setWindowsSandboxModulesForTest(modules);
    await prepareWindowsSandboxSession(profileOf());
    expect(isWindowsSandboxSessionReady()).toBe(true);
    expect(windowsProfileReadCurrent()).toBe(false);
  });

  it("retries with the lean environment, once and with one warning, when the command line is too long", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { modules, wrap } = fakeModules();
    // The library's own estimate: every argument counts its length plus 3, limit 30 000.
    wrap.mockImplementation((params: Record<string, unknown>) => {
      const vars = Object.entries(params.setEnvVars as Record<string, string>);
      const size = vars.reduce((n, [k, v]) => n + `--env ${k}=${v}`.length + 3, 0);
      if (size > 30_000) throw Object.assign(new Error("argv too long"), { code: "argv_too_long" });
      return { argv: ["srt-win.exe"], env: { SANDBOX_RUNTIME: "1" } };
    });
    setWindowsSandboxModulesForTest(modules);
    const profile = profileOf();
    await prepareWindowsSandboxSession(profile);
    warn.mockClear();

    const lean = { USERPROFILE: "C:\\Users\\dev", HTTPS_PROXY: "http://127.0.0.1:60089" };
    const full = { ...lean, HUGE_VARIABLE: "x".repeat(31_000) };
    buildWindowsSandboxArgv(profile, "R", "cmd.exe", undefined, full, lean);

    expect(wrap).toHaveBeenCalledTimes(2);
    expect(wrap.mock.calls[1]?.[0]).toMatchObject({ setEnvVars: lean });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("does not hide a command line that is too long with nothing left to drop", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { modules, wrap } = fakeModules();
    wrap.mockImplementation(() => {
      throw Object.assign(new Error("argv too long"), { code: "argv_too_long" });
    });
    setWindowsSandboxModulesForTest(modules);
    const profile = profileOf();
    await prepareWindowsSandboxSession(profile);

    expect(() => buildWindowsSandboxArgv(profile, "R", "cmd.exe", undefined, {})).toThrow(
      /argv too long/
    );
  });
});
