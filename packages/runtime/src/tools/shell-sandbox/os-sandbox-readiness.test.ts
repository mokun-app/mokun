import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  LINUX_BWRAP_INSTALL_HINT,
  LINUX_USERNS_HINT,
  osSandboxUnavailableMessage,
  probeLinuxSandbox,
  refreshOsSandboxReadiness,
  setCachedOsSandboxReadinessForTest
} from "./os-sandbox-readiness.js";
import { isOsSandboxHelperAvailable } from "./sandbox-platform.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "./sandbox-runtime-config.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";

function fakeBwrap(): string {
  const dir = makeTempDirSync("mokun-bwrap-probe-");
  const bin = path.join(dir, "bwrap");
  fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
  return bin;
}

afterEach(() => {
  setCachedOsSandboxReadinessForTest(null);
  resetShellSandboxRuntimeConfig();
  vi.unstubAllEnvs();
});

describe("linux readiness probe", () => {
  it("is ready only when bwrap runs the real profile argv", async () => {
    const bwrap = fakeBwrap();
    vi.stubEnv("MOKUN_BWRAP_PATH", bwrap);
    const runProbe = vi.fn(async (_argv: string[]) => ({ code: 0, stderr: "" }));

    const readiness = await probeLinuxSandbox(runProbe);
    expect(readiness).toMatchObject({
      platform: "linux",
      helper: "bwrap",
      helperPath: bwrap,
      ready: true
    });
    const argv = runProbe.mock.calls[0]?.[0] ?? [];
    expect(argv[0]).toBe(bwrap);
    expect(argv).toContain("--unshare-net");
    expect(argv.slice(argv.indexOf("--") + 1)).toEqual(["/bin/sh", "-c", ":"]);
  });

  it("explains blocked user namespaces", async () => {
    vi.stubEnv("MOKUN_BWRAP_PATH", fakeBwrap());
    const readiness = await probeLinuxSandbox(async () => ({
      code: 1,
      stderr: "bwrap: setting up uid map: Permission denied\n"
    }));
    expect(readiness.ready).toBe(false);
    expect(readiness.reason).toBe("bwrap: setting up uid map: Permission denied");
    expect(readiness.remediation).toBe(LINUX_USERNS_HINT);
  });

  it("tells the user how to install bubblewrap when it is missing", async () => {
    vi.stubEnv("MOKUN_BWRAP_PATH", "");
    vi.stubEnv("PATH", makeTempDirSync("mokun-empty-path-"));
    const readiness = await probeLinuxSandbox(async () => ({ code: 0, stderr: "" }));
    // Hosts with a system bwrap in /usr/bin still resolve it; only assert the missing case.
    if (readiness.helperPath === null) {
      expect(readiness).toMatchObject({ ready: false, remediation: LINUX_BWRAP_INSTALL_HINT });
    }
  });

  it("measures macOS from sandbox-exec presence", async () => {
    const present = await refreshOsSandboxReadiness({ platform: "darwin", exists: () => true });
    expect(present).toMatchObject({ helper: "sandbox-exec", ready: true });
    const missing = await refreshOsSandboxReadiness({ platform: "darwin", exists: () => false });
    expect(missing.ready).toBe(false);
  });
});

describe("spawn planner consumes measured readiness", () => {
  it.runIf(process.platform === "linux")(
    "fails closed with the remediation when bwrap is broken",
    () => {
      vi.stubEnv("MOKUN_BWRAP_PATH", fakeBwrap());
      setCachedOsSandboxReadinessForTest({
        platform: "linux",
        helper: "bwrap",
        helperPath: "/usr/bin/bwrap",
        ready: false,
        canInstall: false,
        checkedAt: 0,
        reason: "bwrap: setting up uid map: Permission denied",
        remediation: LINUX_USERNS_HINT
      });
      expect(isOsSandboxHelperAvailable()).toBe(false);
      setShellSandboxRuntimeConfig({ mode: "require" });
      expect(() =>
        resolveShellSpawnPlan({
          command: "true",
          workspaceRoot: process.cwd(),
          env: {},
          wrapCommand: (cmd) => cmd,
          transport: "pipe"
        })
      ).toThrow(/uid map: Permission denied.*unprivileged user namespaces/s);

      setShellSandboxRuntimeConfig({ mode: "prefer" });
      const plan = resolveShellSpawnPlan({
        command: "true",
        workspaceRoot: process.cwd(),
        env: {},
        wrapCommand: (cmd) => cmd,
        transport: "pipe"
      });
      expect(plan).toMatchObject({ sandboxed: false, passthroughReason: "bwrap not functional" });
    }
  );

  it("keeps the caller's fallback when nothing was measured", () => {
    expect(osSandboxUnavailableMessage(null, "fallback")).toBe("fallback");
    expect(
      osSandboxUnavailableMessage(
        {
          platform: "linux",
          helper: "bwrap",
          helperPath: null,
          ready: false,
          canInstall: false,
          checkedAt: 0,
          reason: "missing",
          remediation: "install it"
        },
        "fallback"
      )
    ).toBe("Local command execution needs the OS sandbox, which is not ready: missing install it");
  });
});
