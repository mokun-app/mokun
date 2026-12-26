/**
 * The paths beside git's own control entries the shell may not write: the
 * rewind store, the project consent files, read-only files and the user's agent
 * definitions.
 */
import path from "node:path";
import os from "node:os";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import {
  LEGACY_CHECKPOINT_STORE_SEGMENTS,
  SANDBOX_LOCKED_CONSENT_ENTRIES
} from "../utils/path-identity.js";
import { commandWritesInside } from "./command-write-targets.js";
import {
  hasAdjacentSegments,
  absoluteSegments,
  isInsideSegments
} from "./command-path-segments.js";
import { mokunConfigDir } from "../utils/config-dir.js";

/**
 * The rewind store (pre-images, trash, run manifests). The runtime writes it
 * from the host process, never from a sandboxed command, and /rewind trusts
 * what is in it, so the shell may not touch it. `harnessDir` (`.mokun`) only
 * loses `file-write-unlink`: the store cannot be renamed away with its parent,
 * while the runtime's other files in it (tool output, mockups) stay writable.
 */
export function checkpointStorePath(workspaceRoot: string): { harnessDir: string; store: string } {
  const store = path.join(
    canonicalizeSandboxPath(workspaceRoot),
    ...LEGACY_CHECKPOINT_STORE_SEGMENTS
  );
  return { harnessDir: path.dirname(store), store };
}

/**
 * The project files a later run trusts as consent, rules or settings and that
 * git does not own ({@link SANDBOX_LOCKED_CONSENT_ENTRIES}: agent definitions and
 * the local settings / permission layers). The shell may not write them (only
 * Mokun's own editors do, from the host process). The shared, committed layers
 * stay writable here so checkout / stash / merge work; their content is guarded
 * by the settings seal and the hook trust digest. `parents` only lose `file-write-unlink`
 * where the adapter can express that, so an entry cannot be renamed away with
 * its folder and recreated. Seatbelt denies an entry that does not exist yet;
 * bwrap and the Windows ACLs can only cover entries that exist (a bind or an ACE
 * needs a target), which is what {@link commandNamesProjectConsentFiles} backs up.
 */
export function projectConsentPaths(workspaceRoot: string): {
  dirs: string[];
  files: string[];
  parents: string[];
} {
  const root = canonicalizeSandboxPath(workspaceRoot);
  const at = (kind: "file" | "dir") =>
    SANDBOX_LOCKED_CONSENT_ENTRIES.filter((entry) => entry.kind === kind).map((entry) =>
      path.join(root, ...entry.segments)
    );
  const dirs = at("dir");
  const files = at("file");
  return {
    dirs,
    files,
    parents: [...new Set([...dirs, ...files].map((entry) => path.dirname(entry)))]
  };
}

/**
 * Every spelling of the files that stay read-only under a writable root, for
 * the adapters to deny: the path as granted and its resolved form, so a link
 * to the file is covered too. Seatbelt denies a file that is not there yet; bwrap
 * and the Windows ACLs can only cover one that exists.
 */
export function readOnlyFilePaths(files: readonly string[] | undefined): string[] {
  return [
    ...new Set((files ?? []).flatMap((file) => [path.resolve(file), canonicalizeSandboxPath(file)]))
  ];
}

/**
 * A command line that writes one of the project consent files (see
 * {@link projectConsentPaths}); reading it passes. A courtesy where no OS sandbox
 * encloses the command, not a guarantee: path text only, so built paths,
 * `python -c`, `awk`, `tar -C` and `git -C` pass. The content gates are the boundary.
 */
export function commandNamesProjectConsentFiles(command: string): boolean {
  return commandWritesInside(command, (word) =>
    SANDBOX_LOCKED_CONSENT_ENTRIES.some(({ segments }) =>
      hasAdjacentSegments(word.segments, [segments[0]!], segments[1]!)
    )
  );
}

/**
 * The user's own agent folders (`<configDir>/agents`, `~/.claude/agents`). No
 * OS rule encloses them in every layout (a workspace may be the home folder), so
 * a command that writes in them is refused whether or not a sandbox runs. Plain
 * reads (`cat`, `ls`, `grep`, `cp agents/a.md .`) pass: the refusal needs a write
 * target inside the folder, not just a mutating word.
 */
export function commandNamesUserAgentDefinitions(command: string): boolean {
  const roots = [
    path.join(mokunConfigDir(), "agents"),
    path.join(os.homedir(), ".claude", "agents")
  ].map(absoluteSegments);
  return commandWritesInside(
    command,
    (word) => word.rooted && roots.some((root) => isInsideSegments(word.segments, root))
  );
}
