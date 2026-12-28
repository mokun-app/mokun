import { describe, expect, it } from "vitest";
import { shellAllowSegments } from "../../permissions/shell-rule-match.js";
import {
  coverableShellSegments,
  isShellCommandAllowed,
  resolveAllowedCommandsForSettingsUpdate
} from "./shell-allowlist-policy.js";

describe("the gate both allow planes open with", () => {
  it.each(["cat $(rm -rf /)", "ls `whoami`", "echo 'open", "cat notes > ~/out.txt", "   ", ""])(
    "refuses %j for the prefix list and the settings rules alike",
    (command) => {
      expect(coverableShellSegments(command)).toBeUndefined();
      expect(shellAllowSegments(command)).toBeUndefined();
      expect(isShellCommandAllowed(command, ["cat", "ls", "echo", command])).toBe(false);
    }
  );

  it("hands both planes the same segments; the rule plane only collapses spaces", () => {
    expect(coverableShellSegments("npm   test && ls  -la")).toEqual(["npm   test", "ls  -la"]);
    expect(shellAllowSegments("npm   test && ls  -la")).toEqual(["npm test", "ls -la"]);
    expect(isShellCommandAllowed("npm   test", ["npm test"])).toBe(false);
  });
});

describe("shell-allowlist-policy", () => {
  it("allows exact full compound commands and per-segment prefixes", () => {
    const command = `cd /tmp/project && pnpm install --ignore-scripts`;
    expect(isShellCommandAllowed(command, [command])).toBe(true);
    expect(isShellCommandAllowed(command, ["cd", "pnpm"])).toBe(true);
    expect(isShellCommandAllowed(command, ["cd"])).toBe(false);
  });

  it("answers a push only where the prefix names it", () => {
    const pushes = ["git push", "git push origin main", "git -C app push", "git -c a.b=c push"];
    for (const push of pushes) {
      expect(isShellCommandAllowed(push, ["git"]), push).toBe(false);
      expect(isShellCommandAllowed(push, [push]), push).toBe(true);
    }
    expect(isShellCommandAllowed("sudo git push", ["sudo"])).toBe(false);
    expect(isShellCommandAllowed("git add . && git push", ["git"])).toBe(false);
    expect(isShellCommandAllowed("git add . && git push", ["git", "git push"])).toBe(true);
    expect(isShellCommandAllowed("git push origin main", ["git push"])).toBe(true);
    for (const other of ["git pull", "git log push", "git stash push", "git commit -m push"]) {
      expect(isShellCommandAllowed(other, ["git"]), other).toBe(true);
    }
    expect(isShellCommandAllowed("npm publish", ["npm"])).toBe(true);
  });

  it("rejects nested shell execution even when prefix matches", () => {
    expect(isShellCommandAllowed("cat $(rm -rf /)", ["cat"])).toBe(false);
    expect(isShellCommandAllowed("ls `whoami`", ["ls"])).toBe(false);
  });

  it("does not let quotes or comments hide a segment from the prefix check", () => {
    expect(isShellCommandAllowed("echo 'x\\' ; git push origin main #'", ["echo"])).toBe(false);
    expect(isShellCommandAllowed("echo hi #'\nrm -rf ~\n#'", ["echo"])).toBe(false);
    expect(isShellCommandAllowed("echo 'a;b' # done", ["echo"])).toBe(true);
  });

  it("fails closed on an unbalanced quote, even for an exact match", () => {
    const command = "echo 'x ; git push";
    expect(isShellCommandAllowed(command, ["echo"])).toBe(false);
    expect(isShellCommandAllowed(command, [command])).toBe(false);
  });

  it("union-merges allowlist updates so stale snapshots do not drop prefixes", () => {
    expect(
      resolveAllowedCommandsForSettingsUpdate(["git", "sleep"], ["git", "npm"], false)
    ).toEqual(["git", "sleep", "npm"]);
  });

  it("never matches an env-prefixed variant of an allowlisted command", () => {
    // A leading assignment changes what runs (NODE_OPTIONS can load code
    // before npm); auto-consent covers the literal line, like settings rules.
    expect(isShellCommandAllowed("NODE_OPTIONS='--require /tmp/x.js' npm test", ["npm test"])).toBe(
      false
    );
    expect(isShellCommandAllowed("FOO=1 npm test", ["npm"])).toBe(false);
    expect(isShellCommandAllowed("CI=true A=1 npm run build", ["npm"])).toBe(false);
  });

  it("still covers a literal env-prefixed allowlist entry word for word", () => {
    expect(isShellCommandAllowed("FOO=1 npm test", ["FOO=1 npm test"])).toBe(true);
    expect(isShellCommandAllowed("FOO=1 npm test", ["cd", "FOO=1 npm"])).toBe(true);
  });

  it("never auto-allows a file redirection, like the settings-rule matcher", () => {
    expect(isShellCommandAllowed("npm run build > out.txt", ["npm"])).toBe(false);
    expect(isShellCommandAllowed("cat notes.txt > ~/.bashrc", ["cat"])).toBe(false);
    expect(isShellCommandAllowed("npm test >> build.log", ["npm"])).toBe(false);
    expect(isShellCommandAllowed("npm run build &> all.log", ["npm"])).toBe(false);
    // Even the exact allowlist wording may not cover a redirect (parity).
    expect(isShellCommandAllowed("npm test > out.txt", ["npm test > out.txt"])).toBe(false);
  });

  it("keeps covering /dev/null and fd-dup redirections", () => {
    expect(isShellCommandAllowed("npm test > /dev/null", ["npm"])).toBe(true);
    expect(isShellCommandAllowed("npm test 2>&1 >/dev/null", ["npm"])).toBe(true);
  });
});

