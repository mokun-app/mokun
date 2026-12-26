import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalizeSandboxPath } from "./cache-paths.js";
import {
  buildCredentialDenyRules,
  clearCredentialScanCache,
  credentialRoots,
  findCredentialFiles,
  findUnscannedCredentialDirectories
} from "./credential-deny.js";
import {
  clearCommittedCredentialCache,
  committedCredentialFiles,
  readableCredentialFiles,
  replaceableCredentialFiles
} from "./committed-credentials.js";
import { deniedCredentialFile, sandboxDenialFacts } from "./denial-targets.js";
import { sandboxEscalateHint } from "./escalate-guidance.js";
import { gitProtectedPaths } from "./git-protected-paths.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import { buildWindowsSandboxArgv } from "./windows-sandbox.js";
import { setWindowsSandboxModulesForTest } from "./windows-sandbox-session.js";
import { prepareWindowsSandboxSession } from "./windows-sandbox-session.js";
import { type WindowsSandboxModules } from "./windows-sandbox-library.js";

function seedProject(): string {
  const root = canonicalizeSandboxPath(makeTempDirSync("mokun-cred-"));
  for (const file of [
    ".env",
    ".env.local",
    ".env.example",
    "api/credentials.json",
    "certs/server.PEM",
    "keys/id_ed25519",
    "keys/id_ed25519.pub",
    "node_modules/pkg/cacert.pem",
    ".venv/lib/python3/site-packages/certifi/cacert.pem",
    "vendor/ca.pem",
    "dist/.env",
    "src/app.ts"
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "x\n");
  }
  return root;
}

afterEach(() => {
  setWindowsSandboxModulesForTest(null);
  vi.unstubAllEnvs();
});

describe("Seatbelt credential rules", () => {
  it("denies file data of credential names under the root and re-allows templates after", () => {
    const rules = buildCredentialDenyRules(["/work/app"]);
    const deny = rules.findIndex((rule) => rule.startsWith("(deny file-read-data"));
    const template = rules.findIndex((rule) => rule.startsWith("(allow file-read-data"));
    expect(deny).toBeGreaterThanOrEqual(0);
    expect(template).toBeGreaterThan(deny);
    // Metadata stays readable (`ls -la` lists the file); a rename cannot move it away.
    expect(rules.join("")).not.toContain("file-read*");
    expect(rules.some((rule) => rule.startsWith("(deny file-write-unlink"))).toBe(true);
    // Letter case does not matter on the default volume.
    expect(rules[0]).toContain("[eE][nN][vV]");
    expect(rules[0]).toContain("[pP][eE][mM]");
  });

  it("is emitted once per outermost root and after every allow in the profile", () => {
    const profile = buildSeatbeltProfile({
      workspaceRoot: "/work/app",
      fullNetwork: false,
      extraWritablePaths: ["/work/app/state"],
      readRoots: ["/work/app", "/work/lib"]
    });
    // Per outermost root, apart from the home's own dot-entry rule.
    expect(profile.match(/\(deny file-read-data \(regex #"\^\/work\//g)).toHaveLength(2);
    expect(profile.lastIndexOf("(deny file-read-data")).toBeGreaterThan(
      profile.lastIndexOf("(allow file-write*")
    );
  });

  it("leaves toolchain caches and temp out: a build reads vendor certificates there", () => {
    const roots = credentialRoots({ workspaceRoot: "/work/app", fullNetwork: false });
    expect(roots).toEqual(["/work/app"]);
  });

  it("keeps the git hooks and config write-denied, and the rest of .git writable", () => {
    const root = seedProject();
    fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    const git = path.join(fs.realpathSync(root), ".git");
    const hooks = path.join(git, "hooks");
    const config = path.join(git, "config");
    const profile = buildSeatbeltProfile({ workspaceRoot: root, fullNetwork: false });
    expect(profile).toContain(`(deny file-write* (subpath "${hooks}"))`);
    expect(profile).toContain(`(deny file-write* (literal "${config}"))`);
    expect(profile).toContain(`(deny file-write-unlink (literal "${git}"))`);
    expect(profile).not.toContain(`(deny file-write* (subpath "${git}"))`);
    // No repository yet: `git init` must be able to write its templates.
    const fresh = buildSeatbeltProfile({ workspaceRoot: seedProject(), fullNetwork: false });
    expect(fresh).not.toContain("/.git/hooks");
  });
});

describe("committed credential files", () => {
  function commitAll(root: string): void {
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
    git("init", "-q");
    git("add", ".env", ".env.local", "src/app.ts");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
  }

  it("opens a tracked, unchanged credential file and keeps untracked and edited ones closed", () => {
    clearCommittedCredentialCache();
    const root = seedProject();
    commitAll(root);
    fs.writeFileSync(path.join(root, ".env.local"), "TOKEN=only-here\n");
    fs.writeFileSync(path.join(root, "dist/.env"), "TOKEN=built-here\n");
    expect(committedCredentialFiles(root)).toEqual([path.join(root, ".env")]);
    const readable = readableCredentialFiles({ workspaceRoot: root, fullNetwork: false });
    expect([...readable]).toEqual([path.join(root, ".env")]);
    const rules = buildCredentialDenyRules(
      credentialRoots({ workspaceRoot: root, fullNetwork: false }),
      readable
    );
    expect(rules.at(-1)).toBe(`(allow file-read-data (literal "${path.join(root, ".env")}"))`);
    clearCommittedCredentialCache();
  });

  it("opens nothing outside a repository", () => {
    clearCommittedCredentialCache();
    expect(committedCredentialFiles(seedProject())).toEqual([]);
  });

  it("lets a build read and replace only byte-identical copies of a committed credential file", () => {
    clearCommittedCredentialCache();
    const root = fs.realpathSync(seedProject());
    const write = (rel: string, content: string) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), content);
    };
    write("src/test/resources/cert/server.pfx", "fixture-key-material");
    write(".gitignore", "target/\n");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
    git("init", "-q");
    git("add", ".gitignore", "src/test/resources/cert/server.pfx");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "init");
    write("target/test-classes/cert/server.pfx", "fixture-key-material");
    write("target/other/server.pfx", "a different secret");
    const input = { workspaceRoot: root, fullNetwork: false };
    const copy = path.join(root, "target/test-classes/cert/server.pfx");
    expect([...replaceableCredentialFiles(input)]).toEqual([copy]);
    const readable = readableCredentialFiles(input);
    expect(readable.has(copy)).toBe(true);
    expect(readable.has(path.join(root, "target/other/server.pfx"))).toBe(false);
    const rules = buildCredentialDenyRules(
      credentialRoots(input),
      readable,
      replaceableCredentialFiles(input)
    );
    expect(rules).toContain(`(allow file-write-unlink (literal "${copy}"))`);
    clearCommittedCredentialCache();
  });
});

