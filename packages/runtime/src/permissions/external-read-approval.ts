import { AsyncLocalStorage } from "node:async_hooks";
import { realpathSync } from "node:fs";

import { isCredentialFilePath } from "../replay/redaction.js";
import { isSandboxSecretPath } from "../tools/shell-sandbox/cache-paths.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * A read tool that names a path outside the workspace and its granted folders
 * is the user's decision: the path-boundary plane asks (a remembered folder
 * answers it), and the permission middleware runs the approved call inside
 * {@link withExternalReadApproval}. The approval is ambient — never a tool
 * argument — so a model cannot grant it to itself, and a caller with no
 * permission channel never has it.
 *
 * Credential stores are outside the question: they are refused, not asked.
 */

/** Keys, dotenv files and tokens (`isCredentialFilePath`), or one of the runtime's / OS credential stores. */
export function isCredentialReadPath(absPath: string): boolean {
  let real = absPath;
  try {
    real = realpathSync(absPath);
  } catch (error) {
    // A path that does not exist yet has only its lexical spelling.
    noteSuppressedError("external-read-approval.realpath", error, "probe");
  }
  return (
    isCredentialFilePath(absPath) || isCredentialFilePath(real) || isSandboxSecretPath(absPath)
  );
}

const approvals = new AsyncLocalStorage<readonly string[]>();

/** Run `fn` with the user's approval to read these absolute paths (none → no approval). */
export function withExternalReadApproval<T>(
  paths: readonly string[],
  fn: () => Promise<T>
): Promise<T> {
  return paths.length > 0 ? approvals.run([...paths], fn) : fn();
}

/** Paths the running call may read beyond its granted folders; never a credential store. */
export function approvedExternalReadRoots(): string[] {
  return (approvals.getStore() ?? []).filter((entry) => !isCredentialReadPath(entry));
}
