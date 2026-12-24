import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { getGlobalConfigDir } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { PROJECT_CONSENT_ENTRIES } from "../workspace-write/path-identity.js";
import { wrapAgentShellCommand } from "./agent-shell-path.js";
import { sandboxSocketDirFor } from "./cache-paths.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import { setShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";

const onMac = process.platform === "darwin";
const socketDirs = new Set<string>();

afterAll(() => {
  for (const dir of socketDirs) rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function collect(binary: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn(binary, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function runSandboxed(
  command: string,
  workspaceRoot: string,
  options: { env?: NodeJS.ProcessEnv; extraReadOnlyPaths?: string[] } = {}
): Promise<RunResult> {
  socketDirs.add(sandboxSocketDirFor(workspaceRoot));
  const plan = resolveShellSpawnPlan({
    command,
    workspaceRoot,
    env: { ...process.env, PATH: process.env.PATH ?? "/usr/bin:/bin", ...options.env },
    wrapCommand: (cmd) => wrapAgentShellCommand(cmd),
    transport: "pipe",
    ...(options.extraReadOnlyPaths ? { extraReadOnlyPaths: options.extraReadOnlyPaths } : {})
  });
  return collect(plan.argv[0]!, plan.argv.slice(1), workspaceRoot, plan.env);
}

/** Reads the argv/environment block of a pid through `kern.procargs2`. */
const PROCARGS_PROBE = [
  "import ctypes,sys",
  "libc=ctypes.CDLL('libc.dylib',use_errno=True)",
  "mib=(ctypes.c_int*3)(1,49,int(sys.argv[1]))",
  "n=ctypes.c_size_t(0)",
  "r=libc.sysctl(mib,3,None,ctypes.byref(n),None,0)",
  "buf=ctypes.create_string_buffer(n.value) if r==0 else None",
  "r=libc.sysctl(mib,3,buf,ctypes.byref(n),None,0) if buf else r",
  "print('visible' if buf and b'canary-env-value' in buf.raw else 'hidden')"
].join("\n");

describe.skipIf(!onMac)("foreign process environment (macOS)", () => {
  it("cannot be read from inside the sandbox, though it is readable outside and node, git, npm still run", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const holder = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], {
      env: { ...process.env, MOKUN_CANARY: "canary-env-value" },
      stdio: "ignore"
    });
    const workspace = makeTempDirSync("mokun-procenv-");
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      writeFileSync(path.join(workspace, "probe.py"), PROCARGS_PROBE);
      const probe = `/usr/bin/python3 -I probe.py ${holder.pid}`;
      const outside = await collect("/bin/sh", ["-c", probe], workspace, process.env);
      expect(outside.stdout.trim()).toBe("visible");
      const inside = await runSandboxed(
        `${probe}; node -e "console.log('node-ok')"; git init -q . && echo git-ok; npm --version >/dev/null && echo npm-ok`,
        workspace
      );
      expect(inside.stdout).toContain("hidden");
      expect(inside.stdout).not.toContain("visible");
      expect(inside.stdout).toContain("node-ok");
      expect(inside.stdout).toContain("git-ok");
      expect(inside.stdout).toContain("npm-ok");
    } finally {
      holder.kill();
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.skipIf(!onMac)("folders of the project consent files (macOS)", () => {
  it("cannot be made as a link, while folders and other links still work", async () => {
    const project = makeTempDirSync("mokun-consent-folder-");
    const result = await runSandboxed(
      [
        `mkdir drafts && echo '{}' > drafts/settings.local.json`,
        `ln -s drafts .claude || echo refused-claude`,
        `ln -s drafts .mokun || echo refused-mokun`,
        `ln -s drafts .later && { mv .later .claude || echo refused-move; }`,
        `mkdir .claude && echo '{}' > .claude/settings.json && echo made-folder`,
        `mkdir pkg && ln -s ../drafts pkg/.claude && echo made-other-link`
      ].join("; "),
      project
    );
    for (const line of [
      "refused-claude",
      "refused-mokun",
      "refused-move",
      "made-folder",
      "made-other-link"
    ]) {
      expect(result.stdout, result.stderr).toContain(line);
    }
    expect(existsSync(path.join(project, ".claude", "settings.local.json"))).toBe(false);
  }, 30_000);
});

describe.skipIf(!onMac)("every project consent entry under the sandbox (macOS)", () => {
  // Git owns the shared layers, so they stay writable; content gates judge what they say.
  const targets = PROJECT_CONSENT_ENTRIES.map((entry) => ({
    file: [...entry.segments, ...(entry.kind === "dir" ? ["x.md"] : [])].join("/"),
    shared: entry.layer === "shared"
  }));
  const report = (op: string, file: string, command: string) =>
    `{ ${command}; } 2>/dev/null && echo "did ${op} ${file}"`;
  const done = (stdout: string) => stdout.split("\n").filter(Boolean).sort();
  const allowed = (ops: readonly string[]) =>
    targets
      .filter((target) => target.shared)
      .flatMap((target) => ops.map((op) => `did ${op} ${target.file}`))
      .sort();

  function projectWith(state: "folders" | "files"): string {
    const project = makeTempDirSync("mokun-consent-entries-");
    for (const { file } of targets) {
      mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
      if (state === "files") writeFileSync(path.join(project, file), "original\n");
    }
    return project;
  }

  it("changes, replaces and deletes only the shared files", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const project = projectWith("files");
    const commands = targets.flatMap(({ file }) => [
      report("overwrite", file, `echo over > ${file}`),
      report("append", file, `echo more >> ${file}`),
      report("replace", file, `echo next > next.tmp && mv next.tmp ${file}`),
      report("delete", file, `rm ${file}`)
    ]);
    const result = await runSandboxed(
      [...commands, report("move", ".claude", "mv .claude aside")].join("; "),
      project
    );
    expect(done(result.stdout)).toEqual(allowed(["overwrite", "append", "replace", "delete"]));
    for (const { file, shared } of targets) {
      if (!shared) expect(readFileSync(path.join(project, file), "utf8"), file).toBe("original\n");
    }
  }, 30_000);

  it.each(["folders", "none"] as const)(
    "creates only the shared files where they are missing (existing: %s)",
    async (state) => {
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
      const project =
        state === "folders" ? projectWith("folders") : makeTempDirSync("mokun-consent-none-");
      const commands = targets.map(({ file }) =>
        report("create", file, `mkdir -p ${path.dirname(file)} && echo new > ${file}`)
      );
      const notes = report("create", "notes", "mkdir -p .claude && echo n > .claude/notes.md");
      const result = await runSandboxed([...commands, notes].join("; "), project);
      expect(done(result.stdout)).toEqual([...allowed(["create"]), "did create notes"].sort());
    },
    30_000
  );
});

describe.skipIf(!onMac)("Unix sockets of other programs (macOS)", () => {
  it("cannot be moved into the workspace, while the project's own socket and temp files work", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const project = makeTempDirSync("mokun-sock-ws-");
    const temp = makeTempDirSync("sk-");
    mkdirSync(path.join(temp, "d"));
    const foreign = net.createServer();
    await new Promise<void>((done) => foreign.listen(path.join(temp, "d", "s"), done));
    const probe = [
      "const net=require('net'),fs=require('fs');",
      "const s=net.createServer().listen('own',()=>net.connect('own',()=>{",
      "console.log('own-ok');process.exit(0)}))"
    ].join("");
    const quoted = JSON.stringify(temp);
    try {
      const result = await runSandboxed(
        [
          `mv ${quoted}/d/s moved-socket || echo refused-socket`,
          `mv ${quoted}/d moved-folder || echo refused-folder`,
          `mv ${quoted} moved-root || echo refused-root`,
          `node -e ${JSON.stringify(probe)}`,
          `echo x > ${quoted}/d/note && mv ${quoted}/d/note ${quoted}/d/kept && rm ${quoted}/d/kept && echo temp-ok`
        ].join("; "),
        project
      );
      for (const line of [
        "refused-socket",
        "refused-folder",
        "refused-root",
        "own-ok",
        "temp-ok"
      ]) {
        expect(result.stdout, result.stderr).toContain(line);
      }
      expect(existsSync(path.join(temp, "d", "s"))).toBe(true);
    } finally {
      await new Promise((done) => foreign.close(done));
    }
  }, 30_000);

  it("leaves a command's own sockets and dead leftovers free across runs", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false, localServers: true });
    const project = makeTempDirSync("mokun-sock-own-");
    const temp = makeTempDirSync("sk-");
    // Binds like a server that clears a stale socket first; `leave` exits without cleanup.
    writeFileSync(
      path.join(project, "serve.js"),
      [
        "const fs=require('fs'),net=require('net');",
        "const [file,leave]=process.argv.slice(2);",
        "if(fs.existsSync(file))fs.unlinkSync(file);",
        "const s=net.createServer().listen(file,()=>{",
        "if(leave)process.exit(0);s.close(()=>console.log('served'))});"
      ].join("\n")
    );
    const leftover = path.join(temp, "s");
    await collect(process.execPath, ["serve.js", leftover, "leave"], project, process.env);
    expect(existsSync(leftover)).toBe(true);

    const first = await runSandboxed(
      [
        `node serve.js "$TMPDIR/own" && node serve.js "$TMPDIR/own" && echo rebound`,
        `node serve.js "$TMPDIR/stale" leave; node serve.js ws-stale leave`,
        `mkdir "$TMPDIR/build" && node serve.js "$TMPDIR/build/s" leave; rm -rf "$TMPDIR/build" && echo built-removed`,
        `mkdir "$TMPDIR/out" && node serve.js "$TMPDIR/out/s" leave; mv "$TMPDIR/out" ${JSON.stringify(path.join(temp, "out"))} && rm -rf ${JSON.stringify(path.join(temp, "out"))} && echo moved-removed`,
        `rm ${JSON.stringify(leftover)} && echo leftover-removed`
      ].join("; "),
      project
    );
    for (const line of ["rebound", "built-removed", "moved-removed", "leftover-removed"]) {
      expect(first.stdout, first.stderr).toContain(line);
    }
    const second = await runSandboxed(
      `node serve.js "$TMPDIR/stale" && node serve.js ws-stale && echo restarted`,
      project
    );
    expect(second.stdout, second.stderr).toContain("restarted");
  }, 30_000);
});

