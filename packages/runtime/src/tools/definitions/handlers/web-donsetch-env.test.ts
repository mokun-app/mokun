import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { mokunConfigDir } from "../../../utils/config-dir.js";
import { donsetchEnv } from "../../web/web-donsetch.js";
import {
  alignDonsetchGhostProfileWithPinnedChrome,
  chromiumUsernsSandboxDenied,
  donsetchCacheDir,
  ensureGhostChromeLauncher,
  pinGhostChrome,
  redirectDonsetchState
} from "../../web/web-donsetch-ghost.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const TRACKED = [
  "MOKUN_DONSETCH_PERSIST",
  "MOKUN_DONSETCH_STATE_DIR",
  "DONGHOST_CHROME",
  "PLAYWRIGHT_BROWSERS_PATH"
] as const;

const saved: Partial<Record<(typeof TRACKED)[number], string | undefined>> = {};

function pin(key: (typeof TRACKED)[number], value: string | undefined): void {
  if (!(key in saved)) saved[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  for (const key of TRACKED) {
    if (!(key in saved)) continue;
    const previous = saved[key];
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    delete saved[key];
  }
});

describe("donsetchEnv state control", () => {
  it("keeps the subprocess stateless by default", () => {
    const env = donsetchEnv();
    expect(env.DONSEEK_NO_DISK_STATE).toBe("1");
  });

  it("enables persistence only on the explicit opt-in env", () => {
    pin("MOKUN_DONSETCH_PERSIST", "1");
    const env = donsetchEnv();
    expect(env.DONSEEK_NO_DISK_STATE).toBeUndefined();
  });

  it("redirects the learning state into the Mokun app-data dir", () => {
    pin("MOKUN_DONSETCH_STATE_DIR", undefined);
    const env = donsetchEnv();
    expect(env.HOME).toBe(path.join(mokunConfigDir(), "donsetch-home"));
  });

  it("honors an explicit state-dir override", () => {
    pin("MOKUN_DONSETCH_STATE_DIR", "/tmp/state");
    const env = donsetchEnv();
    expect(env.HOME).toBe("/tmp/state");
  });

  it("honors an explicit DONGHOST_CHROME override", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    pin("MOKUN_DONSETCH_STATE_DIR", home);
    pin("DONGHOST_CHROME", "/custom/chrome");
    const env = donsetchEnv();
    const pinned = env.DONGHOST_CHROME ?? "";
    if (process.platform === "darwin" || process.platform === "linux") {
      expect(readFileSync(pinned, "utf8")).toContain("exec '/custom/chrome' ");
    } else {
      expect(pinned).toBe("/custom/chrome");
    }
  });

  it("pins Playwright Chrome for Testing so ghost-dom does not exec system Chrome", () => {
    const root = makeTempDirSync("mokun-donsetch-chrome-");
    const exe = path.join(
      root,
      "chromium-1234",
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
    );
    mkdirSync(path.dirname(exe), { recursive: true });
    writeFileSync(exe, "fake");
    pin("PLAYWRIGHT_BROWSERS_PATH", root);
    pin("DONGHOST_CHROME", undefined);
    pin("MOKUN_DONSETCH_STATE_DIR", makeTempDirSync("mokun-donsetch-home-"));
    const env = donsetchEnv();
    const pinned = env.DONGHOST_CHROME ?? "";
    const target = pinned === exe ? pinned : readFileSync(pinned, "utf8");
    expect(target).toContain(exe);
    expect(target).not.toContain("/Applications/Google Chrome.app");
    rmSync(root, { recursive: true, force: true });
  });

  it("rotates a ghost-profile written by a different Chrome binary", () => {
    const cache = path.join(makeTempDirSync("mokun-donsetch-home-"), "donsetch");
    const profile = path.join(cache, "ghost-profile");
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, "Last Version"), "152.0.7977.75");
    alignDonsetchGhostProfileWithPinnedChrome(cache, "/pw/Google Chrome for Testing");
    expect(existsSync(profile)).toBe(false);
    expect(existsSync(path.join(cache, "ghost-profile.prev"))).toBe(true);
    expect(readFileSync(path.join(cache, ".mokun-donghost-chrome"), "utf8")).toBe(
      "/pw/Google Chrome for Testing"
    );
    mkdirSync(profile, { recursive: true });
    writeFileSync(path.join(profile, "Last Version"), "151.0.7922.34");
    alignDonsetchGhostProfileWithPinnedChrome(cache, "/pw/Google Chrome for Testing");
    expect(readFileSync(path.join(profile, "Last Version"), "utf8")).toBe("151.0.7922.34");
  });
});