describe("findCredentialFiles", () => {
  it("finds credential files, skips templates, dependency and build output", () => {
    const root = seedProject();
    const found = findCredentialFiles(root).map((file) => path.relative(root, file));
    expect(found.sort()).toEqual(
      [".env", ".env.local", "api/credentials.json", "certs/server.PEM", "keys/id_ed25519"].sort()
    );
  });

  it("serves a repeated scan from memory until the cache is cleared", () => {
    const root = seedProject();
    const before = findCredentialFiles(root).length;
    fs.writeFileSync(path.join(root, "late.pem"), "x");
    expect(findCredentialFiles(root)).toHaveLength(before);
    clearCredentialScanCache();
    expect(findCredentialFiles(root)).toHaveLength(before + 1);
  });

  it("stops at its entry budget", () => {
    const root = seedProject();
    expect(findCredentialFiles(root, 2).length).toBeLessThan(5);
  });

  it("names the directories a budget-cut walk left unread, none when it finished", () => {
    const root = seedProject();
    expect(findUnscannedCredentialDirectories(root)).toEqual([]);
    clearCredentialScanCache();
    const unscanned = findUnscannedCredentialDirectories(root, 2);
    expect(unscanned.length).toBeGreaterThan(0);
    expect(unscanned.every((dir) => dir.startsWith(root + path.sep))).toBe(true);
    // The listing in hand is still read for files, so the root never has to be closed.
    clearCredentialScanCache();
    expect(findCredentialFiles(root, 0).some((file) => path.dirname(file) === root)).toBe(
      findCredentialFiles(root).some((file) => path.dirname(file) === root)
    );
  });
});

