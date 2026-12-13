import { describe, expect, it } from "vitest";
import { commandFindsOutsideWorkspace } from "./shell-broad-find-policy.js";
import { isShellCommandAllowed } from "./shell-allowlist-policy.js";

const WS = "/Users/me/Library/Application Support/mokun/Chat Workspace";

describe("commandFindsOutsideWorkspace", () => {
  it("ignores searches that stay inside the workspace", () => {
    expect(commandFindsOutsideWorkspace("find . -name '*.html'", WS)).toBe(false);
    expect(commandFindsOutsideWorkspace(`find "${WS}/chats" -name '_src_*.html'`, WS)).toBe(false);
    expect(commandFindsOutsideWorkspace("ls -la", WS)).toBe(false);
  });

  it("detects searches rooted outside the workspace", () => {
    expect(
      commandFindsOutsideWorkspace('find /Users/dev -path "*/chats/*" -name "_src_foo.html"', WS)
    ).toBe(true);
    expect(commandFindsOutsideWorkspace("find ~ -name foo", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find $HOME -name foo", WS)).toBe(true);
    // A substitution does not hide it.
    expect(commandFindsOutsideWorkspace('X=$(find "$HOME/.claude" -maxdepth 1 -type d)', WS)).toBe(
      true
    );
  });

  it("reads the start paths behind leading options and past the first one", () => {
    expect(commandFindsOutsideWorkspace("find -L /etc -name passwd", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find -H -O3 /etc", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find . /etc -name hosts", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find src ../../.. -type f", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("/usr/bin/find /etc", WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find -L . -name '*.ts'", WS)).toBe(false);
    expect(commandFindsOutsideWorkspace("find src tests -name '*.ts'", WS)).toBe(false);
    expect(commandFindsOutsideWorkspace("find -name '*.ts'", WS)).toBe(false);
  });

  it("does not vouch for a start path it cannot resolve", () => {
    expect(commandFindsOutsideWorkspace('find "$TARGET" -name foo', WS)).toBe(true);
    expect(commandFindsOutsideWorkspace("find $(pwd)/.. -name foo", WS)).toBe(true);
  });

  it("never auto-runs off the allowlist, so it reaches the permission dialog", () => {
    // This is what replaced the hard refusal. The old block pointed at
    // workspace_ls/glob/search, none of which can see outside the sandbox, so a
    // bounded lookup had no route at all. The protection that mattered — a
    // $HOME sweep must not run unattended — is preserved here instead.
    const allowed = ["find", "ls", "echo"];
    expect(isShellCommandAllowed("find . -name '*.ts'", allowed, WS)).toBe(true);
    expect(isShellCommandAllowed("find ~ -name '*.ts'", allowed, WS)).toBe(false);
    expect(isShellCommandAllowed("find /Users/me -name foo", allowed, WS)).toBe(false);
  });
});
