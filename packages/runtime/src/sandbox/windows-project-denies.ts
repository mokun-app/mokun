/**
 * The per-spawn read and write denies the sandbox account's ACEs carry for a
 * project.
 */
import path from "node:path";
import type { ShellSandboxProfileInput } from "./types.js";
import { readableCredentialFiles } from "./committed-credentials.js";
import {
  credentialRoots,
  findCredentialFiles,
  findUnscannedCredentialDirectories
} from "./credential-deny.js";
import { existsSync, readdirSync } from "node:fs";
import {
  canonicalizeSandboxPath,
  resolveMokunStateProtection,
  rootsInsideMokunState,
  resolveDeferredWriteDenials
} from "./cache-paths.js";
import { gitProtectedPaths } from "./git-protected-paths.js";
import { isAtomicTempSibling } from "../utils/atomic-write.js";
import {
  projectConsentPaths,
  checkpointStorePath,
  readOnlyFilePaths
} from "./project-protected-paths.js";
import { windowsWritableRoots, isCovered } from "./windows-sandbox-session.js";

/**
 * Build `{argv, env}` for one sandboxed spawn. `command` runs inside the
 * sandbox through `shell` (Git Bash when installed machine-wide, else cmd).
 * Must be spawned with `{ shell: false }` and the returned env.
 */
/**
 * Per-spawn denies the account's ACEs carry: the credential files present now
 * (read), and for writes the git control entries, the rewind store, what
 * runs later (startup folder, `PATH`) inside a write root, and the entries of
 * Mokun's config dir that are not (or hold) a write root (reads of the same
 * entries are denied unless a command legitimately reads them). The sandbox
 * account has no right on the rest of the user's files, so Mokun's config is
 * reachable only when a write root such as the home grants it. A deny ACE needs
 * an existing target, so a file created later is not covered.
 */
export function windowsProjectDenies(input: ShellSandboxProfileInput): {
  denyRead: string[];
  denyWrite: string[];
} {
  const widened = readableCredentialFiles(input);
  const credentialFiles = credentialRoots(input)
    .filter((root) => existsSync(root))
    .flatMap((root) => {
      const resolved = path.resolve(root);
      // A walk cut short cannot list the credential files below it: deny those directories whole.
      return [...findCredentialFiles(resolved), ...findUnscannedCredentialDirectories(resolved)];
    })
    .filter((file) => !widened.has(canonicalizeSandboxPath(file)));
  const writable = windowsWritableRoots(input);
  const git = gitProtectedPaths(input.workspaceRoot);
  const state = resolveMokunStateProtection(writable);
  const stateEntries = state.directories.flatMap((dir) => {
    if (!existsSync(dir)) return [];
    // An atomic write's temp sibling is gone by the time srt-win stamps it, which
    // then leaves a placeholder file of that name behind in the user's config dir.
    return readdirSync(dir)
      .filter((name) => !isAtomicTempSibling(name))
      .map((name) => path.join(dir, name))
      .filter(
        (entry) =>
          !state.writableInside.some((root) => isCovered(entry, [root]) || isCovered(root, [entry]))
      );
  });
  // Mokun's config entries are unreadable too, except what a sandboxed command
  // legitimately reads (skill packages, tool prefixes, its own roots). A deny
  // ACE is inherited and beats a grant, so an entry that holds a readable root
  // stays readable as a whole.
  const readable = [
    ...state.readableInside,
    ...rootsInsideMokunState(state.directories, [input.workspaceRoot, ...credentialRoots(input)])
  ];
  const stateUnreadable = stateEntries.filter(
    (entry) => !readable.some((root) => isCovered(entry, [root]) || isCovered(root, [entry]))
  );
  const denyRead = [...credentialFiles, ...stateUnreadable];
  const consent = projectConsentPaths(input.workspaceRoot);
  const workspaceDenies =
    input.workspaceWritable === false
      ? []
      : [
          ...git.dirs,
          ...git.files,
          checkpointStorePath(input.workspaceRoot).store,
          ...consent.dirs,
          ...consent.files
        ];
  const denyWrite = [
    ...workspaceDenies,
    ...resolveDeferredWriteDenials(workspaceDenies.length > 0 ? [input.workspaceRoot] : []),
    ...readOnlyFilePaths(input.readOnlyFiles),
    ...stateEntries
  ].filter((target) => existsSync(target));
  return { denyRead: [...new Set(denyRead)], denyWrite: [...new Set(denyWrite)] };
}
