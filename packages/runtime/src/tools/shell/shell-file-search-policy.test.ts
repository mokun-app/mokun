import { describe, expect, it } from "vitest";

import {
  checkShellFileSearchPolicy as checkPolicy,
  looksLikeWorkspaceFileSearchShell
} from "./shell-file-search-policy.js";

const WORKSPACE = "/Users/me/proj";

/** The airlock is workspace-relative; every case here shares one root. */
function checkShellFileSearchPolicy(command: string, workspaceRoot = WORKSPACE) {
  return checkPolicy(command, workspaceRoot);
}

describe("shell-file-search-policy", () => {
  it("blocks rg/grep/git-grep content searches", () => {
    expect(looksLikeWorkspaceFileSearchShell("rg 'HeroBlock' src")).toBe(true);
    expect(looksLikeWorkspaceFileSearchShell("grep -rn PageBlock src/types")).toBe(true);
    expect(looksLikeWorkspaceFileSearchShell("git grep AdminPageEditor")).toBe(true);
    expect(checkShellFileSearchPolicy("rg foo").allowed).toBe(false);
  });

  it("blocks find/fd name discovery", () => {
    expect(looksLikeWorkspaceFileSearchShell("find . -name '*.tsx'")).toBe(true);
    expect(
      looksLikeWorkspaceFileSearchShell("find /Users/me/proj/src/app/admin -type f 2>/dev/null")
    ).toBe(true);
    expect(looksLikeWorkspaceFileSearchShell("fd page.tsx src")).toBe(true);
    expect(checkShellFileSearchPolicy("find . -name '*.ts'").allowed).toBe(false);
  });

  it("allows non-search shell (tsc, npm, mkdir, plain find without discovery flags)", () => {
    expect(looksLikeWorkspaceFileSearchShell("npx tsc --noEmit")).toBe(false);
    expect(looksLikeWorkspaceFileSearchShell("npm run build")).toBe(false);
    expect(looksLikeWorkspaceFileSearchShell("mkdir -p src/app/admin/pages")).toBe(false);
    expect(looksLikeWorkspaceFileSearchShell("find .")).toBe(false);
    expect(checkShellFileSearchPolicy("npx tsc --noEmit").allowed).toBe(true);
  });

  it("detects search after env assignments and in pipelines", () => {
    expect(looksLikeWorkspaceFileSearchShell("FOO=1 rg pattern src")).toBe(true);
    expect(looksLikeWorkspaceFileSearchShell("cd src && grep -n export index.ts")).toBe(true);
  });

  it("classifies a compound command by its search segment", () => {
    const command =
      'ls -la /Users/me/proj/.codegraph/ 2>/dev/null; echo "---"; ' +
      'grep -rn "exclude" src/config';
    expect(checkShellFileSearchPolicy(command).allowed).toBe(false);
  });

  it("treats a piped grep as a stdin filter, not workspace discovery", () => {
    // `cat file | grep x`: the grep filters the previous stage's output, and
    // `workspace_search` has no way to filter a shell variable or a pipe. The
    // read is the actual offence and belongs to shell-file-read-policy, which
    // still refuses it with the `workspace_read` redirect.
    expect(
      checkShellFileSearchPolicy('cat /Users/me/proj/tsconfig.json | grep -i "exclude"').allowed
    ).toBe(true);
    expect(
      checkShellFileSearchPolicy(`AGENT=$(echo "$FRONTMATTER" | grep '^agent_name:')`).allowed
    ).toBe(true);
    // A pipeline HEAD still searches files, and a downstream grep that names a
    // path is still discovery.
    expect(checkShellFileSearchPolicy("grep -rn foo src | head -5").allowed).toBe(false);
    expect(checkShellFileSearchPolicy("echo x | grep -rn foo src/config").allowed).toBe(false);
  });

  it("allows searches whose paths all resolve outside the workspace", () => {
    // Regression: a skill checking its own config was trapped — the search
    // airlock refused `grep … ~/.config/<skill>/.env` and pointed at
    // workspace tools, which reject the same path as outside the sandbox.
    // An airlock may only refuse what its redirect can actually serve.
    expect(
      checkShellFileSearchPolicy(
        'grep -q "SETUP_COMPLETE=true" ~/.config/last30days/.env 2>/dev/null && echo "1"'
      ).allowed
    ).toBe(true);
    expect(
      checkShellFileSearchPolicy("grep -rn doctor ~/.config/mokun/skills/last30days/scripts")
        .allowed
    ).toBe(true);
    // Redirect targets are not search operands.
    expect(checkShellFileSearchPolicy("grep -q X ~/.config/a/.env > /dev/null").allowed).toBe(true);
  });

  it("allows assignment-indirect greps of out-of-workspace config", () => {
    // The skill-config trap with indirection: `$ENV` is not path-shaped, so
    // without assignment-aware expansion the airlock treated empty operands as
    // implicit cwd and blocked — while workspace_search cannot reach ~/.config.
    expect(
      checkShellFileSearchPolicy(
        'ENV="$HOME/.config/last30days/.env"\ngrep -q "BROWSER_CONSENT=true" "$ENV"'
      ).allowed
    ).toBe(true);
    expect(
      checkShellFileSearchPolicy(
        'ENV="$HOME/.config/last30days/.env"; grep -E "SETUP_COMPLETE" "$ENV"'
      ).allowed
    ).toBe(true);
  });

  it("under-blocks unresolved var targets rather than inventing workspace cwd", () => {
    expect(checkShellFileSearchPolicy('grep -q X "$UNKNOWN_SKILL_ENV"').allowed).toBe(true);
  });

  it("still blocks workspace discovery, however the path is spelled", () => {
    expect(checkShellFileSearchPolicy("rg foo").allowed).toBe(false); // implicit cwd
    expect(checkShellFileSearchPolicy("grep -rn PageBlock src/types").allowed).toBe(false);
    expect(checkShellFileSearchPolicy(`grep -rn foo ${WORKSPACE}/notes.md`).allowed).toBe(false);
    // Mixed targets: part of the search is workspace discovery, so it stays blocked.
    expect(
      checkShellFileSearchPolicy(`grep -rn foo ~/.config/a/.env ${WORKSPACE}/notes.md`).allowed
    ).toBe(false);
    // A path-shaped PATTERN must not be mistaken for an out-of-workspace target.
    expect(checkShellFileSearchPolicy('grep "/usr/bin" src/app.ts').allowed).toBe(false);
    // Assignment that resolves INSIDE the workspace still blocks.
    expect(
      checkShellFileSearchPolicy('TARGET="src/app.ts"\ngrep -n export "$TARGET"').allowed
    ).toBe(false);
  });
  it("judges a relative search by the directory a cd moved to", () => {
    for (const command of [
      "cd /tmp/fixture-proj && rg needle",
      "cd /tmp/fixture-proj && grep -rn needle src",
      "mkdir -p /tmp/fixture-proj && cd /tmp/fixture-proj && grep -rn needle ."
    ]) {
      expect(checkShellFileSearchPolicy(command).allowed, command).toBe(true);
    }
    for (const command of [
      `cd ${WORKSPACE}/src && rg needle`,
      "cd /tmp/fixture-proj && cd - && rg needle",
      "rg needle && cd /tmp/fixture-proj",
      `cd /tmp/fixture-proj && ls && cd ${WORKSPACE} && rg needle`
    ]) {
      expect(checkShellFileSearchPolicy(command).allowed, command).toBe(false);
    }
  });
});