describe("bwrap credential masks", () => {
  it("masks each credential file present at spawn with /dev/null and write-protects the git hooks", async () => {
    const root = seedProject();
    fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    fs.writeFileSync(path.join(root, ".git", "config"), "[core]\n");
    const bin = makeTempDirSync("mokun-bwrap-bin-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { argv } = buildBwrapArgv({ workspaceRoot: root, fullNetwork: false }, ["/bin/sh"]);
    const nullMasks = argv
      .flatMap((arg, i) =>
        arg === "--ro-bind" && argv[i + 1] === "/dev/null"
          ? [path.relative(root, argv[i + 2]!)]
          : []
      )
      .filter((file) => !file.startsWith(".."));
    expect(nullMasks.sort()).toEqual(
      [".env", ".env.local", "api/credentials.json", "certs/server.PEM", "keys/id_ed25519"].sort()
    );
    const { dirs, files } = gitProtectedPaths(root);
    for (const target of [...dirs, ...files].filter((entry) => fs.existsSync(entry))) {
      const at = argv.findIndex((arg, i) => arg === "--ro-bind" && argv[i + 1] === target);
      expect(at).toBeGreaterThan(argv.lastIndexOf("--bind", argv.indexOf("--")) - 1);
      expect(argv[at + 2]).toBe(target);
    }
  });
});

describe("Windows credential denies", () => {
  it("hands the files present and the git hooks to the account's per-spawn ACE denies", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const wrap = vi.fn((_params: Record<string, unknown>) => ({ argv: ["srt-win.exe"], env: {} }));
    setWindowsSandboxModulesForTest({
      srt: {
        SandboxManager: {
          initialize: vi.fn(async () => undefined),
          getProxyPort: () => 1,
          getSocksProxyPort: () => 2,
          getProxyAuthToken: () => "t"
        },
        getWindowsSandboxUserStatusAsync: vi.fn(async () => ({ sid: "S-1-5-21-1" })),
        expandWindowsFsPaths: (paths: readonly string[]) => [...paths],
        parseWindowsBinShell: (shell: string) => ({ exe: shell, args: ["-c"] })
      },
      wrapCommandWithSandboxWindows: wrap,
      grantKept: vi.fn(async () => undefined),
      grantKeptSync: vi.fn()
    } as unknown as WindowsSandboxModules);
    const root = seedProject();
    vi.spyOn(os, "homedir").mockReturnValue(makeTempDirSync("mokun-cred-home-"));
    fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    const profile = { workspaceRoot: root, fullNetwork: false };
    await prepareWindowsSandboxSession(profile);
    buildWindowsSandboxArgv(profile, "npm run dev", "C:\\Git\\bin\\bash.exe");
    const call = wrap.mock.calls[0]?.[0] as { denyRead: string[]; denyWrite: string[] };
    expect(call.denyRead.map((file) => path.relative(root, file)).sort()).toContain(".env");
    expect(call.denyRead.some((file) => file.endsWith(".env.example"))).toBe(false);
    expect(call.denyWrite).toEqual([path.join(fs.realpathSync(root), ".git", "hooks")]);
  });
});

describe("credential denial guidance", () => {
  it("names the credential file a denial line mentions", () => {
    expect(deniedCredentialFile("cat: .env: Operation not permitted")).toBe(".env");
    expect(
      deniedCredentialFile("Error: EPERM: operation not permitted, open '/app/.env.local'")
    ).toBe("/app/.env.local");
    expect(deniedCredentialFile("cat: notes.txt: Operation not permitted")).toBeUndefined();
    expect(deniedCredentialFile("cat: .env.example: Operation not permitted")).toBeUndefined();
    expect(deniedCredentialFile("loaded .env")).toBeUndefined();
  });

  it("tells the model the file is closed and that escalate asks the user", () => {
    const hint = sandboxEscalateHint("sandbox-exec", {
      command: "npm run dev",
      output: "Error: EPERM: operation not permitted, open '/app/.env'"
    });
    expect(hint).toContain("credential file");
    expect(hint).toContain("escalate=true");
    expect(hint).toContain("for this chat");
    expect(
      sandboxEscalateHint("sandbox-exec", { output: "mkdir: x: Operation not permitted" })
    ).not.toContain("credential file");
  });
});

