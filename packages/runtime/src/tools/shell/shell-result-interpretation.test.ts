import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { ensureRegistryProxy } from "../../sandbox/registry-proxy.js";
import { releaseProxyIdentity } from "../../sandbox/registry-proxy-grants.js";
import { WITHHELD_LAUNCH_REFUSAL } from "../../sandbox/denial-signatures.js";
import type { ShellContainment } from "../../sandbox/types.js";
import {
  appendOsSandboxHint,
  interpretShellCommandResult,
  isTestCommand,
  outputIsOsSandboxDenialOnly,
  reportsProgramExit,
  sandboxHintContextFor
} from "./shell-result-interpretation.js";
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

const SEATBELT_OFFLINE: ShellContainment = { helper: "sandbox-exec", offline: true };

const failed = { containment: SEATBELT_OFFLINE, failed: true } as const;

describe("OS sandbox hint from the spawn fact", () => {
  // LaunchServices reports a missing application, never a denial; the spawn plan refuses instead.
  const lsOutput = "Unable to find application named 'Docker'";

  it("adds the escalate hint to the spawn plan's refusal of an application launch", () => {
    const body = appendOsSandboxHint(WITHHELD_LAUNCH_REFUSAL, WITHHELD_LAUNCH_REFUSAL, {
      ...failed,
      command: "/Applications/Demo.app/Contents/MacOS/Demo --headless",
      offeredTools: new Set(["workspace_browser_verify"])
    });
    expect(body).toMatch(/escalate=true/);
    expect(body).toContain("`workspace_browser_verify`");
  });

  it("stays quiet without a sandboxed failure of a withheld-service program", () => {
    const open = "open -a Docker";
    expect(appendOsSandboxHint(lsOutput, lsOutput)).toBe(lsOutput);
    expect(
      appendOsSandboxHint(lsOutput, lsOutput, { ...failed, failed: false, command: open })
    ).toBe(lsOutput);
    expect(appendOsSandboxHint(lsOutput, lsOutput, { ...failed, command: open })).toBe(lsOutput);
    for (const command of [
      "grep open README.md",
      "echo open -a Docker",
      "node openapi.js",
      "cat open"
    ]) {
      expect(appendOsSandboxHint("no", "no", { ...failed, command }), command).toBe("no");
    }
  });

  it("recognizes an application a script started, and lets the next escalate ask at once", () => {
    const store = createSessionShellGrants();
    const command = "cd scratch && node check.mjs";
    const output = [
      "browserType.launch: Target page, context or browser has been closed",
      "<launching> /Applications/Demo Browser.app/Contents/MacOS/Demo Browser --headless",
      "[pid=4242] <process did exit: exitCode=null, signal=SIGABRT>"
    ].join("\n");
    const body = appendOsSandboxHint(output, output, {
      ...failed,
      command,
      widening: { store, roots: [] },
      offeredTools: new Set(["workspace_browser_verify"])
    });
    expect(body).toContain("its installation and version are fine");
    expect(body).toContain("`workspace_browser_verify`");
    expect(body).toMatch(/escalate=true/);
    expect(store.claimSandboxFirst(command)).toBe(false);
  });

  it("builds the context only for a sandboxed spawn", () => {
    expect(sandboxHintContextFor({ command: "open x" }, true)).toBeUndefined();
    expect(
      sandboxHintContextFor({ containment: SEATBELT_OFFLINE, command: "open x" }, true)
    ).toEqual({ containment: SEATBELT_OFFLINE, failed: true, command: "open x" });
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

describe("escalate hint from the spawn fact (not the text regex)", () => {
  const dockerDenial =
    "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock";
  const testFailure =
    "FAIL src/app.test.ts\n  ✗ renders the sidebar (3 ms)\n\nExpected: 2 received: 3";

  it("hints on a sandboxed denial whose text never says not-permitted", () => {
    const body = appendOsSandboxHint(dockerDenial, dockerDenial, failed);
    expect(body).toMatch(/escalate=true/);
  });

  it("hints on Node's connect EPERM from a sandboxed command, and only then", () => {
    const eperm = "Error: connect EPERM 127.0.0.1:5432 - Local (0.0.0.0:0)";
    const sandboxed = appendOsSandboxHint(eperm, eperm, failed);
    expect(sandboxed).toMatch(/escalate=true/);
    expect(appendOsSandboxHint(eperm, eperm)).toBe(eperm);
  });

  it("never blames the sandbox for a silent failure", () => {
    const body = appendOsSandboxHint("(no output)", "(no output)", failed);
    expect(body).toBe("(no output)");
  });

  it("never blames the sandbox for a verbose failure with ordinary output", () => {
    const body = appendOsSandboxHint(testFailure, testFailure, failed);
    expect(body).toBe(testFailure);
  });

  it("stays quiet on successes and on passthrough runs", () => {
    expect(
      appendOsSandboxHint(dockerDenial, dockerDenial, {
        ...failed,
        failed: false
      })
    ).toBe(dockerDenial);
    expect(appendOsSandboxHint(dockerDenial, dockerDenial)).toBe(dockerDenial);
  });

  it("needs the spawn fact: the same text without a containment, or after a success, gets no hint", () => {
    const denial = "command.sh:1: operation not permitted: /dev/null";
    expect(appendOsSandboxHint(denial, denial)).toBe(denial);
    expect(appendOsSandboxHint(denial, denial, { ...failed, failed: false })).toBe(denial);
    const sshKey = "git@example.test: Permission denied (publickey).";
    expect(appendOsSandboxHint(sshKey, sshKey)).toBe(sshKey);
  });

  it("answers a Seatbelt denial text with its own adapter clauses only", () => {
    const denial = "command.sh:1: operation not permitted: /dev/null";
    const body = appendOsSandboxHint(denial, denial, {
      containment: { helper: "sandbox-exec", offline: false },
      failed: true
    });
    expect(body).toMatch(/escalate=true/);
    expect(body).not.toMatch(/sandbox account|files outside the workspace are read-only/);
  });

  it("adds no workflow advice to a failing test run", () => {
    const run = "FAIL src/a.test.ts\n  ✗ one\nFAIL src/b.test.ts\n  ✗ two\n2 failed";
    for (const command of ["pytest -x tests", "npm test", "vitest run"]) {
      expect(appendSkillBuildRecoveryHint(run, command, 1), command).toBe(run);
    }
  });
});

describe("escalate hint per adapter", () => {
  const bwrapOffline = { containment: { helper: "bwrap", offline: true }, failed: true } as const;
  const winOffline = { containment: { helper: "srt-win", offline: true }, failed: true } as const;

  it("hints on a Linux write outside the workspace with the bubblewrap clause", () => {
    const output = "touch: cannot touch '/home/demo/notes.txt': Read-only file system";
    const body = appendOsSandboxHint(output, output, bwrapOffline);
    expect(body).toMatch(/escalate=true/);
    expect(body).toMatch(/files outside the workspace are read-only/);
    expect(body).not.toMatch(/`open`/);
  });

  it("hints on an offline Linux lookup failure, and not once the network is allowed", () => {
    const output = "curl: (6) Could not resolve host: example.test";
    expect(appendOsSandboxHint(output, output, bwrapOffline)).toMatch(/escalate=true/);
    const online = { ...bwrapOffline, containment: { helper: "bwrap", offline: false } } as const;
    expect(appendOsSandboxHint(output, output, online)).toBe(output);
  });

  it("hints on Windows denials with the sandbox-account clause", () => {
    for (const output of [
      "Access is denied.",
      "Error: connect EACCES 203.0.113.7:443",
      "Error: getaddrinfo ENOTFOUND api.example.test"
    ]) {
      const body = appendOsSandboxHint(output, output, winOffline);
      expect(body, output).toMatch(/escalate=true/);
      expect(body, output).toMatch(/separate sandbox account/);
    }
  });

  it("does not repeat the hint and leaves a refused local connection alone", () => {
    const output = "touch: cannot touch '/home/demo/x': Read-only file system";
    const once = appendOsSandboxHint(output, output, bwrapOffline);
    expect(appendOsSandboxHint(once, once, bwrapOffline)).toBe(once);
    const refused = "Error: connect ECONNREFUSED 127.0.0.1:5173";
    expect(appendOsSandboxHint(refused, refused, bwrapOffline)).toBe(refused);
  });
});

describe("denials feed the chat's sandbox widening", () => {
  const containment: ShellContainment = { helper: "sandbox-exec", offline: true };

  it("notes the denied credential file and the proxy's refused hosts against the command", async () => {
    const root = makeTempDirSync("mokun-denial-");
    fs.writeFileSync(path.join(root, ".env"), "x\n");
    const store = createSessionShellGrants();
    // The proxy refuses a host for this chat's token, as a sandboxed client would trigger it.
    const port = await ensureRegistryProxy();
    const token = store.hostToken();
    await new Promise<void>((resolve) => {
      const socket = net.connect(port!, "127.0.0.1", () => {
        const auth = Buffer.from(`mokun:${token}`).toString("base64");
        socket.write(
          `CONNECT events.example.org:443 HTTP/1.1\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`
        );
      });
      socket.on("data", () => {
        socket.destroy();
        resolve();
      });
    });
    const command = "venv/bin/python manage.py migrate";
    const hint = appendOsSandboxHint(
      `PermissionError: [Errno 1] Operation not permitted: '${path.join(root, ".env")}'`,
      undefined,
      {
        containment,
        failed: true,
        command,
        cwd: root,
        widening: { store, roots: [root] }
      }
    );
    expect(hint).toContain("while the sandbox stays on");
    expect(hint).toContain("`events.example.org`");
    const pending = store.pending(command);
    expect(pending.credentialFiles.map((file) => path.basename(file))).toEqual([".env"]);
    expect(pending.hosts).toEqual(["events.example.org"]);
    expect(store.pending("another command")).toEqual({ credentialFiles: [], hosts: [] });
    releaseProxyIdentity(token);
  });
});

describe("a silent client the proxy refused", () => {
  const containment: ShellContainment = { helper: "sandbox-exec", offline: true };

  async function refuse(token: string, host: string): Promise<void> {
    const port = await ensureRegistryProxy();
    await new Promise<void>((resolve) => {
      const socket = net.connect(port!, "127.0.0.1", () => {
        const auth = Buffer.from(`mokun:${token}`).toString("base64");
        socket.write(`CONNECT ${host}:443 HTTP/1.1\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
      });
      socket.on("data", () => {
        socket.destroy();
        resolve();
      });
    });
  }

  it("names the refused host when the failed command printed nothing", async () => {
    const store = createSessionShellGrants();
    const token = store.hostToken();
    const startedAt = Date.now();
    await refuse(token, "rates.example.org");
    const hint = appendOsSandboxHint("", undefined, {
      containment,
      failed: true,
      command: "curl -sL https://rates.example.org/daily.xml",
      startedAt,
      widening: { store, roots: [] },
      offeredTools: new Set(["web_fetch"])
    });
    expect(hint).toContain("`rates.example.org`");
    expect(hint).toContain("web_fetch");
    releaseProxyIdentity(token);
  });

  it("names the host once when a pipeline hid the refusal behind exit 0", async () => {
    const store = createSessionShellGrants();
    const token = store.hostToken();
    const command = "curl -sI https://cdn.example.org/lib.js | head -5";
    const answer = "HTTP/1.1 403 Forbidden\ncontent-type: text/plain";
    const run = async (): Promise<string> => {
      const startedAt = Date.now();
      await refuse(token, "cdn.example.org");
      return appendOsSandboxHint(answer, answer, {
        containment,
        failed: false,
        command,
        startedAt,
        widening: { store, roots: [] },
        offeredTools: new Set(["download_file"])
      });
    };
    const first = await run();
    expect(first.startsWith(answer)).toBe(true);
    expect(first).toContain("`cdn.example.org`");
    expect(first).toContain("`download_file`");
    expect(first).not.toContain("OS sandbox denied");
    expect(store.pending(command).hosts).toEqual(["cdn.example.org"]);
    expect(await run()).toBe(answer);
    releaseProxyIdentity(token);
  });

  it("does not blame a refusal from before the command started", async () => {
    const store = createSessionShellGrants();
    const token = store.hostToken();
    await refuse(token, "rates.example.org");
    const hint = appendOsSandboxHint("", undefined, {
      containment,
      failed: true,
      command: "make test",
      startedAt: Date.now() + 1,
      widening: { store, roots: [] }
    });
    expect(hint).toBe("");
    releaseProxyIdentity(token);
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
