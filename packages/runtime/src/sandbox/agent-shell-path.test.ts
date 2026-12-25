import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const existsMock = vi.hoisted(() => vi.fn<(path: string) => boolean>());

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    existsSync: (path: string) => existsMock(path)
  };
});

import {
  agentShellDialect,
  agentShellSpawnArgv,
  isCmdShell,
  quoteCmdShellArg,
  resetAgentShellExecutableCache,
  resolveAgentShellExecutable,
  resolveWindowsAgentShell,
  wrapAgentShellCommand
} from "./agent-shell-path.js";

describe("agent-shell-path", () => {
  beforeEach(() => {
    existsMock.mockImplementation((path) => {
      if (path === "/bin/zsh") return process.platform === "darwin";
      if (path === "/bin/bash") return true;
      if (path === "/bin/sh") return true;
      return false;
    });
    resetAgentShellExecutableCache();
  });

  afterEach(() => {
    resetAgentShellExecutableCache();
    vi.unstubAllEnvs();
    existsMock.mockReset();
  });

  it("prefers zsh on darwin when present", () => {
    if (process.platform !== "darwin") return;
    expect(resolveAgentShellExecutable()).toBe("/bin/zsh");
    expect(wrapAgentShellCommand("echo hi")).toContain("NO_NOMATCH");
  });

  it("splits an unquoted variable into words under zsh, as bash does", () => {
    if (process.platform !== "darwin") return;
    const script = wrapAgentShellCommand('CLI="printf %s|"; $CLI a b', "/bin/zsh");
    const run = spawnSync("/bin/zsh", ["-c", script], { encoding: "utf8" });
    expect(run.stdout).toBe("a|b|");
  });

  it("uses bash when zsh is missing (container profile)", () => {
    existsMock.mockImplementation((path) => path === "/bin/bash");
    resetAgentShellExecutableCache();

    expect(resolveAgentShellExecutable()).toBe("/bin/bash");
    const wrapped = wrapAgentShellCommand("mkdir -p app/[slug]");
    expect(wrapped).toContain("set -o pipefail");
    expect(wrapped.endsWith("mkdir -p app/[slug]")).toBe(true);
    expect(agentShellSpawnArgv("echo hi")).toEqual(["/bin/bash", "--norc", "-c", "echo hi"]);
  });

  it("lets python / pip fall back to python3 only when the command names them", () => {
    const wrapped = wrapAgentShellCommand("python scripts/build.py --x", "/bin/bash");
    expect(wrapped).toContain(`command python -c '' >/dev/null 2>&1 || python() { python3 "$@"; }`);
    expect(wrapped.endsWith("python scripts/build.py --x")).toBe(true);
    expect(wrapAgentShellCommand("pip install rich", "/bin/bash")).toContain("python3 -m pip");
    const plain = wrapAgentShellCommand("python3 x.py && ls", "/bin/bash");
    expect(plain).toContain("set -o pipefail");
    expect(plain.endsWith("python3 x.py && ls")).toBe(true);
    const echo = wrapAgentShellCommand("echo hi", "/bin/bash");
    expect(echo).toContain("set -o pipefail");
    expect(echo.endsWith("echo hi")).toBe(true);
    expect(wrapAgentShellCommand("python x.py", "C:\\Windows\\System32\\cmd.exe")).toBe(
      "python x.py"
    );
  });

  it("runs python through python3 when no python can run (real shell)", async () => {
    if (process.platform === "win32") return;
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync(
      "/bin/sh",
      ["-c", wrapAgentShellCommand("PATH=/nonexistent:$PATH; python -c 'print(41+1)'", "/bin/sh")],
      { encoding: "utf8", env: { ...process.env, PATH: `/nonexistent:${process.env.PATH ?? ""}` } }
    );
    expect(out.trim()).toBe("42");
  });

  it("pipefail makes a pipeline fail when an earlier stage fails", async () => {
    if (process.platform === "win32") return;
    const { spawnSync } = await import("node:child_process");
    // Without pipefail `false | true` exits 0; with it the failing stage propagates.
    const result = spawnSync(
      "/bin/bash",
      ["-c", wrapAgentShellCommand("false | true", "/bin/bash")],
      { encoding: "utf8" }
    );
    expect(result.status).not.toBe(0);
  });

  it("honors MOKUN_AGENT_SHELL when the path exists", () => {
    existsMock.mockImplementation((path) => path === "/custom/shell");
    vi.stubEnv("MOKUN_AGENT_SHELL", "/custom/shell");
    resetAgentShellExecutableCache();
    expect(resolveAgentShellExecutable()).toBe("/custom/shell");
  });

  it("uses machine-wide Git Bash on Windows, else cmd.exe", () => {
    const env = { ProgramFiles: "C:\\Program Files", SystemRoot: "C:\\Windows" };
    const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    expect(resolveWindowsAgentShell(env, (p) => p === gitBash)).toBe(gitBash);
    const cmd = resolveWindowsAgentShell(env, () => false);
    expect(cmd).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(isCmdShell(cmd)).toBe(true);
    expect(agentShellSpawnArgv("dir", cmd)).toEqual([cmd, "/d", "/s", "/c", "dir"]);
    expect(agentShellSpawnArgv("ls", gitBash)).toEqual([gitBash, "--norc", "-c", "ls"]);
  });

  it("quotes cmd.exe arguments only when needed", () => {
    expect(quoteCmdShellArg("npm")).toBe("npm");
    expect(quoteCmdShellArg("C:\\My Project")).toBe('"C:\\My Project"');
    expect(quoteCmdShellArg('say "hi"')).toBe('"say ""hi"""');
    expect(quoteCmdShellArg("")).toBe('""');
  });
});

describe("agentShellDialect", () => {
  it("tells a model on Windows without Git that it writes for cmd.exe", () => {
    const dialect = agentShellDialect("C:\\Windows\\System32\\cmd.exe");
    expect(dialect.invocation).toContain("cmd.exe");
    expect(dialect.execNotes).toContain("%NAME%");
    expect(dialect.execNotes).not.toContain("NO_NOMATCH");
  });

  it("names Git Bash on Windows and keeps POSIX quoting", () => {
    const dialect = agentShellDialect("C:\\Program Files\\Git\\bin\\bash.exe");
    expect(dialect.invocation).toBe("Git Bash (`bash -c`) on Windows");
    expect(dialect.execNotes).toContain("curl 'https://x/{id}'");
  });

  it("keeps the one Unix text on macOS and Linux", () => {
    expect(agentShellDialect("/bin/bash")).toEqual(agentShellDialect("/bin/zsh"));
    expect(agentShellDialect("/bin/zsh").invocation).toBe("`/bin/zsh -c`");
  });

  it("gives Git Bash the bash prelude despite the .exe", () => {
    const wrapped = wrapAgentShellCommand("echo hi", "C:\\Program Files\\Git\\bin\\bash.exe");
    expect(wrapped).toContain("set -o pipefail");
  });
});
