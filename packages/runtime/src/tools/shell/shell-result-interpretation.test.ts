import { describe, expect, it } from "vitest";
import {
  interpretShellCommandResult,
  isTestCommand,
  outputIsOsSandboxDenialOnly,
  reportsProgramExit
} from "./shell-result-interpretation.js";
import { appendOsSandboxHint } from "./shell-sandbox-hint.js";
import { appendSkillBuildRecoveryHint } from "../definitions/handlers/shell/shell-recovery-hint.js";

describe("OS sandbox shell result interpretation", () => {
  const deny =
    "/var/folders/xx/T/mokun-shell/shell_abc/command.sh:1: operation not permitted: /dev/null\n" +
    "/var/folders/xx/T/mokun-shell/shell_abc/command.sh:2: operation not permitted: /dev/null";

  it("treats sandbox-only output as an error even when exit is 0", () => {
    expect(outputIsOsSandboxDenialOnly(deny)).toBe(true);
    const result = interpretShellCommandResult(
      "curl -sL https://example.com 2>/dev/null | head -200",
      0,
      deny
    );
    expect(result.isError).toBe(true);
    expect(result.message).toMatch(/OS sandbox denied/i);
  });

  it("does not treat mixed command output as a sandbox-only deny", () => {
    expect(outputIsOsSandboxDenialOnly("hello\noperation not permitted: /tmp/x")).toBe(false);
    const result = interpretShellCommandResult("echo hello", 0, "hello");
    expect(result.isError).toBe(false);
  });

  it("appends a sandbox hint so the model does not assume shell is unavailable", () => {
    const body = appendSkillBuildRecoveryHint(deny, "curl -sL https://example.com", 0, {
      containment: { helper: "sandbox-exec", offline: false },
      failed: true
    });
    expect(body).toMatch(/Stay inside the project/);
    expect(body).toMatch(/do not treat the shell tool as unavailable/);
    expect(body).toMatch(/escalate=true/);
    expect(body).not.toMatch(/outbound network is allowed/);
  });

  it("appends the hint from a separate hint source when the window is clean", () => {
    // shell_read serves a window into a larger output; the denial may sit
    // outside the slice the model asked for.
    const window = "(12k chars omitted)";
    const body = appendOsSandboxHint(window, deny, {
      containment: { helper: "sandbox-exec", offline: false },
      failed: true
    });
    expect(body.startsWith(window)).toBe(true);
    expect(body).toMatch(/escalate=true/);
    expect(appendOsSandboxHint("all clear", "all clear")).toBe("all clear");
  });

  it("names a Windows Store placeholder instead of blaming the sandbox", () => {
    for (const out of [
      "/usr/bin/bash: line 4: /c/Users/demo/AppData/Local/Microsoft/WindowsApps/python3: Permission denied",
      "bash: C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\python3.exe: Permission denied"
    ]) {
      const body = appendOsSandboxHint(out, out, {
        containment: { helper: "srt-win", offline: false },
        failed: true
      });
      expect(body).toContain("Windows Store placeholder");
      expect(body).toContain("`python` instead of `python3`");
      expect(body).not.toMatch(/escalate=true|OS sandbox denied/);
    }
  });
});

describe("exit 141", () => {
  it("is an error for a bare command or a top-level pipeline; the shell settles those", () => {
    expect(interpretShellCommandResult("git log | head -5", 141).isError).toBe(true);
    expect(interpretShellCommandResult("node server.js", 141).isError).toBe(true);
    expect(interpretShellCommandResult("tsc | head", 2).isError).toBe(true);
  });

  it("accepts a trailing subshell or $(...) assignment that ends in a pipeline", () => {
    for (const command of [
      "(cd src && git log | head -5)",
      "cd app && (git log | head -5)",
      "x=$(git log | head -1)",
      'x="$(git log | head -1)"',
      "( (yes | head -1) )"
    ]) {
      expect(interpretShellCommandResult(command, 141), command).toMatchObject({
        isError: false,
        message: "pipeline reader closed early"
      });
    }
  });

  it("keeps 141 an error when the pipe is quoted, earlier, or not the nested last step", () => {
    for (const command of [
      "(git log | head -5); ./x",
      "x=$(git log | head -1); ./x",
      "echo 'a|b'; ./x",
      "(echo 'a|b')",
      "(./x)",
      "(git log | head -5) || ./x",
      "echo $(git log | head -1) | ./x",
      "./x $(git log | head -1)"
    ]) {
      expect(interpretShellCommandResult(command, 141).isError, command).toBe(true);
    }
  });
});

