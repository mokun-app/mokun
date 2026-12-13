import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "./atomic-write.js";
import {
  assertAccount,
  assertValue,
  defaultRunner,
  type OsSecretStore,
  type SecretCommandRunner
} from "./os-secret-core.js";

/**
 * Constant scripts — no value, path or account is ever interpolated into the
 * command line; the secret rides stdin, the sealed blob stdout.
 * `ConvertFrom-SecureString` without `-Key` seals with CurrentUser DPAPI.
 */
const DPAPI_PROTECT_SCRIPT =
  "$v=[Console]::In.ReadToEnd().Trim(); ConvertTo-SecureString -String $v -AsPlainText -Force | ConvertFrom-SecureString";
const DPAPI_UNPROTECT_SCRIPT =
  "$b=[Console]::In.ReadToEnd().Trim(); $s=ConvertTo-SecureString -String $b; [System.Net.NetworkCredential]::new('', $s).Password";
/** A DPAPI SecureString export is one hex string. */
const DPAPI_BLOB = /^[0-9a-fA-F]{16,}$/;

function powershellArgs(script: string): string[] {
  return ["-NoProfile", "-NonInteractive", "-Command", script];
}

/** Raw CurrentUser DPAPI unprotect: base64 in (stdin), base64 out (stdout). */
const DPAPI_UNPROTECT_BYTES_SCRIPT =
  "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser')))";

/** The built-in Windows PowerShell of this system. */
export function windowsPowershellPath(env: NodeJS.ProcessEnv = process.env): string {
  const systemRoot = (env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows").trim();
  return path.win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/**
 * Unprotect a DPAPI blob another application sealed for this Windows login
 * (e.g. a Chromium profile's cookie key). The bytes ride stdin / stdout.
 */
export async function windowsDpapiUnprotect(
  blob: Buffer,
  run: SecretCommandRunner = defaultRunner
): Promise<Buffer> {
  const result = await run(
    windowsPowershellPath(),
    powershellArgs(DPAPI_UNPROTECT_BYTES_SCRIPT),
    blob.toString("base64")
  );
  if (result.code !== 0) {
    throw new Error(`DPAPI unprotect failed (${result.code}): ${result.stderr.trim()}`);
  }
  return Buffer.from(result.stdout.trim(), "base64");
}

/**
 * Windows: each account is one DPAPI blob file. Only this Windows login can
 * unseal it (copying the file to another account or machine yields nothing).
 */
export function createWindowsDpapiStore(
  powershell: string,
  blobDir: string,
  run: SecretCommandRunner = defaultRunner
): OsSecretStore {
  const blobPath = (account: string): string => path.join(blobDir, `${account}.dpapi`);
  const seal = async (value: string): Promise<string> => {
    const result = await run(powershell, powershellArgs(DPAPI_PROTECT_SCRIPT), value);
    const blob = result.stdout.trim();
    if (result.code !== 0 || !DPAPI_BLOB.test(blob)) {
      throw new Error(`DPAPI seal failed (${result.code}): ${result.stderr.trim()}`);
    }
    return blob;
  };
  return {
    kind: "windows-dpapi",
    async get(account) {
      assertAccount(account);
      const file = blobPath(account);
      if (!existsSync(file)) return undefined;
      const blob = readFileSync(file, "utf8").trim();
      if (!DPAPI_BLOB.test(blob)) throw new Error(`DPAPI blob for ${account} is malformed`);
      const result = await run(powershell, powershellArgs(DPAPI_UNPROTECT_SCRIPT), blob);
      if (result.code !== 0) {
        throw new Error(`DPAPI unseal failed (${result.code}): ${result.stderr.trim()}`);
      }
      const value = result.stdout.trim();
      return value || undefined;
    },
    async set(account, value) {
      assertAccount(account);
      assertValue(value);
      writeFileAtomic(blobPath(account), await seal(value));
    },
    async add(account, value) {
      assertAccount(account);
      assertValue(value);
      const blob = await seal(value);
      mkdirSync(blobDir, { recursive: true });
      try {
        // Exclusive create: two runtimes minting the first key keep one value.
        writeFileSync(blobPath(account), blob, { encoding: "utf8", flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    }
  };
}