describe("donsetch state per platform", () => {
  it("keeps the state under the redirected HOME on macOS", () => {
    const env: NodeJS.ProcessEnv = {};
    redirectDonsetchState(env, "/state", "darwin");
    expect(donsetchCacheDir(env, "darwin")).toBe(
      path.join("/state", "Library", "Caches", "donsetch")
    );
  });

  it("replaces the user's XDG cache on Linux, so the state cannot land in it", () => {
    const env: NodeJS.ProcessEnv = { XDG_CACHE_HOME: "/home/someone/.cache" };
    redirectDonsetchState(env, "/state", "linux");
    expect(env.HOME).toBe("/state");
    expect(donsetchCacheDir(env, "linux")).toBe(path.join("/state", ".cache", "donsetch"));
  });

  it("finds the Windows state in Local AppData, which HOME does not move", () => {
    const env: NodeJS.ProcessEnv = { LOCALAPPDATA: "C:\\Users\\someone\\AppData\\Local" };
    redirectDonsetchState(env, "C:\\state", "win32");
    expect(env.XDG_CACHE_HOME).toBeUndefined();
    expect(donsetchCacheDir(env, "win32")).toBe("C:\\Users\\someone\\AppData\\Local\\donsetch");
  });

  it("rotates the Linux ghost profile where donsetch keeps it", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const env: NodeJS.ProcessEnv = { DONGHOST_CHROME: "/opt/chrome" };
    redirectDonsetchState(env, home, "linux");
    const profile = path.join(home, ".cache", "donsetch", "ghost-profile");
    mkdirSync(profile, { recursive: true });
    pinGhostChrome(env, "linux", () => false);
    expect(existsSync(path.join(home, ".cache", "donsetch", "ghost-profile.prev"))).toBe(true);
    expect(env.DONGHOST_CHROME).toBe(path.join(home, "bin", "mokun-ghost-chrome"));
  });

  it("turns Chromium's sandbox off only where the kernel denies it user namespaces", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const allowed: NodeJS.ProcessEnv = { DONGHOST_CHROME: "/opt/chrome" };
    redirectDonsetchState(allowed, home, "linux");
    pinGhostChrome(allowed, "linux", () => false);
    expect(allowed.DONGHOST_NO_SANDBOX).toBeUndefined();

    const denied: NodeJS.ProcessEnv = { DONGHOST_CHROME: "/opt/chrome" };
    redirectDonsetchState(denied, home, "linux");
    pinGhostChrome(denied, "linux", () => true);
    expect(denied.DONGHOST_NO_SANDBOX).toBe("1");

    const mac: NodeJS.ProcessEnv = { DONGHOST_CHROME: "/pw/chrome" };
    redirectDonsetchState(mac, home, "darwin");
    pinGhostChrome(mac, "darwin", () => true);
    expect(mac.DONGHOST_NO_SANDBOX).toBeUndefined();
  });

  it("reads the user-namespace denial from the kernel settings", () => {
    const sysctl =
      (values: Record<string, string>) =>
      (file: string): string | undefined =>
        values[file];
    expect(chromiumUsernsSandboxDenied(sysctl({}))).toBe(false);
    expect(
      chromiumUsernsSandboxDenied(
        sysctl({ "/proc/sys/kernel/apparmor_restrict_unprivileged_userns": "1" })
      )
    ).toBe(true);
    expect(
      chromiumUsernsSandboxDenied(
        sysctl({
          "/proc/sys/kernel/apparmor_restrict_unprivileged_userns": "0",
          "/proc/sys/user/max_user_namespaces": "50293"
        })
      )
    ).toBe(false);
    expect(
      chromiumUsernsSandboxDenied(sysctl({ "/proc/sys/kernel/unprivileged_userns_clone": "0" }))
    ).toBe(true);
    expect(chromiumUsernsSandboxDenied(sysctl({ "/proc/sys/user/max_user_namespaces": "0" }))).toBe(
      true
    );
  });
});

