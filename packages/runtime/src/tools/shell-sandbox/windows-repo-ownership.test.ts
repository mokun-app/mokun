import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import type { GitDirs } from "../git-control-fingerprint.js";
import {
  createRepositoryOwnershipClaim,
  type RepositoryOwnershipDeps
} from "./windows-repo-ownership.js";

const SANDBOX = "S-1-5-21-1-2-3-1003";
const USER = "S-1-5-21-1-2-3-1001";

function repository(): GitDirs {
  const toplevel = makeTempDirSync("sandbox-repo-");
  const gitDir = path.join(toplevel, ".git");
  mkdirSync(gitDir);
  return { toplevel, gitDir, commonDir: gitDir };
}

function harness(owners: Record<string, string>, overrides: Partial<RepositoryOwnershipDeps> = {}) {
  const calls = { owned: [] as string[], probes: 0, lines: [] as string[] };
  const deps: RepositoryOwnershipDeps = {
    accounts: () => ({ sandboxSid: SANDBOX, userSid: USER, covers: () => true }),
    gitAccepts: () => false,
    ownersOf: (paths) => {
      calls.probes += 1;
      return paths.map((target) => owners[target] ?? null);
    },
    setOwner: (target, sid) => {
      calls.owned.push(target);
      owners[target] = sid;
    },
    log: (line) => calls.lines.push(line),
    ...overrides
  };
  return { claim: createRepositoryOwnershipClaim(deps), calls, owners };
}

describe("createRepositoryOwnershipClaim", () => {
  it("hands an inert repository the sandbox created back to the user, once", () => {
    const dirs = repository();
    const { claim, calls, owners } = harness({ [dirs.toplevel]: USER, [dirs.gitDir]: SANDBOX });
    claim(dirs, () => true);
    expect(calls.owned).toEqual([dirs.gitDir]);
    expect(owners[dirs.gitDir]).toBe(USER);
    claim(dirs, () => true);
    expect(calls.probes).toBe(1);
  });

  it("leaves a sandbox-made repository whose control files run programs to git's refusal", () => {
    const dirs = repository();
    const { claim, calls } = harness({ [dirs.toplevel]: SANDBOX, [dirs.gitDir]: SANDBOX });
    claim(dirs, () => false);
    expect(calls.owned).toEqual([]);
    expect(calls.lines.join("\n")).toContain("run programs");
  });

  it("touches nothing git already accepts, nothing outside the sandbox's roots, nothing without a session", () => {
    const dirs = repository();
    const owners = { [dirs.toplevel]: SANDBOX, [dirs.gitDir]: SANDBOX };
    const accepted = harness({ ...owners }, { gitAccepts: () => true });
    accepted.claim(dirs, () => true);
    const outside = harness(
      { ...owners },
      {
        accounts: () => ({ sandboxSid: SANDBOX, userSid: USER, covers: () => false })
      }
    );
    outside.claim(dirs, () => true);
    const noSession = harness({ ...owners }, { accounts: () => null });
    noSession.claim(dirs, () => true);
    for (const run of [accepted, outside, noSession]) {
      expect(run.calls.owned).toEqual([]);
      expect(run.calls.probes).toBe(0);
    }
  });

  it("looks again at a repository deleted and created anew, and leaves another user's alone", () => {
    const dirs = repository();
    const { claim, calls, owners } = harness({
      [dirs.toplevel]: USER,
      [dirs.gitDir]: "S-1-5-21-9-9-9-1500"
    });
    claim(dirs, () => true);
    expect(calls.owned).toEqual([]);
    rmSync(dirs.gitDir, { recursive: true });
    // A new birth time even where the file system hands the inode out again.
    const later = Date.now() + 5;
    while (Date.now() < later);
    mkdirSync(dirs.gitDir);
    owners[dirs.gitDir] = SANDBOX;
    claim(dirs, () => true);
    expect(calls.owned).toEqual([dirs.gitDir]);
  });
});