describe("widened credential files", () => {
  it("re-allows exactly the granted file for reads, after the deny and not for other credential files", () => {
    const root = seedProject();
    const env = path.join(root, ".env");
    const profile = buildSeatbeltProfile({
      workspaceRoot: root,
      fullNetwork: false,
      widenedCredentialFiles: [env]
    });
    const allow = `(allow file-read-data (literal "${env}"))`;
    expect(profile).toContain(allow);
    expect(profile.indexOf(allow)).toBeGreaterThan(profile.indexOf("(deny file-read-data (regex"));
    // Nothing else opens: no other credential literal, no unlink or write allowance for the file.
    expect(profile.match(/\(allow file-read-data \(literal "[^"]*\.env[^"]*"\)\)/g)).toEqual([
      allow
    ]);
    expect(profile).not.toContain(`(allow file-write-unlink (literal "${env}"))`);
    expect(profile).toContain("(deny file-write-unlink (regex");
  });

  it("ignores a file that is not a credential file under the roots", () => {
    const root = seedProject();
    const outside = path.join(makeTempDirSync("mokun-cred-out-"), ".env");
    fs.writeFileSync(outside, "x\n");
    const profile = buildSeatbeltProfile({
      workspaceRoot: root,
      fullNetwork: false,
      widenedCredentialFiles: [
        outside,
        path.join(root, "src/app.ts"),
        path.join(root, ".env.example")
      ]
    });
    expect(profile).not.toMatch(/\(allow file-read-data \(literal "[^"]*(?:app\.ts|\.env)"\)\)/);
    expect(profile).not.toContain(`(literal "${outside}")`);
  });

  it("leaves the granted file unmasked on bwrap while the others stay masked", async () => {
    const root = seedProject();
    const bin = makeTempDirSync("mokun-bwrap-bin-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { argv } = buildBwrapArgv(
      {
        workspaceRoot: root,
        fullNetwork: false,
        widenedCredentialFiles: [path.join(root, ".env")]
      },
      ["/bin/sh"]
    );
    const masked = argv.flatMap((arg, i) =>
      arg === "--ro-bind" && argv[i + 1] === "/dev/null" ? [path.relative(root, argv[i + 2]!)] : []
    );
    expect(masked).not.toContain(".env");
    expect(masked).toContain(".env.local");
    expect(masked).toContain("keys/id_ed25519");
  });

  it("drops the granted file from the Windows read denies", async () => {
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { windowsProjectDenies } = await import("./windows-project-denies.js");
    const root = seedProject();
    vi.spyOn(os, "homedir").mockReturnValue(makeTempDirSync("mokun-cred-home-"));
    const denies = windowsProjectDenies({
      workspaceRoot: root,
      fullNetwork: false,
      widenedCredentialFiles: [path.join(root, ".env")]
    });
    const denied = denies.denyRead.map((file) => path.relative(root, file));
    expect(denied).not.toContain(".env");
    expect(denied).toContain(".env.local");
  });
});

describe("denial facts", () => {
  it("resolves a denied credential file against the cwd, inside the roots only", () => {
    const root = seedProject();
    const facts = sandboxDenialFacts({
      output: `PermissionError: [Errno 1] Operation not permitted: '${path.join(root, ".env")}'\ncat: keys/id_ed25519: Operation not permitted`,
      cwd: root,
      roots: [root]
    });
    expect(facts.credentialFiles.map((file) => path.relative(root, file)).sort()).toEqual([
      ".env",
      "keys/id_ed25519"
    ]);
    expect(facts.hosts).toEqual([]);
  });

  it("names no file outside the roots, no template, and no file that does not exist", () => {
    const root = seedProject();
    const out = sandboxDenialFacts({
      output: [
        "cat: /Users/alice/.aws/credentials: Operation not permitted",
        "cat: .env.example: Operation not permitted",
        "cat: missing/.env: Operation not permitted"
      ].join("\n"),
      cwd: root,
      roots: [root]
    });
    expect(out.credentialFiles).toEqual([]);
  });

  it("carries the hosts the proxy refused and offers the widening in the hint", () => {
    const facts = { credentialFiles: [], hosts: ["events.example.org"] };
    const hint = sandboxEscalateHint("sandbox-exec", {
      output: "curl: (56) CONNECT tunnel failed",
      facts
    });
    expect(hint).toContain("`events.example.org`");
    expect(hint).toContain("while the sandbox stays on");
  });
});
