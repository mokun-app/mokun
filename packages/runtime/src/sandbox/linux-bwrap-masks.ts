/**
 * The masks and read-only rebinds of the bwrap profile: home entries, secrets,
 * credential files and what a command may not rewrite.
 */
import type { ShellSandboxProfileInput } from "./types.js";
import {
  resolveSandboxSecretDenyPaths,
  canonicalizeSandboxPath,
  resolveDeferredWriteDenials
} from "./cache-paths.js";
import { isDockerAuthConfigPath } from "./docker-socket.js";
import { homeReadMaskTargets, isDirectory } from "./home-read-confinement.js";
import { existsSync } from "node:fs";
import { readableCredentialFiles } from "./committed-credentials.js";
import {
  credentialRoots,
  findCredentialFiles,
  findUnscannedCredentialDirectories
} from "./credential-deny.js";
import { gitProtectedPaths } from "./git-protected-paths.js";
import {
  projectConsentPaths,
  checkpointStorePath,
  readOnlyFilePaths
} from "./project-protected-paths.js";

/**
 * Home entries masked by default: every top-level dot-entry nothing opened
 * (`home-read-confinement.ts`), so an unknown secret store is hidden. The Docker
 * opt-in opens the registry auth file it asks for.
 */
function buildHomeReadMasks(input: ShellSandboxProfileInput, roots: readonly string[]): string[] {
  const dockerAuth = input.dockerAccess
    ? resolveSandboxSecretDenyPaths().files.filter(isDockerAuthConfigPath)
    : [];
  return homeReadMaskTargets({
    ...(input.pathEnv ? { pathEnv: input.pathEnv } : {}),
    toolchains: !input.readRoots,
    ...(input.dockerAccess ? { dockerAccess: true } : {}),
    grantedRoots: [
      ...roots,
      ...dockerAuth,
      ...(input.readRoots ?? []),
      ...(input.extraReadOnlyPaths ?? [])
    ]
  });
}

/** The masks laid so far, and which targets the state tmpfs already hides. */
interface MaskPlan {
  argv: string[];
  masked: Set<string>;
  hiddenByState(target: string): boolean;
}

function maskPlanFor(state: {
  directories: readonly string[];
  boundBack: readonly string[];
}): MaskPlan {
  const within = (target: string, root: string) => target === root || target.startsWith(`${root}/`);
  // Mokun's state is an empty read-only tmpfs (buildMokunStateMountArgs): a mask
  // or rebind laid on a host path inside it cannot create its mount point, and
  // one on the directory itself would wipe what was bound back. A root bound
  // back into it (readable or writable) is a mount of its own and keeps every
  // protection mount inside it.
  const hiddenByState = (target: string) =>
    state.directories.some((dir) => within(target, dir)) &&
    !state.boundBack.some((root) => within(target, root));
  return { argv: [], masked: new Set<string>(), hiddenByState };
}

function maskHomeReads(
  plan: MaskPlan,
  input: ShellSandboxProfileInput,
  roots: readonly string[]
): void {
  const { argv, masked, hiddenByState } = plan;
  for (const target of buildHomeReadMasks(input, roots)) {
    if (hiddenByState(target)) continue;
    masked.add(target);
    argv.push(...(isDirectory(target) ? ["--tmpfs", target] : ["--ro-bind", "/dev/null", target]));
  }
  // The walk into a closed folder stops at a depth: a root named below a mask
  // comes back over it, ahead of the secret and credential masks.
  for (const root of input.extraReadOnlyPaths ?? []) {
    const canonical = canonicalizeSandboxPath(root);
    if ([...masked].some((dir) => canonical.startsWith(`${dir}/`)) && existsSync(canonical)) {
      argv.push("--ro-bind", canonical, canonical);
    }
  }
}

