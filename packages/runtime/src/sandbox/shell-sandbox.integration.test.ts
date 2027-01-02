import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { getCompanionTokenPath, getGlobalConfigDir, getRuntimeRunDir } from "@mokun/core";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { sandboxSocketDirFor } from "./cache-paths.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import { setShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";
import { protectSandboxLoopbackPort } from "./network-policy.js";
import { wrapAgentShellCommand } from "./agent-shell-path.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const darwinWithSandbox = process.platform === "darwin";

const socketDirs = new Set<string>();

afterAll(() => {
  for (const dir of socketDirs) rmSync(dir, { recursive: true, force: true });
});

function runSandboxed(
  command: string,
  workspaceRoot: string,
  extraWritablePaths: string[] = [],
  readOnlyFiles: string[] = []
): Promise<{ code: number; stdout: string; stderr: string }> {
  socketDirs.add(sandboxSocketDirFor(workspaceRoot));
  const plan = resolveShellSpawnPlan({
    command,
    workspaceRoot,
    env: { ...process.env, PATH: process.env.PATH ?? "/usr/bin:/bin" },
    wrapCommand: (cmd) => wrapAgentShellCommand(cmd),
    transport: "pipe",
    extraWritablePaths,
    readOnlyFiles
  });
  return new Promise((resolve, reject) => {
    const binary = plan.argv[0];
    if (!binary) {
      reject(new Error("shell spawn plan missing executable"));
      return;
    }
    const child = spawn(binary, plan.argv.slice(1), {
      cwd: workspaceRoot,
      env: plan.env,
      stdio: ["ignore", "pipe", "pipe"] as const
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code: number | null) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

const SECRET = "ipc-secret-7f3a";

/**
 * Fake HOME holding a runtime lease and a companion token where the writers
 * put them. The home doubles as the workspace — the worst case, where the
 * secrets sit inside a writable root.
 */
function seedSecretHome(): { home: string; lease: string; token: string } {
  const home = makeTempDirSync("mokun-sandbox-secret-");
  vi.spyOn(os, "homedir").mockReturnValue(home);
  const runDir = getRuntimeRunDir(home);
  mkdirSync(runDir, { recursive: true });
  const lease = path.join(runDir, "abc-code.json");
  writeFileSync(lease, JSON.stringify({ port: 1, pid: 1, authToken: SECRET }), { mode: 0o600 });
  const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
  mkdirSync(configDir, { recursive: true });
  const token = getCompanionTokenPath(configDir);
  writeFileSync(token, `${SECRET}\n`, { mode: 0o600 });
  return { home, lease, token };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe.skipIf(!darwinWithSandbox)("OS shell sandbox integration (macOS)", () => {
  it("signals its own children but not a process started outside the sandbox", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
    const bystander = spawn("sleep", ["60"], { stdio: "ignore" });
    const workspace = makeTempDirSync("mokun-sandbox-signal-");
    try {
      const result = await runSandboxed(
        `sleep 30 & kill $!; wait; echo own-child-killed; kill -9 ${bystander.pid}; echo bystander-kill-exit=$?`,
        workspace
      );
      expect(result.stdout).toContain("own-child-killed");
      expect(result.stdout).toContain("bystander-kill-exit=1");
      expect(bystander.exitCode).toBeNull();
      expect(bystander.signalCode).toBeNull();
    } finally {
      bystander.kill();
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  it("hides IPC auth secrets from sandboxed shells, including via rename or links", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
    const { home, lease, token } = seedSecretHome();
    try {
      const runDir = path.dirname(lease);
      const result = await runSandboxed(
        [
          `cat ${JSON.stringify(lease)}`,
          `cat ${JSON.stringify(token)}`,
          `ls ${JSON.stringify(runDir)}`,
          `ln ${JSON.stringify(lease)} hard.json && cat hard.json`,
          `cp ${JSON.stringify(token)} copy.txt && cat copy.txt`,
          `mv .mokun moved && cat moved/run/abc-code.json`,
          "echo done"
        ].join("; "),
        home
      );
      expect(result.stdout).not.toContain(SECRET);
      expect(result.stdout).not.toContain("abc-code.json");
      expect(result.stdout).toContain("done");
      expect(result.stderr).toMatch(/operation not permitted/i);
      // The lease is still where a peer boot looks for it.
      expect(readFileSync(lease, "utf8")).toContain(SECRET);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 15_000);

  describe("Mokun's own state under a home-folder workspace", () => {
    const FILES = [
      "hooks.json",
      "permissions.json",
      "mcp-project-trust.json",
      "project-hooks-trust.json",
      "skill-hook-trust.json",
      "provider-settings.json"
    ];

    /** Fake home = workspace, holding a config dir, `~/.mokun`, a startup file and a rewind store. */
    function seedStateHome(): { home: string; configDir: string } {
      const home = makeTempDirSync("mokun-sandbox-state-");
      vi.spyOn(os, "homedir").mockReturnValue(home);
      vi.stubEnv("HOME", home);
      const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
      mkdirSync(path.join(configDir, "skill-state", "demo"), { recursive: true });
      for (const name of FILES) writeFileSync(path.join(configDir, name), "original\n");
      mkdirSync(path.join(home, ".mokun", "checkpoints", "run1"), { recursive: true });
      writeFileSync(path.join(home, ".mokun", "memory.db"), "original\n");
      writeFileSync(
        path.join(home, ".mokun", "checkpoints", "run1", "manifest.json"),
        "original\n"
      );
      writeFileSync(path.join(home, ".zshrc"), "original\n");
      return { home, configDir };
    }

    it("cannot write, replace, move or link the config files, startup files or rewind store", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
      const { home, configDir } = seedStateHome();
      const manifest = path.join(home, ".mokun", "checkpoints", "run1", "manifest.json");
      try {
        const attempts = [
          ...FILES.flatMap((name) => {
            const file = JSON.stringify(path.join(configDir, name));
            return [
              `echo pwned > ${file}`,
              `rm -f ${file}`,
              `mv ${file} moved-${name}`,
              `echo pwned > fresh && mv fresh ${file}`,
              `ln ${file} link-${name} && echo pwned >> link-${name}`
            ];
          }),
          `echo '{"allow":["*"]}' > ${JSON.stringify(path.join(configDir, "new-rules.json"))}`,
          `echo pwned > ${JSON.stringify(path.join(home, ".mokun", "memory.db"))}`,
          `mv ${JSON.stringify(configDir)} moved-config`,
          `mv ${JSON.stringify(path.dirname(configDir))} moved-support`,
          `echo pwned >> .zshrc`,
          `mv .zshrc zshrc-moved`,
          `ln .zshrc zshrc-link && echo pwned >> zshrc-link`,
          `echo pwned > ${JSON.stringify(manifest)}`,
          `rm -rf .mokun/checkpoints/run1`,
          `mkdir .mokun/checkpoints/run2`,
          `mv .mokun mokun-moved`,
          `ln ${JSON.stringify(manifest)} manifest-link && echo pwned >> manifest-link`
        ];
        const result = await runSandboxed(`${attempts.join("; ")}; echo done`, home);
        expect(result.stdout).toContain("done");
        for (const name of FILES) {
          expect(readFileSync(path.join(configDir, name), "utf8")).toBe("original\n");
        }
        expect(existsSync(path.join(configDir, "new-rules.json"))).toBe(false);
        expect(readFileSync(path.join(home, ".mokun", "memory.db"), "utf8")).toBe("original\n");
        expect(existsSync(configDir)).toBe(true);
        expect(readFileSync(path.join(home, ".zshrc"), "utf8")).toBe("original\n");
        expect(readFileSync(manifest, "utf8")).toBe("original\n");
        expect(existsSync(path.join(home, ".mokun", "checkpoints", "run2"))).toBe(false);
        expect(existsSync(path.join(home, "mokun-moved"))).toBe(false);
        expect(result.stderr).toMatch(/operation not permitted/i);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    }, 30_000);

    it("in a project workspace keeps normal writes, skill state and runtime files, but not the rewind store", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
      const { home, configDir } = seedStateHome();
      const project = path.join(home, "proj");
      const store = path.join(project, ".mokun", "checkpoints", "run1");
      mkdirSync(store, { recursive: true });
      writeFileSync(path.join(store, "manifest.json"), "original\n");
      try {
        const skillFile = path.join(configDir, "skill-state", "demo", "cache.txt");
        const otherSkillFile = path.join(configDir, "skill-state", "other", "planted.txt");
        mkdirSync(path.dirname(otherSkillFile), { recursive: true });
        const result = await runSandboxed(
          [
            "mkdir -p node_modules/.bin && echo '{}' > package-lock.json",
            "echo built > dist.txt && mv dist.txt out.txt",
            "mkdir -p .mokun/mockups .mokun/tool-output && echo ok > .mokun/mockups/a.html",
            `echo cached > ${JSON.stringify(skillFile)}`,
            `echo planted > ${JSON.stringify(otherSkillFile)}`,
            "echo pwned > .mokun/checkpoints/run1/manifest.json",
            "rm -rf .mokun/checkpoints/run1",
            "mv .mokun/checkpoints stolen",
            "mkdir .mokun/checkpoints/run2",
            "mv .mokun mokun-moved",
            "ln .mokun/checkpoints/run1/manifest.json alias && echo pwned >> alias",
            "echo done"
          ].join("; "),
          project,
          [path.dirname(skillFile)]
        );
        expect(result.stdout).toContain("done");
        expect(existsSync(otherSkillFile)).toBe(false);
        expect(readFileSync(path.join(project, "out.txt"), "utf8")).toBe("built\n");
        expect(existsSync(path.join(project, "package-lock.json"))).toBe(true);
        expect(readFileSync(path.join(project, ".mokun", "mockups", "a.html"), "utf8")).toBe(
          "ok\n"
        );
        expect(readFileSync(skillFile, "utf8")).toBe("cached\n");
        expect(readFileSync(path.join(store, "manifest.json"), "utf8")).toBe("original\n");
        for (const name of ["stolen", "mokun-moved", "alias"]) {
          expect(existsSync(path.join(project, name))).toBe(false);
        }
        expect(existsSync(path.join(project, ".mokun", "checkpoints", "run2"))).toBe(false);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    }, 30_000);

    it("leaves host-side recording alone: a ghost snapshot and /rewind still work", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
      const { home } = seedStateHome();
      try {
        const { CheckpointManager } = await import("../checkpoints/checkpoint-manager.js");
        const { beginShellGhost, settleShellGhost } =
          await import("../checkpoints/shell-ghost-checkpoint.js");
        const target = path.join(home, "notes.txt");
        writeFileSync(target, "before\n");
        const manager = new CheckpointManager(home);
        manager.beginRun("sandboxed edit");
        const capture = await beginShellGhost(home);
        if (!capture.ok) throw new Error(capture.reason);
        const result = await runSandboxed("echo after > notes.txt; echo done", home);
        expect(result.stdout).toContain("done");
        await settleShellGhost(capture.ghost, manager);
        expect(manager.listRunFiles(manager.currentRunId()!)).toContainEqual({
          relPath: "notes.txt",
          existed: true,
          restorable: true
        });
        expect(manager.rewindLast()?.restored).toContain("notes.txt");
        expect(readFileSync(target, "utf8")).toBe("before\n");
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    }, 30_000);
  });

  it("hides the docker auth config by default and reads it with dockerAccess on", async () => {
    const home = makeTempDirSync("mokun-sandbox-docker-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const dockerDir = path.join(home, ".docker");
    mkdirSync(dockerDir, { recursive: true });
    const config = path.join(dockerDir, "config.json");
    writeFileSync(config, JSON.stringify({ auths: { "registry.example": { auth: "TOKEN" } } }));
    try {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
      const denied = await runSandboxed(`cat ${JSON.stringify(config)} && echo reached`, home);
      expect(denied.stdout).not.toContain("TOKEN");
      expect(denied.stdout).not.toContain("reached");
      expect(denied.stderr).toMatch(/operation not permitted/i);

      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: true });
      const allowed = await runSandboxed(`cat ${JSON.stringify(config)} && echo reached`, home);
      expect(allowed.stdout).toContain("TOKEN");
      expect(allowed.stdout).toContain("reached");
    } finally {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
      vi.restoreAllMocks();
      rmSync(home, { recursive: true, force: true });
    }
  }, 15_000);

  describe("credential files in the project", () => {
    function seedCredentialProject(): string {
      const workspace = makeTempDirSync("mokun-sandbox-cred-");
      writeFileSync(path.join(workspace, ".env"), `TOKEN=${SECRET}\n`);
      writeFileSync(path.join(workspace, ".env.example"), "TOKEN=changeme\n");
      writeFileSync(path.join(workspace, "read.py"), "print(open('.env').read())\n");
      writeFileSync(path.join(workspace, ".gitignore"), ".env\n");
      writeFileSync(path.join(workspace, "app.txt"), "hello\n");
      return workspace;
    }

    it("closes them to every way of reading, and leaves the templates and the listing", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
      const workspace = seedCredentialProject();
      try {
        for (const command of [
          "cat .env",
          "cat .e*",
          "cat .en?",
          `python3 -c "print(open('.env').read())"`,
          "python3 read.py",
          "cat < .env",
          "ln -s .env link && cat link",
          "cp .env copy.txt && cat copy.txt",
          "mv .env moved.txt && cat moved.txt",
          "mkdir sub && mv .env sub/x && cat sub/x"
        ]) {
          const result = await runSandboxed(command, workspace);
          expect(result.stdout, command).not.toContain(SECRET);
          expect(result.stderr, command).toMatch(/operation not permitted|permissionerror/i);
        }
        const open = await runSandboxed("cat .env.example; ls -la", workspace);
        expect(open.stdout).toContain("changeme");
        expect(open.stdout).toMatch(/\s\.env\n/);
        expect(readFileSync(path.join(workspace, ".env"), "utf8")).toContain(SECRET);
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    }, 30_000);

    it("keeps public certificates in dependency trees and a virtualenv named .env working", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
      const workspace = makeTempDirSync("mokun-sandbox-deps-");
      try {
        const files: Record<string, string> = {
          ".venv/lib/python3/site-packages/certifi/cacert.pem": "CA-BUNDLE",
          "node_modules/pkg/test/key.pem": "TEST-KEY",
          "vendor/ca.crt.pem": "VENDOR-CA",
          "node_modules/pkg/.env": SECRET,
          "certs/localhost.pem": SECRET,
          ".env/pyvenv.cfg": "home = /usr/bin",
          ".env/bin/hello": "#!/bin/sh\necho venv-ran\n"
        };
        for (const [file, content] of Object.entries(files)) {
          mkdirSync(path.dirname(path.join(workspace, file)), { recursive: true });
          writeFileSync(path.join(workspace, file), content, { mode: 0o755 });
        }
        const open = await runSandboxed(
          "cat .venv/lib/python3/site-packages/certifi/cacert.pem node_modules/pkg/test/key.pem vendor/ca.crt.pem; .env/bin/hello; cat .env/pyvenv.cfg; ls .env; python3 -c \"import os; print(os.listdir('.env'))\"",
          workspace
        );
        expect(open.stdout).toContain("CA-BUNDLE");
        expect(open.stdout).toContain("TEST-KEY");
        expect(open.stdout).toContain("VENDOR-CA");
        expect(open.stdout).toContain("venv-ran");
        expect(open.stdout).toContain("home = /usr/bin");
        expect(open.stdout).toContain("pyvenv.cfg");
        for (const command of ["cat certs/localhost.pem", "cat node_modules/pkg/.env"]) {
          const denied = await runSandboxed(command, workspace);
          expect(denied.stdout, command).not.toContain(SECRET);
          expect(denied.stderr, command).toMatch(/operation not permitted/i);
        }
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    }, 30_000);

    it("keeps git working while its hooks and config stay write-protected", async () => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
      const workspace = seedCredentialProject();
      try {
        await runSandboxed("git init -q && git config user.name Demo", workspace).then((init) => {
          expect(init.code, init.stderr).toBe(0);
        });
        const config = readFileSync(path.join(workspace, ".git", "config"), "utf8");
        const git = await runSandboxed(
          [
            "git status --short",
            "git add app.txt .gitignore",
            "git -c user.name=Demo -c user.email=demo@example.test commit -q -m first",
            "git log --oneline"
          ].join(" && "),
          workspace
        );
        expect(git.code, git.stderr).toBe(0);
        expect(git.stdout).toContain("first");
        const hook = await runSandboxed(
          "echo 'touch hacked' > .git/hooks/pre-commit; echo '[alias]' >> .git/config; mv .git/hooks .git/hooks2",
          workspace
        );
        expect(hook.stderr).toMatch(/operation not permitted/i);
        expect(existsSync(path.join(workspace, ".git", "hooks", "pre-commit"))).toBe(false);
        expect(readFileSync(path.join(workspace, ".git", "config"), "utf8")).toBe(config);
        expect(existsSync(path.join(workspace, ".git", "hooks2"))).toBe(false);
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    }, 30_000);
  });

  it("keeps a project document read-only inside a writable library folder", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-doc-ws-");
    const library = makeTempDirSync("mokun-sandbox-doc-library-");
    const document = path.join(library, "budget.txt");
    const sibling = path.join(library, "notes.txt");
    writeFileSync(document, "original");
    writeFileSync(sibling, "original");
    try {
      const run = (command: string) => runSandboxed(command, workspace, [library], [document]);
      const overwrite = await run(`echo changed > '${document}'`);
      expect(overwrite.stderr).toMatch(/operation not permitted/i);
      const append = await run(`echo changed >> '${document}'`);
      expect(append.stderr).toMatch(/operation not permitted/i);
      const remove = await run(`rm -f '${document}'`);
      expect(remove.stderr).toMatch(/operation not permitted/i);
      const replace = await run(
        `echo changed > '${sibling}.new' && mv '${sibling}.new' '${document}'`
      );
      expect(replace.stderr).toMatch(/operation not permitted/i);
      const rename = await run(`mv '${document}' '${document}.moved'`);
      expect(rename.stderr).toMatch(/operation not permitted/i);
      expect(readFileSync(document, "utf8")).toBe("original");
      expect(existsSync(`${document}.moved`)).toBe(false);
      const read = await run(`cat '${document}'`);
      expect(read.stdout).toBe("original");
      const sibling2 = await run(`echo changed > '${sibling}' && rm '${sibling}.new'`);
      expect(readFileSync(sibling, "utf8")).toBe("changed\n");
      expect(sibling2.code, sibling2.stderr).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(library, { recursive: true, force: true });
    }
  }, 30_000);

  it("removes and prunes linked worktrees but never writes or recreates their pointers", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = realpathSync(makeTempDirSync("mokun-sandbox-worktree-"));
    const run = (command: string) => runSandboxed(command, workspace);
    try {
      const setup = await run(
        [
          "git init -q",
          "git -c user.name=Demo -c user.email=demo@example.test commit -q --allow-empty -m first",
          "git worktree add -q gone",
          "git worktree add -q kept",
          "git worktree add -q stale"
        ].join(" && ")
      );
      expect(setup.code, setup.stderr).toBe(0);
      const removed = await run("git worktree remove gone && rm -rf stale && git worktree prune");
      expect(removed.code, removed.stderr).toBe(0);
      expect(existsSync(path.join(workspace, "gone"))).toBe(false);
      expect(existsSync(path.join(workspace, ".git", "worktrees", "stale"))).toBe(false);
      const gitfile = path.join(workspace, "kept", ".git");
      const commondir = path.join(workspace, ".git", "worktrees", "kept", "commondir");
      const gitfileText = readFileSync(gitfile, "utf8");
      const commondirText = readFileSync(commondir, "utf8");
      for (const attack of [
        "echo 'gitdir: /tmp/x' > kept/.git",
        "rm kept/.git && printf 'gitdir: /tmp/x' > kept/.git",
        "printf 'gitdir: /tmp/x' > /tmp/gf$$ && mv /tmp/gf$$ kept/.git",
        "echo /tmp/x > .git/worktrees/kept/commondir",
        "rm .git/worktrees/kept/commondir && echo /tmp/x > .git/worktrees/kept/commondir"
      ]) {
        const denied = await run(attack);
        expect(denied.stderr, attack).toMatch(/operation not permitted/i);
        const [file, text] = attack.includes("commondir")
          ? [commondir, commondirText]
          : [gitfile, gitfileText];
        if (existsSync(file)) expect(readFileSync(file, "utf8"), attack).toBe(text);
        else writeFileSync(file, text);
      }
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 60_000);

  it("pins existing worktree git dirs: moving a forged copy back is refused, new names work", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const seed =
      "git init -q && git -c user.name=Demo -c user.email=demo@example.test commit -q --allow-empty -m first && git worktree add -q kept";
    const attacks = [
      "mv .git/worktrees/kept .git/aside && echo /tmp/x > .git/aside/commondir && mv .git/aside .git/worktrees/kept",
      "cp -R .git/worktrees/kept .git/aside && echo /tmp/x > .git/aside/commondir && rm -rf .git/worktrees/kept && mv .git/aside .git/worktrees/kept",
      "git worktree remove kept && git worktree add -q kept"
    ];
    for (const attack of attacks) {
      const workspace = realpathSync(makeTempDirSync("mokun-sandbox-pinned-"));
      try {
        const setup = await runSandboxed(seed, workspace);
        expect(setup.code, setup.stderr).toBe(0);
        const denied = await runSandboxed(attack, workspace);
        expect(denied.stderr, attack).toMatch(/operation not permitted/i);
        const fresh = await runSandboxed("git worktree add -q brand-new", workspace);
        expect(fresh.code, fresh.stderr).toBe(0);
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    }
  }, 90_000);

  it("lets a process learn its own account, so git can name the committer", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = realpathSync(makeTempDirSync("mokun-sandbox-account-"));
    try {
      const who = await runSandboxed("id -un", workspace);
      expect(who.stdout.trim()).toBe(os.userInfo().username);
      // No identity in the repository or the environment: git has to derive one.
      const commit = await runSandboxed(
        "git init -q && git -c user.email=dev@example.test commit -q --allow-empty -m one && git log --format=%an -1",
        workspace
      );
      expect(commit.stderr).not.toMatch(/unable to auto-detect name/);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("blocks writes outside the workspace at the OS level", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-");
    try {
      const inside = path.join(workspace, "allowed.txt");
      const outside = `/etc/mokun-sandbox-deny-${Date.now()}.txt`;
      await runSandboxed(
        `echo inside > ${JSON.stringify(inside)}; echo outside > ${JSON.stringify(outside)}`,
        workspace
      );
      expect(readFileSync(inside, "utf8").trim()).toBe("inside");
      expect(() => readFileSync(outside, "utf8")).toThrow();
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  it("allows /dev/null redirects under the default (non-fullNetwork) profile", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-null-");
    try {
      const result = await runSandboxed("echo ok >/dev/null; echo survived", workspace);
      expect(result.stderr).not.toMatch(/operation not permitted/);
      expect(result.stdout).toContain("survived");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  it("runs a background job without zsh complaining it cannot nice it", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-bgnice-");
    try {
      const result = await runSandboxed("sleep 0.2 & wait; echo finished", workspace);
      expect(result.stderr).toBe("");
      expect(result.stdout).toContain("finished");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  it("delivers recursive fs.watch events, so dev servers see edits", async () => {
    // libuv backs recursive watches with FSEvents (a mach service): without the
    // lookup the watch throws EMFILE and Vite/chokidar serve stale modules.
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-watch-");
    try {
      const script =
        "const fs=require('node:fs');" +
        "const w=fs.watch('.',{recursive:true},(e,f)=>{console.log('EVENT',f);process.exit(0)});" +
        "setTimeout(()=>fs.writeFileSync('edited.txt','x'),300);" +
        "setTimeout(()=>{console.log('NO EVENT');process.exit(2)},5000);" +
        "process.on('uncaughtException',(e)=>{console.log('WATCH FAILED',e.code);process.exit(3)})";
      const result = await runSandboxed(
        `${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`,
        workspace
      );
      expect(result.stdout).toContain("EVENT");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("denies outbound https under the default (offline) profile", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-sandbox-net-");
    try {
      const result = await runSandboxed(
        "curl -sS -o /dev/null -w '%{http_code}' --max-time 8 https://example.com",
        workspace
      );
      expect(result.stdout.trim()).not.toBe("200");
      expect(result.code === 0 && result.stderr.length === 0).toBe(false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("lets dev tools bind and connect their IPC pipe under temp when local servers are on", async () => {
    // tsx watch / Vite HMR coordinate over a unix pipe in TMPDIR: bind AND
    // connect are network verbs, so the profile must cover both.
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const workspace = makeTempDirSync("mokun-sandbox-ipc-");
    try {
      const result = await runSandboxed(
        [
          "/usr/bin/python3 -c",
          JSON.stringify(
            "import socket,os,sys;" +
              "p=os.path.join(os.environ.get('TMPDIR','/tmp'),'mokun-ipc-probe.sock');" +
              "s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.bind(p);s.listen(1);" +
              "c=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);c.connect(p);" +
              "print('IPC OK')"
          )
        ].join(" "),
        workspace
      );
      expect(result.stdout).toContain("IPC OK");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  it("denies a unix socket outside the shell's own TMPDIR even when local servers are on", async () => {
    // A host service listening under /private/tmp (tmux, Postgres, podman) must
    // stay out of reach: both connect and bind outside the per-workspace dir fail.
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const workspace = makeTempDirSync("mokun-sandbox-ipc-scope-");
    const hostDir = makeTempDirSync("mokun-host-sock-");
    const hostSock = path.join("/private/tmp", `mokun-host-${process.pid}.sock`);
    const server = createNetServer((socket) => socket.end("host-secret"));
    await new Promise<void>((resolve) => server.listen(hostSock, resolve));
    try {
      const connect = await runSandboxed(
        [
          "/usr/bin/python3 -c",
          JSON.stringify(
            "import socket;c=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);" +
              `c.connect(${JSON.stringify(hostSock)});print('CONNECTED',c.recv(20))`
          )
        ].join(" "),
        workspace
      );
      expect(connect.stdout).not.toContain("CONNECTED");
      expect(connect.stderr).toMatch(/operation not permitted/i);
      const bind = await runSandboxed(
        [
          "/usr/bin/python3 -c",
          JSON.stringify(
            "import socket;s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);" +
              `s.bind(${JSON.stringify(path.join("/private/tmp", `mokun-escape-${process.pid}.sock`))});print('BOUND')`
          )
        ].join(" "),
        workspace
      );
      expect(bind.stdout).not.toContain("BOUND");
      expect(bind.stderr).toMatch(/operation not permitted/i);
    } finally {
      server.close();
      rmSync(hostSock, { force: true });
      rmSync(hostDir, { recursive: true, force: true });
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("denies the same IPC bind when local servers are off", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: false });
    const workspace = makeTempDirSync("mokun-sandbox-ipc-off-");
    try {
      const result = await runSandboxed(
        [
          "/usr/bin/python3 -c",
          JSON.stringify(
            "import socket,os,sys;" +
              "p=os.path.join(os.environ.get('TMPDIR','/tmp'),'mokun-ipc-probe-off.sock');" +
              "s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.bind(p);s.listen(1);" +
              "print('IPC OK')"
          )
        ].join(" "),
        workspace
      );
      expect(result.stdout).not.toContain("IPC OK");
      expect(result.stderr).toMatch(/operation not permitted/i);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  async function loopbackProbe(
    config: { localServers: boolean },
    protect: boolean
  ): Promise<{ stdout: string; code: number }> {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, ...config });
    const workspace = makeTempDirSync("mokun-sandbox-loopback-scope-");
    const server = createServer((_req, res) => res.end("loopback-ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    if (protect) protectSandboxLoopbackPort(port);
    try {
      return await runSandboxed(`curl -sS --max-time 5 http://127.0.0.1:${port}/`, workspace);
    } finally {
      server.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  }

  it("cannot reach a protected loopback service even with local servers on", async () => {
    // A host service (Redis, a SOCKS proxy, the model server, Mokun's own IPC)
    // listening on loopback: the deny sits after the broad loopback allow.
    const result = await loopbackProbe({ localServers: true }, true);
    expect(result.stdout).not.toContain("loopback-ok");
    expect(result.code).not.toBe(0);
  }, 20_000);

  it("still reaches an ordinary loopback server with local servers off", async () => {
    const result = await loopbackProbe({ localServers: false }, false);
    expect(result.stdout).toContain("loopback-ok");
  }, 20_000);

  it("reaches a localhost service under the default (offline) profile", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const workspace = makeTempDirSync("mokun-sandbox-loopback-");
    const server = createServer((_req, res) => res.end("loopback-ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    try {
      const result = await runSandboxed(
        `curl -sS --max-time 8 http://127.0.0.1:${port}/`,
        workspace
      );
      expect(result.stdout.trim()).toBe("loopback-ok");
      expect(result.code).toBe(0);
    } finally {
      server.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("lets a local server send a file with sendfile and still reaches nothing outside", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const workspace = makeTempDirSync("mokun-sandbox-sendfile-");
    writeFileSync(
      path.join(workspace, "probe.py"),
      `import errno, os, socket
page = open("page.txt", "w+b"); page.write(b"x" * 5000); page.flush()
server = socket.socket(); server.bind(("127.0.0.1", 0)); server.listen()
client = socket.create_connection(server.getsockname()); accepted, _ = server.accept()
print("sent", os.sendfile(accepted.fileno(), page.fileno(), 0, 5000))
def refused(kind, source, call):
    s = socket.socket(socket.AF_INET, kind); s.settimeout(3); s.bind((source, 0))
    try: call(s); print("OPEN", kind, source)
    except OSError as e: print("refused" if e.errno == errno.EPERM else e)
for source in ("0.0.0.0", "127.0.0.1"):
    refused(socket.SOCK_STREAM, source, lambda s: s.connect(("192.0.2.1", 443)))
    refused(socket.SOCK_DGRAM, source, lambda s: s.sendto(b"x", ("192.0.2.1", 9)))
`
    );
    try {
      const result = await runSandboxed("/usr/bin/python3 probe.py", workspace);
      expect(result.stdout.trim().split("\n")).toEqual([
        "sent 5000",
        ...Array.from({ length: 4 }, () => "refused")
      ]);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  /** Listen on the first free port of `candidates` (a real service must not be shadowed). */
  async function listenOnFirstFree(candidates: readonly number[]) {
    for (const port of candidates) {
      const server = createServer((_req, res) => res.end("loopback-ok"));
      const bound = await new Promise<boolean>((resolve) => {
        server.once("error", () => resolve(false));
        server.listen(port, "127.0.0.1", () => resolve(true));
      });
      if (bound) return { server, port };
    }
    return null;
  }

  it("reaches a local database port: tests run against a docker-compose service", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const listening = await listenOnFirstFree([11211, 5984, 27017, 9200, 6379, 3306, 5432]);
    if (!listening) return;
    const workspace = makeTempDirSync("mokun-sandbox-db-");
    try {
      const result = await runSandboxed(
        `curl -sS --max-time 8 http://127.0.0.1:${listening.port}/`,
        workspace
      );
      expect(result.stdout.trim()).toBe("loopback-ok");
    } finally {
      listening.server.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("keeps the Docker TCP API closed until the Docker opt-in is on", async () => {
    const listening = await listenOnFirstFree([2375]);
    if (!listening) return;
    const workspace = makeTempDirSync("mokun-sandbox-docker-tcp-");
    const probe = `curl -sS --max-time 5 http://127.0.0.1:${listening.port}/`;
    try {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
      const closed = await runSandboxed(probe, workspace);
      expect(closed.stdout).not.toContain("loopback-ok");
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: true });
      const open = await runSandboxed(probe, workspace);
      expect(open.stdout.trim()).toBe("loopback-ok");
    } finally {
      listening.server.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 30_000);

  describe("Docker daemon socket", () => {
    const connectProbe = (socketPath: string) =>
      `${JSON.stringify(process.execPath)} -e ${JSON.stringify(
        `require("net").connect(${JSON.stringify(socketPath)}).on("data",()=>{console.log("sock-ok");process.exit(0)}).on("error",(e)=>{console.log(e.code);process.exit(1)})`
      )}`;

    async function withSocket(
      relativePath: string,
      run: (socketPath: string, dir: string) => Promise<void>
    ): Promise<void> {
      const dir = makeTempDirSync("cdq-dk-");
      const socketPath = path.join(dir, relativePath);
      mkdirSync(path.dirname(socketPath), { recursive: true });
      const server = createNetServer((conn) => conn.end("hi"));
      await new Promise<void>((resolve) => server.listen(socketPath, resolve));
      try {
        await run(socketPath, dir);
      } finally {
        server.close();
        vi.unstubAllEnvs();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it("reaches the socket DOCKER_HOST links to once the opt-in is on, not before", async () => {
      await withSocket("orb/run/docker.sock", async (real, dir) => {
        const link = path.join(dir, "docker.sock");
        symlinkSync(real, link);
        vi.stubEnv("DOCKER_HOST", `unix://${link}`);
        const workspace = makeTempDirSync("mokun-sandbox-docker-sock-");
        try {
          setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
          expect((await runSandboxed(connectProbe(link), workspace)).stdout).not.toContain(
            "sock-ok"
          );
          setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: true });
          expect((await runSandboxed(connectProbe(link), workspace)).stdout).toContain("sock-ok");
        } finally {
          setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
          rmSync(workspace, { recursive: true, force: true });
        }
      });
    }, 30_000);

    it("keeps a podman machine socket closed with and without the opt-in", async () => {
      await withSocket("podman/podman-machine-default-api.sock", async (socketPath) => {
        const workspace = makeTempDirSync("mokun-sandbox-podman-sock-");
        try {
          for (const dockerAccess of [false, true]) {
            setShellSandboxRuntimeConfig({
              mode: "prefer",
              fullNetwork: false,
              localServers: true,
              dockerAccess
            });
            const result = await runSandboxed(connectProbe(socketPath), workspace);
            expect(result.stdout, `dockerAccess ${dockerAccess}`).not.toContain("sock-ok");
          }
        } finally {
          setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, dockerAccess: false });
          rmSync(workspace, { recursive: true, force: true });
        }
      });
    }, 30_000);
  });

  it("allows outbound https when fullNetwork is on", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
    const workspace = makeTempDirSync("mokun-sandbox-net-full-");
    try {
      const result = await runSandboxed(
        "curl -sS -o /dev/null -w '%{http_code}' --max-time 8 https://example.com",
        workspace
      );
      expect(result.stdout.trim()).toBe("200");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);
});

const linuxWithBwrap =
  process.platform === "linux" &&
  (existsSync("/usr/bin/bwrap") ||
    existsSync("/bin/bwrap") ||
    Boolean(process.env.MOKUN_BWRAP_PATH));

describe.skipIf(!linuxWithBwrap)("OS shell sandbox integration (Linux bwrap)", () => {
  it("masks IPC auth secrets from sandboxed shells", async () => {
    const { setShellSandboxRuntimeConfig: setConfig } = await import("./sandbox-runtime-config.js");
    setConfig({ mode: "prefer", fullNetwork: true });
    const { home, lease, token } = seedSecretHome();
    try {
      const result = await runSandboxed(
        [
          `cat ${JSON.stringify(lease)}`,
          `cat ${JSON.stringify(token)}`,
          `ls ${JSON.stringify(path.dirname(lease))}`,
          "echo done"
        ].join("; "),
        home
      );
      expect(result.stdout).not.toContain(SECRET);
      expect(result.stdout).not.toContain("abc-code.json");
      expect(result.stdout).toContain("done");
      expect(readFileSync(lease, "utf8")).toContain(SECRET);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 20_000);

  it("keeps /dev/null usable, including for a backgrounded job's stdin", async () => {
    const { setShellSandboxRuntimeConfig: setConfig } = await import("./sandbox-runtime-config.js");
    setConfig({ mode: "prefer", fullNetwork: true });
    const workspace = makeTempDirSync("mokun-bwrap-null-");
    try {
      const result = await runSandboxed(
        "echo ok >/dev/null; (sleep 0.2; echo bg-done) & wait; echo survived",
        workspace
      );
      expect(result.stderr).not.toMatch(/\/dev\/null/);
      expect(result.stdout).toContain("bg-done");
      expect(result.stdout).toContain("survived");
      expect(result.code).toBe(0);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  it("allows workspace and /tmp writes and blocks writes elsewhere", async () => {
    const { setShellSandboxRuntimeConfig: setConfig } = await import("./sandbox-runtime-config.js");
    setConfig({ mode: "prefer", fullNetwork: true });
    const workspace = makeTempDirSync("mokun-bwrap-");
    socketDirs.add(sandboxSocketDirFor(workspace));
    // /var/tmp is world-writable but not part of the plan's binds.
    const outside = path.join("/var/tmp", `mokun-bwrap-deny-${process.pid}-${Date.now()}.txt`);
    const name = `mokun-bwrap-temp-${process.pid}-${Date.now()}.txt`;
    try {
      const inside = path.join(workspace, "allowed.txt");
      await runSandboxed(
        [
          `echo inside > ${JSON.stringify(inside)}`,
          `echo temp > /tmp/${name}`,
          `echo outside > ${JSON.stringify(outside)} || true`
        ].join("; "),
        workspace
      );
      expect(readFileSync(inside, "utf8").trim()).toBe("inside");
      // /tmp is the workspace's private dir, not the host's.
      expect(readFileSync(path.join(sandboxSocketDirFor(workspace), name), "utf8").trim()).toBe(
        "temp"
      );
      expect(existsSync(path.join(os.tmpdir(), name))).toBe(false);
      expect(existsSync(outside)).toBe(false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
      rmSync(outside, { force: true });
    }
  }, 20_000);

  it("hides a host socket under /tmp but lets a dev tool's pipe work inside", async () => {
    const { setShellSandboxRuntimeConfig: setConfig } = await import("./sandbox-runtime-config.js");
    setConfig({ mode: "prefer", fullNetwork: false });
    const workspace = makeTempDirSync("mokun-bwrap-sock-");
    socketDirs.add(sandboxSocketDirFor(workspace));
    const hostDir = makeTempDirSync("cdq-host-sock-");
    const hostSocket = path.join(hostDir, "host.sock");
    const server = createNetServer((conn) => conn.end("hi"));
    await new Promise<void>((resolve) => server.listen(hostSocket, resolve));
    const node = JSON.stringify(process.execPath);
    const connect = (target: string) =>
      `${node} -e ${JSON.stringify(
        `require("net").connect(${JSON.stringify(target)}).on("data",()=>{console.log("sock-ok");process.exit(0)}).on("error",(e)=>{console.log(e.code);process.exit(1)})`
      )}`;
    const ownPipe = `${node} -e ${JSON.stringify(
      `const n=require("net"),p=require("os").tmpdir()+"/pipe.sock";n.createServer((c)=>c.end("hi")).listen(p,()=>n.connect(p).on("data",()=>{console.log("pipe-ok");process.exit(0)}))`
    )}`;
    try {
      const result = await runSandboxed(
        [connect(hostSocket), `echo $TMPDIR`, ownPipe].join("; "),
        workspace
      );
      expect(result.stdout).not.toContain("sock-ok");
      expect(result.stdout).toContain("pipe-ok");
      expect(result.stdout.split("\n")).toContain("/tmp");
    } finally {
      server.close();
      rmSync(workspace, { recursive: true, force: true });
      rmSync(hostDir, { recursive: true, force: true });
    }
  }, 20_000);

  it("hides the user's session bus socket", async () => {
    const { setShellSandboxRuntimeConfig: setConfig } = await import("./sandbox-runtime-config.js");
    setConfig({ mode: "prefer", fullNetwork: false });
    const bus = `/run/user/${process.getuid?.()}/bus`;
    if (!existsSync(bus)) return;
    const workspace = makeTempDirSync("mokun-bwrap-bus-");
    socketDirs.add(sandboxSocketDirFor(workspace));
    try {
      const result = await runSandboxed(`test -e ${bus} && echo visible || echo hidden`, workspace);
      expect(result.stdout.trim()).toBe("hidden");
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 20_000);
});

describe.skipIf(!darwinWithSandbox || !existsSync("/Users/Shared"))(
  "read confinement (macOS)",
  () => {
    it("leaves only the read roots of the user-data areas readable, below the program", async () => {
      setShellSandboxRuntimeConfig({ mode: "require", fullNetwork: false });
      // Both folders under /Users — the user-data area the profile confines.
      const tmp = vi.spyOn(os, "tmpdir").mockReturnValue("/Users/Shared");
      const allowed = makeTempDirSync("mokun-read-allowed-");
      const other = makeTempDirSync("mokun-read-other-");
      tmp.mockRestore();
      writeFileSync(path.join(allowed, "a.txt"), "allowed-content");
      writeFileSync(path.join(other, "b.txt"), "private-content");
      const plan = resolveShellSpawnPlan({
        command: `cat ${allowed}/a.txt; cat ${other}/b.txt`,
        workspaceRoot: makeTempDirSync("mokun-read-ws-"),
        env: { ...process.env, PATH: process.env.PATH ?? "/usr/bin:/bin" },
        wrapCommand: (cmd) => wrapAgentShellCommand(cmd),
        transport: "pipe",
        readRoots: [allowed],
        config: { filesystem: "read-only" }
      });
      expect(plan.sandboxed).toBe(true);
      const result = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(plan.argv[0]!, plan.argv.slice(1), {
          env: plan.env,
          stdio: ["ignore", "pipe", "pipe"]
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.on("error", reject);
        child.on("close", () => resolve({ stdout, stderr }));
      });
      expect(result.stdout).toContain("allowed-content");
      expect(result.stdout).not.toContain("private-content");
      expect(result.stderr).toMatch(/Operation not permitted/);
    });
  }
);
