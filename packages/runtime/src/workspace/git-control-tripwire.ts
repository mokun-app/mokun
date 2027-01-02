/**
 * Tripwire on the repository's git control surface.
 *
 * The OS sandbox lets the agent's shell write `.git/config`, `.git/hooks/*` and
 * `info/attributes`; git then runs what they name wherever it runs outside
 * that fence. The tripwire keeps, per repository, the fingerprint the user
 * (or the first look at the repository) accepted and compares it with the
 * files as they are NOW whenever the host is about to run git. It is lazy on
 * purpose: nothing has to watch a foreground command, a background task or a
 * file tool — whoever wrote a control file, the next comparison sees it.
 *
 *  - the git tool refuses to run while the surface differs from the accepted
 *    one, unless the user approved exactly this fingerprint (the permission
 *    middleware asks; `withGitControlApproval` carries the answer to the call);
 *  - host inspect calls never ask: while it differs, they switch every
 *    configured filter driver off instead.
 *
 * State is per repository (the real git dir), not per session: an approval the
 * user gave in one chat holds for the others on the same repository. Linked
 * worktrees have a git dir each and one config: what was accepted of that file
 * in one holds in all of them. With a
 * store (`git-control-store.ts`) the accepted fingerprint also survives a
 * restart, so the first look after one compares instead of accepting.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import {
  adoptOwnWrites,
  controlIsInert,
  controlRunsProjectCode,
  diffControl,
  digestOfControl,
  filterNeutralizingSettings,
  locateGitDirs,
  readGitControl,
  statKeyOf,
  summarizeControlChanges,
  type GitControlSnapshot,
  type GitDirs
} from "./git-control-fingerprint.js";
import type { GitControlStore } from "./git-control-store.js";
import { foreignConfigKeys, keysBesideUpstream } from "./git-control-config.js";

export interface GitControlChange {
  /** The repository (its git dir) the change belongs to. */
  repository: string;
  /** `+ added`, `~ changed`, `- removed` control files against the accepted fingerprint. */
  changes: readonly string[];
  /** Digest of the current fingerprint: what an approval is bound to. */
  digest: string;
  snapshot: GitControlSnapshot;
}

interface RepositoryState {
  /** The git dir this one shares its config with (its own, but for a linked worktree). */
  commonDir: string;
  accepted: GitControlSnapshot;
  observed: { snapshot: GitControlSnapshot; statKey: string };
  /** Digest of the accepted fingerprint last written to the store. */
  persisted?: string;
}

/** The snapshot label of the repository's config. */
const SHARED_CONFIG = "config";

const approvals = new AsyncLocalStorage<GitControlChange>();

/** Run `fn` with the user's approval of exactly `change` (no approval when undefined). */
export function withGitControlApproval<T>(
  change: GitControlChange | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return change ? approvals.run(change, fn) : fn();
}

/** What a tool call sees when the surface changed and no approval covers it. */
export function gitControlRefusal(change: GitControlChange): string {
  return JSON.stringify({
    success: false,
    error:
      `git was not run: the repository's git control files changed since they were last accepted ` +
      `(${summarizeControlChanges(change.changes)}). Hooks, filters and config commands run ` +
      `programs, so the user has to approve these changes first — tell the user instead of retrying.`
  });
}

export interface GitControlTripwire {
  /** The change since the accepted fingerprint; null when none, no repository, or first sight. */
  check: (cwd: string) => GitControlChange | null;
  /** Make `change` the accepted fingerprint. */
  accept: (change: GitControlChange) => void;
  /** `-c` settings that stop configured filter drivers while the surface is changed. */
  neutralizingSettings: (cwd: string) => string[];
  /** null when git may run: nothing changed, or the ambient approval covers exactly this change. */
  gate: (cwd: string) => string | null;
  /** Whether git here would start a hook or filter the repository names (`controlRunsProjectCode`); true outside a repository. */
  runsProjectCode: (cwd: string) => boolean;
  /**
   * Run `fn` behind the gate. A call the gate let through (accepted state, or
   * a change the user approved) starts from an accepted state; of what changed
   * while it ran, only the config bookkeeping a git command writes about itself
   * (an upstream, a remote added) is accepted, so the next call does not ask
   * about it. A hook or any other key written meanwhile stays a difference, and
   * a refused call re-accepts nothing.
   */
  run: <T>(cwd: string, fn: () => Promise<T>, refuse: (message: string) => T) => Promise<T>;
  /**
   * Run a shell command the user allowed. Of what changed while it ran, only an
   * upstream (`git push -u`, `git branch -u`) is accepted: that is what the
   * command was allowed for. A difference that was open before stays open.
   */
  runAllowedCommand: <T>(cwd: string, fn: () => Promise<T>) => Promise<T>;
}

/** What a tripwire knows: the accepted state per repository and where it comes from. */
interface TripwireMemory {
  repositories: Map<string, RepositoryState>;
  listConfig: (cwd: string) => string;
  store: (() => GitControlStore | undefined) | undefined;
  claim: ((dirs: GitDirs, inert: () => boolean) => void) | undefined;
}

function setAccepted(
  memory: TripwireMemory,
  repository: string,
  state: RepositoryState,
  snapshot: GitControlSnapshot
): void {
  state.accepted = snapshot;
  const target = memory.store?.();
  const digest = digestOfControl(snapshot);
  if (!target || state.persisted === digest) return;
  state.persisted = digest;
  target.save(repository, snapshot);
}

