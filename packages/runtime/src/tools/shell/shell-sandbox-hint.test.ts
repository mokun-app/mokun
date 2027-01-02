import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { PACKAGE_DOWNLOADS } from "../../sandbox/network-policy.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { ensureRegistryProxy } from "../../sandbox/registry-proxy.js";
import { releaseProxyIdentity } from "../../sandbox/registry-proxy-grants.js";
import { WITHHELD_LAUNCH_REFUSAL } from "../../sandbox/denial-signatures.js";
import type { ShellContainment } from "../../sandbox/types.js";
import { appendOsSandboxHint, sandboxHintContextFor } from "./shell-sandbox-hint.js";
import { appendSkillBuildRecoveryHint } from "../definitions/handlers/shell/shell-recovery-hint.js";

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

describe("a remote that wants the user's sign-in", () => {
  const containment: ShellContainment = { helper: "sandbox-exec", offline: true };
  const NO_LOGIN =
    "fatal: failed to get: -50\nfatal: could not read Username for 'https://git.example.org': Device not configured";

  const run = (command: string, output: string, failed: boolean) => {
    const store = createSessionShellGrants();
    store.noteDenied({ credentialFiles: [], hosts: [PACKAGE_DOWNLOADS] }, "git ls-remote origin");
    const hint = appendOsSandboxHint(output, undefined, {
      containment,
      failed,
      command,
      widening: { store, roots: [] }
    });
    return { store, hint };
  };

  it("is named behind a pipe that reports success, and no host is offered for it again", () => {
    const { store, hint } = run("git fetch origin --prune 2>&1 | tail -3", NO_LOGIN, false);
    expect(hint).toContain("found no sign-in it may use");
    expect(store.pending("git -C . pull origin main").hosts).toEqual([]);
  });

  it("is recognised when gh cannot read its config", () => {
    const denied =
      "failed to read configuration: open /home/dev/.config/gh/config.yml: operation not permitted";
    const { store, hint } = run("gh pr view 4", denied, true);
    expect(hint).toContain("found no sign-in it may use");
    store.noteDenied({ credentialFiles: [], hosts: ["api.example.org"] }, "gh pr list");
    expect(store.pending("gh pr checks 4").hosts).toEqual([]);
  });

  it("is not read into a file that only quotes the words", () => {
    expect(run("cat notes.log", NO_LOGIN, false).hint).toBe(NO_LOGIN);
  });

  it("leaves a refused host on offer to what asks a remote, not to a local git command", () => {
    const { store } = run("git status", "", false);
    expect(store.pending("git fetch origin").hosts).toEqual([PACKAGE_DOWNLOADS]);
    expect(store.pending("git branch --set-upstream-to=origin/next next").hosts).toEqual([]);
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
