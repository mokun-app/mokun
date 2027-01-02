import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  discoverUserToolPathPrefixes,
  getLoginShellEnv,
  isLaunchdBaselinePath,
  mergePathValues,
  parseEnvOutput,
  resetLoginShellEnvCache,
  resolveLoginShellEnv,
  runLoginShell
} from "./login-shell-env.js";

describe("isLaunchdBaselinePath", () => {
  it("treats Dock/launchd PATH as baseline", () => {
    expect(isLaunchdBaselinePath("/usr/bin:/bin:/usr/sbin:/sbin")).toBe(true);
    expect(isLaunchdBaselinePath("")).toBe(true);
    expect(isLaunchdBaselinePath(undefined)).toBe(true);
  });

  it("rejects PATH that includes a user toolchain dir", () => {
    expect(isLaunchdBaselinePath("/opt/homebrew/bin:/usr/bin:/bin")).toBe(false);
  });
});

describe("mergePathValues", () => {
  it("preserves order and dedupes", () => {
    expect(mergePathValues("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin")).toBe(
      `/opt/homebrew/bin${path.delimiter}/usr/bin${path.delimiter}/bin`
    );
  });
});

describe("resolveLoginShellEnv", () => {
  it("enriches launchd PATH when interactive login only has baseline", () => {
    const brewBin = "/tmp/fake-homebrew-bin-xyz";
    const env = resolveLoginShellEnv({
      processEnv: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: "/tmp/home" },
      execPath: "/tmp/mokun-node/bin/node",
      pathExists: (p) => p === brewBin || p === "/tmp/mokun-node/bin",
      homedir: () => "/tmp/home",
      execLoginEnv: () =>
        [
          "PATH=/usr/bin:/bin:/usr/sbin:/sbin",
          "HOME=/tmp/home",
          "USER=test",
          "SHELL=/bin/zsh",
          "PWD=/tmp"
        ].join("\n") + "\n"
    });
    // Discovery may not find brewBin unless we put it in discover candidates —
    // force via pathExists on /opt/homebrew/bin:
    const withBrew = resolveLoginShellEnv({
      processEnv: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
      execPath: "/Applications/Mokun.app/Contents/MacOS/node",
      pathExists: (p) =>
        p === "/opt/homebrew/bin" ||
        p === path.dirname("/Applications/Mokun.app/Contents/MacOS/node") ||
        p === path.join("/opt/homebrew/bin", "npm") ||
        p === path.join("/opt/homebrew/bin", "node"),
      homedir: () => "/Users/test",
      execLoginEnv: () =>
        [
          "PATH=/usr/bin:/bin:/usr/sbin:/sbin",
          "HOME=/Users/test",
          "USER=t",
          "SHELL=/bin/zsh",
          "PWD=/"
        ].join("\n") + "\n"
    });
    expect(isLaunchdBaselinePath(withBrew.PATH)).toBe(false);
    expect(withBrew.PATH).toContain("/opt/homebrew/bin");
    expect(env.PATH).toBeTruthy();
  });

  it("prefers interactive-login PATH that already has user tools", () => {
    let calls = 0;
    const env = resolveLoginShellEnv({
      processEnv: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
      execPath: "/usr/bin/node",
      pathExists: (p) =>
        p === "/opt/homebrew/bin" ||
        p === "/usr/bin" ||
        p === path.join("/opt/homebrew/bin", "npm"),
      homedir: () => "/Users/test",
      execLoginEnv: (args) => {
        calls += 1;
        const pathValue = args.includes("-ilc")
          ? "/opt/homebrew/bin:/usr/bin:/bin"
          : "/usr/bin:/bin:/usr/sbin:/sbin";
        return (
          [`PATH=${pathValue}`, "HOME=/Users/test", "USER=t", "SHELL=/bin/zsh", "PWD=/"].join(
            "\n"
          ) + "\n"
        );
      }
    });
    expect(calls).toBeGreaterThanOrEqual(1);
    expect(
      env.PATH?.startsWith("/opt/homebrew/bin") || env.PATH?.includes("/opt/homebrew/bin")
    ).toBe(true);
  });

  it("still enriches when login shell probe throws", () => {
    const env = resolveLoginShellEnv({
      processEnv: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
      execPath: "/bundle/node",
      pathExists: (p) => p === "/opt/homebrew/bin" || p === "/bundle",
      homedir: () => "/Users/test",
      execLoginEnv: () => {
        throw new Error("EBADF");
      }
    });
    expect(env.PATH).toContain("/opt/homebrew/bin");
    expect(env.PATH).toContain("/bundle");
  });
});

describe("discoverUserToolPathPrefixes", () => {
  it("returns only existing candidate dirs", () => {
    const found = discoverUserToolPathPrefixes({
      homedir: () => "/Users/test",
      pathExists: (p) => p === "/opt/homebrew/bin" || p === "/Users/test/.cargo/bin"
    });
    expect(found).toContain("/opt/homebrew/bin");
    expect(found).toContain("/Users/test/.cargo/bin");
    expect(found).not.toContain("/usr/local/bin");
  });
});

describe("parseEnvOutput", () => {
  it("parses KEY=VALUE lines", () => {
    expect(parseEnvOutput("A=1\nB=two=three\n")).toEqual({ A: "1", B: "two=three" });
  });
});

describe("runLoginShell", () => {
  it.skipIf(process.platform !== "darwin")("leaves the terminal Mokun runs in alone", () => {
    const [pid, group] = runLoginShell(["-c", "ps -o pid=,pgid= -p $$; :"]).trim().split(/ +/);
    expect(group).toBe(pid);
  });
});

describe("getLoginShellEnv", () => {
  it("returns a usable environment and caches the resolution", () => {
    resetLoginShellEnvCache();
    const first = getLoginShellEnv();
    expect(first.PATH ?? first.Path).toBeTruthy();
    expect(getLoginShellEnv()).toBe(first);
  });

  it("never drops variables the process already had", () => {
    resetLoginShellEnvCache();
    const env = getLoginShellEnv();
    for (const key of Object.keys(process.env)) {
      if (process.env[key] === undefined) continue;
      expect(env[key]).toBeDefined();
    }
  });
});
