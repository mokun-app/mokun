import { spawn } from "node:child_process";
import path from "node:path";
import { childInput } from "./child-input.js";

export type OsSecretStoreKind =
  "macos-keychain" | "secret-service" | "windows-dpapi" | "local-key" | "memory";

export interface OsSecretStore {
  readonly kind: OsSecretStoreKind;
  get(account: string): Promise<string | undefined>;
  /** Create-or-replace. */
  set(account: string, value: string): Promise<void>;
  /** Create only; resolves `false` when the account already holds a value. */
  add(account: string, value: string): Promise<boolean>;
}

export interface SecretCommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type SecretCommandRunner = (
  command: string,
  args: string[],
  stdin?: string,
  timeoutMs?: number
) => Promise<SecretCommandResult>;

/** Keychain service / Secret Service attribute shared by every runtime secret. */
export const MOKUN_SECRET_SERVICE = "Mokun";
// @provenance design
const COMMAND_TIMEOUT_MS = 15_000;
const SAFE_ACCOUNT = /^[A-Za-z0-9._-]{1,128}$/;
/** Values pass through `security -i` as one token: no quoting, no spaces. */
const SAFE_VALUE = /^[A-Za-z0-9+/=_-]{1,1024}$/;

export function assertAccount(account: string): void {
  if (!SAFE_ACCOUNT.test(account)) throw new Error(`Invalid secret account name: ${account}`);
}

export function assertValue(value: string): void {
  if (!SAFE_VALUE.test(value)) {
    throw new Error("Secret value must be a short base64/hex token (≤1024 chars)");
  }
}

/**
 * Run one platform secret command; the secret rides stdin / stdout, never
 * argv. `timeoutMs` is longer for commands that wait on a system dialog.
 */
export function runSecretCommand(
  command: string,
  args: string[],
  stdin?: string,
  timeoutMs: number = COMMAND_TIMEOUT_MS
): Promise<SecretCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(command)} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
    childInput(child, "os-secret").end(stdin ?? "");
  });
}

export const defaultRunner: SecretCommandRunner = (command, args, stdin, timeoutMs) =>
  runSecretCommand(command, args, stdin, timeoutMs);