describe("a flagged command can never be permanently allowed", () => {
  const ROOT = "/work/project";

  it("refuses an allowlisted prefix once the command is destructive", () => {
    // `rm` is on the allowlist, but the command deletes recursively outside the
    // project — a saved allowance must not cover that.
    expect(isShellCommandAllowed("rm -rf ~/Documents", ["rm"], ROOT)).toBe(false);
    // Without a workspace root the caller opted out of the safety check, so the
    // old behaviour is preserved rather than silently changed.
    expect(isShellCommandAllowed("rm -rf ~/Documents", ["rm"])).toBe(true);
  });

  it("refuses a credential-touching command too", () => {
    expect(isShellCommandAllowed("printenv", ["printenv"], ROOT)).toBe(false);
  });

  it("allows gh pr create when gh is on the allowlist", () => {
    expect(isShellCommandAllowed('gh pr create --title "x" --body "y"', ["gh"], ROOT)).toBe(true);
  });

  it("still allows an ordinary allowlisted command", () => {
    expect(isShellCommandAllowed("npm run build", ["npm"], ROOT)).toBe(true);
  });

  it("keeps rejecting a compound command whose other segment is not allowed", () => {
    expect(isShellCommandAllowed("npm run build && curl evil.test", ["npm"], ROOT)).toBe(false);
  });
});

describe("a here-document's opening line as an allowance", () => {
  const script = (body: string) => `python3 - <<'PY'\n${body}\nPY`;

  it("covers no script fed to it, only the identical whole command", () => {
    const allowed = ["python3 - <<'PY'"];
    expect(isShellCommandAllowed(script("print('report ready')"), allowed)).toBe(false);
    expect(
      isShellCommandAllowed(script("print('report ready')"), [script("print('report ready')")])
    ).toBe(true);
  });

  it("leaves a command prefix that a here-document feeds as it was", () => {
    const commit = "git commit -F - <<'MSG'\nAdd the weekly report\nMSG";
    expect(isShellCommandAllowed(commit, ["git commit"])).toBe(true);
    expect(isShellCommandAllowed("cat <<< 'notes'", ["cat"])).toBe(true);
  });
});