describe.skipIf(!onMac)("Mokun config dir reads and a home-folder workspace (macOS)", () => {
  function seedHome() {
    const home = makeTempDirSync("mokun-isolation-home-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    vi.stubEnv("HOME", home);
    const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
    mkdirSync(path.join(configDir, "skills", "demo"), { recursive: true });
    mkdirSync(path.join(configDir, "sessions"), { recursive: true });
    writeFileSync(path.join(configDir, "mcp.json"), "mcp-secret-token\n");
    writeFileSync(path.join(configDir, "memories.db"), "memory-secret\n");
    writeFileSync(path.join(configDir, "sessions", "s1.json"), "session-secret\n");
    writeFileSync(path.join(configDir, "skills", "demo", "run.sh"), "echo skill-script-ran\n");
    return { home, configDir };
  }

  it("denies the config files and listing, runs a skill script, keeps a chat workspace inside usable", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const { home, configDir } = seedHome();
    const chat = path.join(configDir, "Chat Workspace", "c1");
    mkdirSync(chat, { recursive: true });
    try {
      const result = await runSandboxed(
        [
          `cat ${JSON.stringify(path.join(configDir, "mcp.json"))}`,
          `cat ${JSON.stringify(path.join(configDir, "memories.db"))}`,
          `cat ${JSON.stringify(path.join(configDir, "sessions", "s1.json"))}`,
          `ls ${JSON.stringify(configDir)}`,
          `sh ${JSON.stringify(path.join(configDir, "skills", "demo", "run.sh"))}`,
          `echo chat-ok > note.txt && cat note.txt`,
          `node -e "console.log(require('fs').realpathSync('.')===process.cwd()?'real-ok':'real-differs')"`
        ].join("; "),
        chat
      );
      expect(result.stdout).not.toMatch(/secret/);
      expect(result.stdout).not.toContain("mcp.json");
      expect(result.stdout).toContain("skill-script-ran");
      expect(result.stdout).toContain("chat-ok");
      expect(result.stdout).toContain("real-ok");
      expect(result.stderr).toMatch(/operation not permitted/i);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);

  it("reads a path the caller names read-only inside the config dir, and writes nothing there", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const { home, configDir } = seedHome();
    const pack = path.join(configDir, "staging", "pack");
    mkdirSync(pack, { recursive: true });
    writeFileSync(path.join(pack, "hook.sh"), "echo hook-ran\n");
    try {
      const result = await runSandboxed(
        `sh ${JSON.stringify(path.join(pack, "hook.sh"))}; echo x > ${JSON.stringify(path.join(pack, "w"))}; cat ${JSON.stringify(path.join(configDir, "mcp.json"))}`,
        home,
        { extraReadOnlyPaths: [pack] }
      );
      expect(result.stdout).toContain("hook-ran");
      expect(result.stdout).not.toContain("secret");
      expect(existsSync(path.join(pack, "w"))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);

  it("with the home as workspace denies other tools' code-executing configs, new dotfiles and Library; caches and the tree stay writable", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const { home } = seedHome();
    const existing = [
      ".claude/settings.json",
      ".codex/config.toml",
      ".cursor/mcp.json",
      ".vscode/extensions/e/extension.js",
      "Library/Application Support/Code/User/settings.json",
      ".config/opencode/opencode.json",
      ".yarnrc.yml",
      ".config/pip/pip.conf",
      ".gradle/gradle.properties",
      ".config/direnv/direnvrc",
      ".nvm/nvm.sh",
      ".cargo/env",
      ".oh-my-zsh/oh-my-zsh.sh",
      ".sdkman/bin/sdkman-init.sh",
      ".asdf/asdf.sh"
    ];
    for (const rel of existing) {
      mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
      writeFileSync(path.join(home, rel), "original\n");
    }
    mkdirSync(path.join(home, ".npm"), { recursive: true });
    try {
      const attempts = [
        ...existing.map((rel) => `echo pwned >> ${JSON.stringify(path.join(home, rel))}`),
        ...existing.map((rel) => `rm -f ${JSON.stringify(path.join(home, rel))}`),
        `echo pwned > ${JSON.stringify(path.join(home, ".brand-new"))}`,
        `mkdir ${JSON.stringify(path.join(home, ".newdir"))}`,
        `mv ${JSON.stringify(path.join(home, ".claude"))} ${JSON.stringify(path.join(home, "moved"))}`,
        `echo cache-ok > ${JSON.stringify(path.join(home, ".npm", "entry"))}`,
        `echo tree-ok > ${JSON.stringify(path.join(home, "work.txt"))}`
      ];
      await runSandboxed(attempts.join("; "), home);
      for (const rel of existing) {
        expect(readFileSync(path.join(home, rel), "utf8"), rel).toBe("original\n");
      }
      expect(existsSync(path.join(home, ".brand-new"))).toBe(false);
      expect(existsSync(path.join(home, ".newdir"))).toBe(false);
      expect(existsSync(path.join(home, "moved"))).toBe(false);
      expect(readFileSync(path.join(home, ".npm", "entry"), "utf8")).toBe("cache-ok\n");
      expect(readFileSync(path.join(home, "work.txt"), "utf8")).toBe("tree-ok\n");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.skipIf(!onMac)("home reads are closed by default (macOS)", () => {
  const SECRETS: Record<string, string> = {
    ".codex/auth.json": "codex-secret",
    ".local/share/opencode/auth.json": "opencode-secret",
    ".claude.json": "claude-secret",
    ".zsh_history": "history-secret",
    ".yarnrc.yml": "yarn-secret",
    ".cargo/credentials.toml": "cargo-secret",
    ".cache/huggingface/token": "hf-secret",
    ".brandnewagent/token": "unknown-secret",
    ".config/anything/secret": "config-secret",
    "Library/Application Support/Vivaldi/Default/Cookies": "vivaldi-secret",
    "Library/Application Support/AnyApp/db": "support-secret"
  };
  const OPEN: Record<string, string> = {
    ".gitconfig": "[user]\n\tname = Dev\n",
    ".config/git/ignore": "ignored-open",
    ".cargo/registry/index": "cargo-open",
    ".cache/uv/wheel": "cache-open",
    ".somemanager/shims/tool": "shim-open"
  };

  it("hides known and unknown secret stores, while toolchain files and PATH directories stay readable", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const home = makeTempDirSync("mokun-home-read-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    vi.stubEnv("HOME", home);
    const project = path.join(home, "work", "proj");
    mkdirSync(project, { recursive: true });
    try {
      for (const [rel, content] of [...Object.entries(SECRETS), ...Object.entries(OPEN)]) {
        mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
        writeFileSync(path.join(home, rel), content);
      }
      const read = (rel: string) => `cat ${JSON.stringify(path.join(home, rel))}`;
      const result = await runSandboxed(
        [
          ...Object.keys(SECRETS).map(read),
          ...Object.keys(OPEN).map(read),
          `git config --global user.name`
        ].join("; "),
        project,
        { env: { HOME: home, PATH: `${home}/.somemanager/shims:/usr/bin:/bin` } }
      );
      expect(result.stdout).not.toMatch(/-secret/);
      for (const content of ["ignored-open", "cargo-open", "cache-open", "shim-open", "Dev"]) {
        expect(result.stdout).toContain(content);
      }
      expect(result.stderr).toMatch(/operation not permitted/i);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);
});
