import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDir } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "../tools/definitions/handlers/builtin-tool-executor.js";
import { canonicalizeSandboxPath, sandboxSocketDirFor } from "./cache-paths.js";
import { grantableReadRoots } from "./home-read-confinement.js";
import { buildBwrapArgv } from "./linux-bwrap.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import { setShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";

// The HOME of these tests lies in the temp area, which a command may write;
// without it, writes there are judged as writes to a real home.
vi.mock("./sandbox-temp-paths.js", async (load) => ({
  ...(await load<typeof import("./sandbox-temp-paths.js")>()),
  resolveSandboxTempPaths: () => []
}));

const socketDirs = new Set<string>();
afterAll(() => {
  for (const dir of socketDirs) rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function write(file: string, content: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

function fakeHome(): string {
  const home = canonicalizeSandboxPath(makeTempDirSync("mokun-skill-home-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  vi.stubEnv("HOME", home);
  return home;
}

describe("which folders the shell may be opened to read", () => {
  it("refuses a root that really is the home, a whole hidden folder or a secret store", () => {
    const home = fakeHome();
    const skill = path.join(home, ".agents", "skills", "demo");
    write(path.join(skill, "SKILL.md"), "x");
    write(path.join(home, ".codex", "auth.json"), "x");
    mkdirSync(path.join(home, ".claude", "skills"), { recursive: true });
    mkdirSync(path.join(home, ".ssh", "inner"), { recursive: true });
    const link = (name: string, to: string) => {
      const at = path.join(home, ".claude", "skills", name);
      symlinkSync(to, at);
      return at;
    };
    const roots = [
      skill,
      link("linked", skill),
      link("home", home),
      link("tool", path.join(home, ".codex")),
      link("keys", path.join(home, ".ssh", "inner"))
    ];
    expect(grantableReadRoots(roots, home)).toEqual(roots.slice(0, 2));
  });

  it("is read-only in the profile and in the bwrap argv, with secret denials after it", () => {
    const home = fakeHome();
    const root = path.join(home, ".claude", "plugins", "cache", "market", "demo", "1.0");
    write(path.join(root, "SKILL.md"), "x");
    write(path.join(home, ".ssh", "id_ed25519"), "x");
    const input = {
      workspaceRoot: makeTempDirSync("mokun-skill-ws-"),
      fullNetwork: false,
      extraReadOnlyPaths: [root]
    };
    const profile = buildSeatbeltProfile(input);
    const allow = profile.indexOf(`(allow file-read-data (subpath "${root}"))`);
    expect(allow).toBeGreaterThan(0);
    expect(profile).not.toContain(`(allow file-write* (subpath "${root}"))`);
    expect(profile.lastIndexOf(path.join(home, ".ssh"))).toBeGreaterThan(allow);

    const bwrap = write(path.join(makeTempDirSync("mokun-skill-bwrap-"), "bwrap"), "#!/bin/sh\n");
    vi.stubEnv("MOKUN_BWRAP_PATH", bwrap);
    const { argv } = buildBwrapArgv(input, ["/bin/sh"]);
    expect(argv.join(" ")).not.toContain(`--bind ${root} ${root}`);
    // Every mask laid over a folder above the root is followed by the root bound back.
    const binds = argv.flatMap((arg, i) =>
      arg === "--ro-bind" && argv[i + 1] === root ? [i] : []
    );
    const masks = argv.flatMap((arg, i) =>
      arg === "--tmpfs" && root.startsWith(`${argv[i + 1]}/`) ? [i] : []
    );
    for (const mask of masks) expect(Math.max(...binds)).toBeGreaterThan(mask);
    expect(binds.length).toBeGreaterThan(0);
  });
});

describe.skipIf(process.platform !== "darwin")("a chat's skill folders in the shell", () => {
  it("are read and run through shell_exec, and nothing else opens", async () => {
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
    const home = fakeHome();
    const skills = path.join(home, ".claude", "skills");
    const root = path.join(skills, "demo");
    write(path.join(root, "scripts", "run.sh"), "echo skill-script-ran\n");
    write(path.join(root, ".env"), "TOKEN=env-secret\n");
    write(path.join(skills, "other", "notes.md"), "sibling-secret\n");
    write(path.join(home, ".ssh", "id_ed25519"), "key-secret\n");
    write(path.join(home, ".codex", "auth.json"), "agent-secret\n");
    symlinkSync(path.join(home, ".ssh", "id_ed25519"), path.join(root, "key-link"));
    symlinkSync(path.join(home, ".codex"), path.join(root, "agent-link"));
    const shared = path.join(home, ".agents", "skills", "shared");
    write(path.join(shared, "go.sh"), "echo linked-skill-ran\n");
    symlinkSync(shared, path.join(skills, "shared"));
    const own = path.join(
      getGlobalConfigDir({ platform: process.platform, homeDir: home }),
      "skills",
      "own"
    );
    write(path.join(own, "run.sh"), "echo own-skill-ran\n");
    const project = makeTempDirSync("mokun-skill-project-");
    socketDirs.add(sandboxSocketDirFor(project));
    const q = (file: string) => JSON.stringify(file);

    const run = (command: string, roots: string[]) =>
      executeBuiltinTool(
        {
          workspaceRoot: project,
          getReadableSkillPaths: () => roots.map((sourceDir) => ({ id: "demo", sourceDir }))
        } as unknown as BuiltinToolExecutorDeps,
        {
          id: "call",
          type: "function",
          function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
        }
      );

    const output = await run(
      [
        `sh ${q(path.join(root, "scripts", "run.sh"))}`,
        `sh ${q(path.join(skills, "shared", "go.sh"))}`,
        `sh ${q(path.join(own, "run.sh"))}`,
        `cat ${q(path.join(root, ".env"))}`,
        `cat ${q(path.join(skills, "other", "notes.md"))}`,
        `cat ${q(path.join(root, "key-link"))}`,
        `cat ${q(path.join(root, "agent-link", "auth.json"))}`,
        `echo x > ${q(path.join(root, "written"))} || echo write-refused`,
        "true"
      ].join("; "),
      [root, path.join(skills, "shared")]
    );
    for (const line of ["skill-script-ran", "linked-skill-ran", "own-skill-ran", "write-refused"]) {
      expect(output).toContain(line);
    }
    expect(output).not.toContain("-secret");
    expect(existsSync(path.join(root, "written"))).toBe(false);

    const without = await run(`sh ${q(path.join(root, "scripts", "run.sh"))}; true`, []);
    expect(without).not.toContain("skill-script-ran");
  }, 60_000);
});