describe("reportsProgramExit", () => {
  it.each([
    ["exit 0", { status: "completed", exitCode: 0 }, "ok", true],
    ["exit 1", { status: "failed", exitCode: 1 }, "FAIL check.js", true],
    ["spawn failure", { status: "error", exitCode: null }, "", false],
    ["killed (timeout or kill)", { status: "killed", exitCode: null }, "partial", false],
    ["killed with a status", { status: "killed", exitCode: 137 }, "partial", false],
    ["signal death", { status: "failed", exitCode: null }, "", false],
    ["still running", { status: "running", exitCode: null }, "", false],
    [
      "sandbox denial only",
      { status: "failed", exitCode: 1 },
      "x.sh:1: operation not permitted: /dev/null",
      false
    ]
  ] as const)("%s", (_label, task, output, expected) => {
    expect(reportsProgramExit(task, output)).toBe(expected);
  });
});

describe("exit 1 of a search pipeline", () => {
  it.each([
    ['echo "--- x ---"; grep -n foo notes.txt | head -5', false],
    ["grep -rn foo src | sort | uniq", false],
    ["rg foo src", false],
    ["diff a.txt b.txt | head", false],
    ["false || grep foo notes.txt", false],
    ["make && grep foo notes.txt", true],
    ["cd /work/app && grep -oE 'x[0-9]+' src/a.py | sort -u | head -60", false],
    ["cd app && cd src && rg foo", false],
    ["cd app && make && grep foo notes.txt", true],
    ["cd app; make && grep foo notes.txt", true],
    ["grep foo notes.txt; ls missing-dir", true],
    ["grep foo notes.txt | python3 check.py", true],
    ["cat missing.txt | grep foo", true],
    ["tail -5 missing.log | grep foo", true],
    ["grep foo notes.txt | tee hits.txt", true],
    ["npm test | head", true]
  ])("%s -> isError %s", (command, isError) => {
    expect(interpretShellCommandResult(command, 1, "out").isError).toBe(isError);
  });

  it("keeps a real grep failure (exit 2) an error", () => {
    expect(interpretShellCommandResult("grep foo missing.txt | head", 2, "").isError).toBe(true);
  });
});

describe("isTestCommand reads the parsed command, not its text", () => {
  it("finds a runner behind a folder step, an assignment and a pipe", () => {
    expect(isTestCommand("cd app && npm test")).toBe(true);
    expect(isTestCommand("CI=1 pnpm run test | tee out.log")).toBe(true);
    expect(isTestCommand("python3 -m pytest -q")).toBe(true);
    expect(isTestCommand("pytest tests/テスト_ошибка.py")).toBe(true);
    expect(isTestCommand("cargo test --release")).toBe(true);
  });

  it("takes a toolchain for a test run only through its test subcommand", () => {
    for (const command of [
      "go test ./...",
      "cargo +nightly test",
      "swift test",
      "dotnet test",
      "bun test"
    ]) {
      expect(isTestCommand(command)).toBe(true);
    }
    for (const command of [
      "go build ./...",
      "cargo run --release",
      "swift build",
      "bun run build",
      "deno fmt"
    ]) {
      expect(isTestCommand(command)).toBe(false);
    }
  });

  it("does not take words inside quotes or arguments for a test run", () => {
    expect(isTestCommand('echo "npm test"')).toBe(false);
    expect(isTestCommand("grep -r 'python -m pytest' docs")).toBe(false);
    expect(isTestCommand("ls ./テスト")).toBe(false);
  });
});

describe("interpretShellCommandResult: find exit 1", () => {
  const hits = "./src/app.ts\n./src/util.ts\n";

  it("is harmless when find printed results on stdout", () => {
    expect(interpretShellCommandResult("find . -name '*.ts'", 1, hits, true)).toEqual({
      isError: false,
      message: "some directories were inaccessible"
    });
  });

  it("is a failure when stdout was empty (missing start point, bad predicate, -exec false)", () => {
    for (const command of [
      "find /no/such/dir -name x",
      "find . -bogus",
      "find . -exec false {} ;"
    ]) {
      const verdict = interpretShellCommandResult(command, 1, "find: Verzeichnis fehlt", false);
      expect(verdict, command).toEqual({
        isError: true,
        message: "command failed with exit code 1"
      });
    }
  });

  it("is a failure where the transport cannot tell the streams apart", () => {
    expect(interpretShellCommandResult("find . -name x", 1, hits).isError).toBe(true);
  });

  it("leaves exit 0 and other programs' exit 1 as they were", () => {
    expect(interpretShellCommandResult("find . -name x", 0, hits, true).isError).toBe(false);
    expect(interpretShellCommandResult("node check.js", 1, hits, true).isError).toBe(true);
    expect(interpretShellCommandResult("diff a b", 1, hits, false)).toEqual({
      isError: false,
      message: "files differ"
    });
  });
});
