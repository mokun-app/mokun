/** `git commit` behind the git tool: the author identity, what gets staged, and a stopped hook. */

import {
  GIT_LOCAL_CEILING_MS,
  gitDeadline,
  gitHookDeadline,
  harnessCutMs
} from "../../platform/learned-exec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { runHostProgram } from "../../workspace/host-git.js";
import { globalGitIdentityEnv } from "../host-git-identity.js";
import { gitErrorDetail, outputTail, refTip, retryWait, stoppedByHarness } from "./git-failure.js";

const commitDeadline = () => gitHookDeadline("commit", GIT_LOCAL_CEILING_MS);

/**
 * What a commit needs from git itself: `git var` fails exactly when no author
 * identity can be derived, so the check runs before anything is staged.
 */
const IDENTITY_MISSING =
  "git has no author identity here (user.name / user.email). Ask the user for the name and " +
  "e-mail address to commit as, then commit again with authorName and authorEmail — never " +
  "invent one. It is used for that commit only; no git config is written.";

/**
 * The identity the user gave for a commit (`authorName` / `authorEmail`), as
 * git's own variables: null unless both are there and the address has an `@`.
 */
export function authorIdentityEnv(args: Record<string, unknown>): Record<string, string> | null {
  const name = typeof args.authorName === "string" ? args.authorName.trim() : "";
  const email = typeof args.authorEmail === "string" ? args.authorEmail.trim() : "";
  if (!name || !email.includes("@")) return null;
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email
  };
}

/** git's own wording when author or committer cannot be derived. */
const IDENTITY_UNKNOWN_RE =
  /identity unknown|empty ident name|unable to auto-detect (?:email|name)/i;

async function identityResolves(workspaceRoot: string, env: Record<string, string>) {
  try {
    for (const variable of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
      await runHostProgram("git", ["var", variable], {
        cwd: workspaceRoot,
        learn: gitDeadline("var", 5000),
        env
      });
    }
    return true;
  } catch (error) {
    noteSuppressedError("git-commit.gitCommit.identity", error, "probe");
    return false;
  }
}

/**
 * Env that gives the commit an identity: none when git already resolves one
 * (`{}`), the account's global `user.name` / `user.email` when the process
 * cannot see them, the identity the user gave for this commit, or null when
 * no identity exists anywhere.
 */
async function resolveCommitIdentity(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<Record<string, string> | null> {
  if (await identityResolves(workspaceRoot, {})) return {};
  const recovered = await globalGitIdentityEnv(workspaceRoot);
  if (recovered && (await identityResolves(workspaceRoot, recovered))) return recovered;
  const given = authorIdentityEnv(args);
  return given && (await identityResolves(workspaceRoot, given)) ? given : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
}

export async function gitCommit(workspaceRoot: string, args: Record<string, unknown>) {
  const message = typeof args.message === "string" ? args.message : "";
  let headBefore: string | undefined;
  try {
    if (!message) throw new Error("Commit requires 'message'");
    const identityEnv = await resolveCommitIdentity(workspaceRoot, args);
    if (!identityEnv) return JSON.stringify({ success: false, error: IDENTITY_MISSING });
    const paths = stringList(args.paths);
    if (paths.length > 0) {
      await runHostProgram("git", ["add", "--", ...paths], {
        cwd: workspaceRoot,
        learn: gitDeadline("add", 10_000)
      });
    } else if (args.stageAll === true) {
      await runHostProgram("git", ["add", "."], {
        cwd: workspaceRoot,
        learn: gitDeadline("add", 10_000)
      });
    }
    headBefore = await refTip(workspaceRoot, "HEAD");
    // With paths the commit holds exactly those, whatever else was staged before.
    const { stdout } = await runHostProgram(
      "git",
      ["commit", "-m", message, ...(paths.length > 0 ? ["--", ...paths] : [])],
      {
        cwd: workspaceRoot,
        learn: commitDeadline(),
        env: identityEnv
      }
    );
    return JSON.stringify({ success: true, message, output: stdout.trim() });
  } catch (error) {
    const cutMs = harnessCutMs(error);
    if (cutMs !== undefined && headBefore !== undefined) {
      const head = await refTip(workspaceRoot, "HEAD");
      const committed = head !== "" && head !== headBefore;
      const stopped = stoppedByHarness(cutMs, committed);
      if (committed) return JSON.stringify({ success: true, message, output: "", head, stopped });
      const hookOutput = outputTail(error);
      return JSON.stringify({
        success: false,
        error:
          `Git commit was stopped by the harness after ${cutMs} ms while a hook or git was still running; ` +
          `no commit was created.${retryWait(commitDeadline(), cutMs)}${hookOutput ? `\n${hookOutput}` : ""}`,
        stopped
      });
    }
    const msg = gitErrorDetail(error);
    if (IDENTITY_UNKNOWN_RE.test(msg))
      return JSON.stringify({ success: false, error: IDENTITY_MISSING });
    return JSON.stringify({ success: false, error: `Git commit failed: ${msg}` });
  }
}