describe("ensureGhostChromeLauncher", () => {
  it("launches Chromium with the mock keychain on macOS (no keychain dialog under the redirected HOME)", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const launcher = ensureGhostChromeLauncher(
      home,
      "/pw/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "darwin"
    );
    expect(launcher).toBe(path.join(home, "bin", "mokun-ghost-chrome"));
    expect(readFileSync(launcher!, "utf8")).toContain(
      "exec '/pw/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' \"$@\" '--use-mock-keychain' "
    );
    expect(statSync(launcher!).mode & 0o111).not.toBe(0);
  });

  it("keeps the macOS browser out of the Dock and off the screen, after donsetch's own switches", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const script = readFileSync(ensureGhostChromeLauncher(home, "/a/chrome", "darwin")!, "utf8");
    const afterDonsetchArgs = script.slice(script.indexOf('"$@"'));
    expect(afterDonsetchArgs).toContain("'--headless=new'");
    expect(afterDonsetchArgs).toContain("'--screen-info={1920x1080 workAreaTop=25}'");
    expect(afterDonsetchArgs).toContain("'--window-position=0,25'");
    expect(afterDonsetchArgs).toContain("'--window-size=1920,1055'");
  });

  it("forwards donsetch's arguments and the switches as separate words through the shell", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const fake = path.join(home, "print-args");
    writeFileSync(fake, '#!/bin/sh\nfor a in "$@"; do printf \'%s\\n\' "$a"; done\n', {
      mode: 0o755
    });
    const launcher = ensureGhostChromeLauncher(home, fake, "darwin")!;
    const args = execFileSync(launcher, ["--user-agent=Mozilla/5.0 (Macintosh)", "about:blank"], {
      encoding: "utf8"
    })
      .trim()
      .split("\n");
    expect(args).toEqual([
      "--user-agent=Mozilla/5.0 (Macintosh)",
      "about:blank",
      "--use-mock-keychain",
      "--headless=new",
      "--screen-info={1920x1080 workAreaTop=25}",
      "--window-position=0,25",
      "--window-size=1920,1055"
    ]);
  });

  it("answers donsetch's --version probe from the bundle without starting the browser", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const contents = path.join(home, "Sample Browser.app", "Contents");
    mkdirSync(path.join(contents, "MacOS"), { recursive: true });
    writeFileSync(
      path.join(contents, "Info.plist"),
      '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n' +
        "\t<key>CFBundleName</key>\n\t<string>Sample Browser</string>\n" +
        "\t<key>CFBundleShortVersionString</key>\n\t<string>201.0.4321.5</string>\n" +
        "</dict>\n</plist>\n"
    );
    const started = path.join(home, "started");
    const browser = path.join(contents, "MacOS", "Sample Browser");
    writeFileSync(browser, `#!/bin/sh\ntouch '${started}'\necho launched\n`, { mode: 0o755 });
    const launcher = ensureGhostChromeLauncher(home, browser, "darwin")!;

    const probe = execFileSync(
      launcher,
      ["--version", "--headless=new", "--user-data-dir=/tmp/probe", "--no-first-run"],
      { encoding: "utf8" }
    );
    expect(probe).toBe("Sample Browser 201.0.4321.5 \n");
    expect(existsSync(started)).toBe(false);

    expect(execFileSync(launcher, ["--remote-debugging-port=0"], { encoding: "utf8" })).toBe(
      "launched\n"
    );
    expect(existsSync(started)).toBe(true);
  });

  it("lets the browser answer the probe when the binary sits in no app bundle", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const script = readFileSync(ensureGhostChromeLauncher(home, "/a/chrome", "darwin")!, "utf8");
    expect(script).not.toContain("--version");
  });

  it("stays headful on Linux, where donsetch has its own virtual display", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const launcher = ensureGhostChromeLauncher(home, "/opt/chrome", "linux");
    expect(readFileSync(launcher!, "utf8")).not.toContain("--headless");
  });

  it("uses the basic password store on Linux and quotes the path for the shell", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    const launcher = ensureGhostChromeLauncher(home, "/opt/it's chrome", "linux");
    expect(readFileSync(launcher!, "utf8")).toContain(
      "exec '/opt/it'\\''s chrome' \"$@\" '--password-store=basic'"
    );
  });

  it("rewrites the launcher when the pinned binary changes", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    ensureGhostChromeLauncher(home, "/a/chrome", "darwin");
    const launcher = ensureGhostChromeLauncher(home, "/b/chrome", "darwin");
    expect(readFileSync(launcher!, "utf8")).toContain("exec '/b/chrome' ");
  });

  it("pins the plain binary where no credential store prompts (Windows)", () => {
    const home = makeTempDirSync("mokun-donsetch-home-");
    expect(ensureGhostChromeLauncher(home, "C:/chrome.exe", "win32")).toBeNull();
  });
});