/** The config file all worktrees of a repository share, as accepted in one of them, holds in the others. */
function shareAcceptedConfig(memory: TripwireMemory, repository: string): void {
  const from = memory.repositories.get(repository);
  const digest = from?.accepted.files.get(SHARED_CONFIG);
  const values = from?.accepted.settings.get(SHARED_CONFIG);
  if (!from || !digest || !values) return;
  for (const [sibling, state] of memory.repositories) {
    if (sibling === repository || state.commonDir !== from.commonDir) continue;
    if (state.accepted.files.get(SHARED_CONFIG) === digest) continue;
    setAccepted(memory, sibling, state, {
      ...state.accepted,
      files: new Map(state.accepted.files).set(SHARED_CONFIG, digest),
      settings: new Map(state.accepted.settings).set(SHARED_CONFIG, values)
    });
  }
}

/**
 * The files are read again until the set of files read matches the set whose
 * stat was taken beforehand: a write landing during a read then always shows
 * on the next look.
 */
function readStable(memory: TripwireMemory, dirs: GitDirs, previous: readonly string[]) {
  const listing = () => memory.listConfig(dirs.toplevel);
  let watched = previous;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const statKey = statKeyOf(watched);
    const snapshot = readGitControl(dirs, listing);
    if (snapshot.watched.join("\0") === watched.join("\0")) return { snapshot, statKey };
    watched = snapshot.watched;
  }
  return { snapshot: readGitControl(dirs, listing), statKey: "" };
}

/** The repository at `cwd` as it is now; the first look accepts it (or what the store kept). */
function observeRepository(
  memory: TripwireMemory,
  cwd: string
): { repository: string; state: RepositoryState } | null {
  const dirs = locateGitDirs(cwd);
  if (!dirs) return null;
  memory.claim?.(dirs, () =>
    controlIsInert(readGitControl(dirs, () => memory.listConfig(dirs.toplevel)))
  );
  const known = memory.repositories.get(dirs.gitDir);
  if (known && statKeyOf(known.observed.snapshot.watched) === known.observed.statKey) {
    return { repository: dirs.gitDir, state: known };
  }
  const observed = readStable(memory, dirs, known?.observed.snapshot.watched ?? []);
  if (known) {
    known.observed = observed;
    return { repository: dirs.gitDir, state: known };
  }
  const stored = memory.store?.()?.load(dirs.gitDir);
  const state: RepositoryState = {
    commonDir: dirs.commonDir,
    accepted: stored ? adoptOwnWrites(stored, observed.snapshot) : observed.snapshot,
    observed
  };
  memory.repositories.set(dirs.gitDir, state);
  setAccepted(memory, dirs.gitDir, state, state.accepted);
  return { repository: dirs.gitDir, state };
}

/**
 * `listConfig(cwd)` returns `git config --list --show-origin -z` for the repository at `cwd`.
 * `claim` sees each repository before it is read, with whether its control files are inert
 * (the Windows sandbox hands back a repository it created: `windows-repo-ownership.ts`).
 */
export function createGitControlTripwire(
  listConfig: (cwd: string) => string,
  store?: () => GitControlStore | undefined,
  claim?: (dirs: GitDirs, inert: () => boolean) => void
): GitControlTripwire {
  const memory: TripwireMemory = { repositories: new Map(), listConfig, store, claim };
  const observe = (cwd: string) => observeRepository(memory, cwd);

  function check(cwd: string): GitControlChange | null {
    const seen = observe(cwd);
    if (!seen) return null;
    const { snapshot } = seen.state.observed;
    const changes = diffControl(seen.state.accepted, snapshot);
    return changes.length === 0
      ? null
      : { repository: seen.repository, changes, digest: digestOfControl(snapshot), snapshot };
  }

  function accept(change: GitControlChange): void {
    const state = memory.repositories.get(change.repository);
    if (!state) return;
    setAccepted(memory, change.repository, state, change.snapshot);
    shareAcceptedConfig(memory, change.repository);
  }

  function gate(cwd: string): string | null {
    const change = check(cwd);
    if (!change) return null;
    const approved = approvals.getStore();
    if (approved?.repository === change.repository && approved.digest === change.digest) {
      accept(change);
      return null;
    }
    return gitControlRefusal(change);
  }

  async function run<T>(
    cwd: string,
    fn: () => Promise<T>,
    refuse: (message: string) => T
  ): Promise<T> {
    const refusal = gate(cwd);
    if (refusal !== null) return refuse(refusal);
    return runAdopting(cwd, fn, foreignConfigKeys);
  }

  async function runAdopting<T>(
    cwd: string,
    fn: () => Promise<T>,
    foreignKeys: typeof foreignConfigKeys
  ): Promise<T> {
    const before = observe(cwd)?.state.observed.snapshot;
    try {
      return await fn();
    } finally {
      const seen = observe(cwd);
      if (seen && before) {
        const adopted = adoptOwnWrites(before, seen.state.observed.snapshot, foreignKeys);
        setAccepted(memory, seen.repository, seen.state, adopted);
        shareAcceptedConfig(memory, seen.repository);
      }
    }
  }

  return {
    check,
    accept,
    gate,
    run,
    runAllowedCommand: (cwd, fn) => (check(cwd) ? fn() : runAdopting(cwd, fn, keysBesideUpstream)),
    neutralizingSettings(cwd) {
      const change = check(cwd);
      return change ? filterNeutralizingSettings(change.snapshot.filterDrivers) : [];
    },
    runsProjectCode(cwd) {
      const seen = observe(cwd);
      return seen ? controlRunsProjectCode(seen.state.observed.snapshot) : true;
    }
  };
}
