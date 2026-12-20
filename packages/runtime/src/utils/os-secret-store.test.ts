import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MOKUN_SECRET_SERVICE, type SecretCommandRunner } from "./os-secret-core.js";
import { createSecretServiceStore } from "./os-secret-linux.js";
import { createMacosKeychainStore } from "./os-secret-macos.js";
import { createMemorySecretStore, resolveOsSecretStore, sealingStore } from "./os-secret-store.js";
import { writeLocalKeySecretConsent } from "./secret-store-consent.js";
import { createWindowsDpapiStore } from "./os-secret-windows.js";

type Call = { command: string; args: string[]; stdin?: string };

function recordingRunner(
  respond: (call: Call) => { code: number; stdout?: string; stderr?: string }
): { run: SecretCommandRunner; calls: Call[] } {
  const calls: Call[] = [];
  const run: SecretCommandRunner = async (command, args, stdin) => {
    const call = { command, args, ...(stdin !== undefined ? { stdin } : {}) };
    calls.push(call);
    const result = respond(call);
    return { code: result.code, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  return { run, calls };
}

describe("macOS keychain store (security CLI, never the real keychain)", () => {
  it("writes values through stdin, never argv", async () => {
    const { run, calls } = recordingRunner(() => ({ code: 0 }));
    const store = createMacosKeychainStore(run);
    await store.set("mcp-oauth-data-key", "ab12");
    expect(calls[0]!.args).toEqual(["-i"]);
    expect(calls[0]!.stdin).toBe(
      `add-generic-password -U -s ${MOKUN_SECRET_SERVICE} -a mcp-oauth-data-key -w ab12\n`
    );
    expect(calls[0]!.args.join(" ")).not.toContain("ab12");
  });

  it("maps not-found to undefined and duplicates to add() === false", async () => {
    const { run } = recordingRunner((call) =>
      call.args[0] === "find-generic-password" ? { code: 44 } : { code: 45 }
    );
    const store = createMacosKeychainStore(run);
    expect(await store.get("acct")).toBeUndefined();
    expect(await store.add("acct", "ff")).toBe(false);
  });

  it("refuses values that could break the interactive command line", async () => {
    const { run, calls } = recordingRunner(() => ({ code: 0 }));
    const store = createMacosKeychainStore(run);
    await expect(store.set("acct", "a b")).rejects.toThrow(/short base64\/hex/);
    await expect(store.set("acct;rm", "ff")).rejects.toThrow(/account/);
    expect(calls).toHaveLength(0);
  });
});

describe("Secret Service store (secret-tool)", () => {
  it("stores from stdin and looks up by attributes", async () => {
    const { run, calls } = recordingRunner((call) =>
      call.args[0] === "lookup" ? { code: 0, stdout: "cafe\n" } : { code: 0 }
    );
    const store = createSecretServiceStore("/usr/bin/secret-tool", run);
    await store.set("acct", "cafe");
    expect(calls[0]!.stdin).toBe("cafe");
    expect(calls[0]!.args).toContain("service");
    expect(await store.get("acct")).toBe("cafe");
  });

  it("treats an empty failed lookup as missing", async () => {
    const { run } = recordingRunner(() => ({ code: 1 }));
    expect(await createSecretServiceStore("secret-tool", run).get("acct")).toBeUndefined();
  });

  it("gives lookup and store time for the keyring's unlock prompt", async () => {
    const timeouts: Array<number | undefined> = [];
    const run: SecretCommandRunner = async (_command, args, _stdin, timeoutMs) => {
      timeouts.push(timeoutMs);
      return { code: 0, stdout: args[0] === "lookup" ? "cafe\n" : "", stderr: "" };
    };
    const store = createSecretServiceStore("secret-tool", run);
    await store.set("acct", "cafe");
    await store.get("acct");
    expect(timeouts).toHaveLength(2);
    for (const timeout of timeouts) expect(timeout).toBeGreaterThanOrEqual(60_000);
  });
});

describe("resolveOsSecretStore", () => {
  const home = "/Users/someone";
  const base = { homeDir: home, accountHomeDir: home, fileExists: () => true };

  it("uses the keychain on macOS with the account's own HOME", () => {
    expect(resolveOsSecretStore({ ...base, env: {}, platform: "darwin" })?.kind).toBe(
      "macos-keychain"
    );
  });

  it("falls back to the file when forced or when HOME is redirected", () => {
    expect(
      resolveOsSecretStore({ ...base, env: { MOKUN_SECRET_STORE: "file" }, platform: "darwin" })
    ).toBeNull();
    expect(
      resolveOsSecretStore({ ...base, homeDir: "/tmp/eval-home", env: {}, platform: "darwin" })
    ).toBeNull();
    expect(
      resolveOsSecretStore({ ...base, env: { MOKUN_SECRET_STORE: "file" }, platform: "win32" })
    ).toBeNull();
  });

  it("uses DPAPI on Windows through the system PowerShell, else the file", () => {
    const seen: string[] = [];
    const store = resolveOsSecretStore({
      ...base,
      env: { SystemRoot: "C:\\Windows" },
      platform: "win32",
      configDir: "C:\\Users\\someone\\AppData\\Roaming\\mokun",
      fileExists: (file) => {
        seen.push(file);
        return true;
      }
    });
    expect(store?.kind).toBe("windows-dpapi");
    expect(seen).toContain("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(
      resolveOsSecretStore({ ...base, env: {}, platform: "win32", fileExists: () => false })
    ).toBeNull();
  });

  it("needs a session bus and secret-tool on Linux", () => {
    expect(
      resolveOsSecretStore({ ...base, env: { PATH: "/usr/bin" }, platform: "linux" })
    ).toBeNull();
    expect(
      resolveOsSecretStore({
        ...base,
        env: { PATH: "/usr/bin", DBUS_SESSION_BUS_ADDRESS: "unix:path=/x" },
        platform: "linux"
      })?.kind
    ).toBe("secret-service");
  });
});

describe("Windows DPAPI store (powershell.exe, faked)", () => {
  /** Stand-in for DPAPI: "seals" by hex-encoding with a fixed prefix. */
  function fakePowershell(): { run: SecretCommandRunner; calls: Call[] } {
    return recordingRunner((call) => {
      const script = call.args.at(-1) ?? "";
      const input = (call.stdin ?? "").trim();
      if (script.includes("ConvertFrom-SecureString")) {
        return { code: 0, stdout: `01000000d08c9ddf${Buffer.from(input).toString("hex")}\r\n` };
      }
      return {
        code: 0,
        stdout: `${Buffer.from(input.slice("01000000d08c9ddf".length), "hex").toString("utf8")}\r\n`
      };
    });
  }

  it("seals through stdin with constant scripts and round-trips the value", async () => {
    const dir = makeTempDirSync("mokun-dpapi-");
    const { run, calls } = fakePowershell();
    const store = createWindowsDpapiStore("powershell.exe", dir, run);
    expect(await store.get("mcp-oauth-data-key")).toBeUndefined();
    await store.set("mcp-oauth-data-key", "c2VjcmV0");
    expect(await store.get("mcp-oauth-data-key")).toBe("c2VjcmV0");
    const file = path.join(dir, "mcp-oauth-data-key.dpapi");
    expect(readFileSync(file, "utf8")).not.toContain("c2VjcmV0");
    for (const call of calls) {
      expect(call.args.slice(0, 3)).toEqual(["-NoProfile", "-NonInteractive", "-Command"]);
      expect(call.args.join(" ")).not.toContain("c2VjcmV0");
      expect(call.args.join(" ")).not.toContain(dir);
    }
  });

  it("creates only once: a second add() keeps the first key", async () => {
    const dir = makeTempDirSync("mokun-dpapi-");
    const { run } = fakePowershell();
    const store = createWindowsDpapiStore("powershell.exe", dir, run);
    expect(await store.add("acct", "Zmlyc3Q")).toBe(true);
    expect(await store.add("acct", "c2Vjb25k")).toBe(false);
    expect(await store.get("acct")).toBe("Zmlyc3Q");
  });

  it("writes nothing when sealing fails and rejects bad accounts", async () => {
    const dir = makeTempDirSync("mokun-dpapi-");
    const { run } = recordingRunner(() => ({ code: 1, stderr: "DPAPI unavailable" }));
    const store = createWindowsDpapiStore("powershell.exe", dir, run);
    await expect(store.set("acct", "ff")).rejects.toThrow(/DPAPI seal failed/);
    expect(existsSync(path.join(dir, "acct.dpapi"))).toBe(false);
    await expect(store.get("..\\evil")).rejects.toThrow(/account/);
  });
});

describe("sealingStore", () => {
  const realHome = { homeDir: "/home/alice", accountHomeDir: "/home/alice" };

  it("prefers the OS store", () => {
    const os = createMemorySecretStore();
    expect(sealingStore(os, makeTempDirSync("mokun-sealing-"), { ...realHome, env: {} })).toBe(os);
  });

  it("keeps secrets in memory until the user agreed to local sealing", () => {
    const dir = makeTempDirSync("mokun-sealing-");
    const input = { ...realHome, env: {} };
    expect(sealingStore(null, dir, input)).toBeNull();
    writeLocalKeySecretConsent(dir, false);
    expect(sealingStore(null, dir, input)).toBeNull();
    writeLocalKeySecretConsent(dir, true);
    expect(sealingStore(null, dir, input)?.kind).toBe("local-key");
  });

  it("seals locally for MOKUN_SECRET_STORE=file and in a redirected home", () => {
    const dir = makeTempDirSync("mokun-sealing-");
    expect(
      sealingStore(null, dir, { ...realHome, env: { MOKUN_SECRET_STORE: "file" } })?.kind
    ).toBe("local-key");
    expect(
      sealingStore(null, dir, { homeDir: "/tmp/eval-home", accountHomeDir: "/home/alice", env: {} })
        ?.kind
    ).toBe("local-key");
  });
});