function maskSecrets(plan: MaskPlan, input: ShellSandboxProfileInput): void {
  const { argv, masked, hiddenByState } = plan;
  const secrets = resolveSandboxSecretDenyPaths();
  for (const dir of secrets.directories) {
    const canonical = canonicalizeSandboxPath(dir);
    if (masked.has(canonical) || hiddenByState(canonical) || !existsSync(canonical)) continue;
    masked.add(canonical);
    argv.push("--tmpfs", canonical);
  }
  for (const file of secrets.files) {
    if (input.dockerAccess && isDockerAuthConfigPath(file)) {
      // Lifted from the masks; under read confinement /home is empty again.
      if (input.readRoots && existsSync(file)) argv.push("--ro-bind", file, file);
      continue;
    }
    const canonical = canonicalizeSandboxPath(file);
    if (masked.has(canonical) || hiddenByState(canonical) || !existsSync(canonical)) continue;
    masked.add(canonical);
    argv.push("--ro-bind", "/dev/null", canonical);
  }
}

/**
 * bwrap has no path patterns: a credential file that exists now is masked with
 * /dev/null. One created during the run is not (the mask is a mount, set up
 * before the command starts).
 */
function maskCredentialFiles(plan: MaskPlan, input: ShellSandboxProfileInput): void {
  const { argv, masked, hiddenByState } = plan;
  const widened = readableCredentialFiles(input);
  for (const root of credentialRoots(input)) {
    const canonicalRoot = canonicalizeSandboxPath(root);
    if (!canonicalRoot || !existsSync(canonicalRoot)) continue;
    for (const file of findCredentialFiles(canonicalRoot)) {
      if (masked.has(file) || widened.has(file) || hiddenByState(file)) continue;
      masked.add(file);
      argv.push("--ro-bind", "/dev/null", file);
    }
    // A walk cut short cannot list the credential files below it: close those directories whole.
    for (const dir of findUnscannedCredentialDirectories(canonicalRoot)) {
      if (masked.has(dir) || hiddenByState(dir)) continue;
      masked.add(dir);
      argv.push("--tmpfs", dir, "--remount-ro", dir);
    }
  }
}

/** Binds each existing target over itself read-only, unless it is already masked. */
function bindReadOnly(plan: MaskPlan, targets: readonly string[]): void {
  const { argv, masked, hiddenByState } = plan;
  for (const target of targets) {
    if (masked.has(target) || hiddenByState(target) || !existsSync(target)) continue;
    masked.add(target);
    argv.push("--ro-bind", target, target);
  }
}

/**
 * The git control entries run later outside the sandbox and the rewind store is
 * trusted by /rewind; a mounted path cannot be renamed or replaced either (a
 * store that does not exist yet cannot be bound).
 */
function projectControlTargets(workspace: string): string[] {
  const { dirs, files } = gitProtectedPaths(workspace);
  const consent = projectConsentPaths(workspace);
  return [
    ...dirs,
    ...files,
    checkpointStorePath(workspace).store,
    ...consent.dirs,
    ...consent.files
  ];
}

/**
 * Masks and read-only rebinds placed after every writable bind, so they also
 * cover a protected path inside a writable root (workspace = home). A missing
 * path has nothing to leak, and bwrap cannot create a mount point on the
 * read-only `/` view.
 */
export function buildProtectionMasks(
  input: ShellSandboxProfileInput,
  workspace: string,
  writable: ReadonlySet<string>,
  state: { directories: readonly string[]; boundBack: readonly string[] }
): string[] {
  const plan = maskPlanFor(state);
  maskHomeReads(plan, input, [...writable, workspace]);
  maskSecrets(plan, input);
  maskCredentialFiles(plan, input);
  if (input.workspaceWritable !== false) bindReadOnly(plan, projectControlTargets(workspace));
  // Project documents kept In context sit inside a writable folder; a
  // read-only bind of the file over itself also stops unlink and rename.
  bindReadOnly(plan, readOnlyFilePaths(input.readOnlyFiles));
  // A read-only rebind of a deferred-execution location inside a writable
  // root (workspace = home); a path that does not exist yet cannot be bound.
  bindReadOnly(plan, resolveDeferredWriteDenials([...writable]));
  return plan.argv;
}
