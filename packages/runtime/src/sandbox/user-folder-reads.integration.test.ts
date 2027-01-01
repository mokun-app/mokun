import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sandboxEscalateHint } from "./escalate-guidance.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { buildBwrapArgv } from "./linux-bwrap.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import type { ShellSandboxProfileInput } from "./types.js";
import { unreadableUserPath, userFolderReadRules } from "./user-folder-reads.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function write(file: string, content = "x"): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

function home() {
  const root = canonicalizeSandboxPath(makeTempDirSync("user-folders-home-"));
  vi.spyOn(os, "homedir").mockReturnValue(root);
  vi.stubEnv("HOME", root);
  const project = path.join(root, "code", "mono", "packages", "app");
  write(path.join(project, "readme.md"), "project");
  mkdirSync(path.join(root, "code", "mono", ".git"));
  write(path.join(root, "code", "mono", "package.json"), "{}");
  write(path.join(root, "code", "other", "main.c"), "other");
  write(path.join(root, "Documents", "letter.txt"), "letter");
  write(path.join(root, "sdk", "bin", "tool"), "tool");
  mkdirSync(path.join(root, "sdk", "lib"));
  const input = (more: Partial<ShellSandboxProfileInput> = {}): ShellSandboxProfileInput => ({
    workspaceRoot: project,
    fullNetwork: false,
    pathEnv: `${root}/sdk/bin:/usr/bin:/bin`,
    ...more
  });
  return { root, project, input };
}

describe("userFolderReadRules", () => {
  it.each(["darwin", "linux"] as const)("closes the user's folders on %s", (platform) => {
    const { root, input } = home();
    const { closed, open } = userFolderReadRules(input(), { platform });
    expect(closed).toEqual(
      expect.arrayContaining([path.join(root, "code"), path.join(root, "Documents")])
    );
    expect(open).toContain(path.join(root, "code", "mono"));
    // An installation on PATH is a toolchain, not a document folder.
    expect(closed).not.toContain(path.join(root, "sdk"));
    expect(closed.some((dir) => path.basename(dir).startsWith("."))).toBe(false);
  });

  it("closes nothing around a project that is the home folder", () => {
    const { root, input } = home();
    const rules = userFolderReadRules(input({ workspaceRoot: root }), { platform: "darwin" });
    expect(rules.closed).not.toContain(path.join(root, "Documents"));
  });

  it("follows a home entry to the disk it links to, but closes no system folder", () => {
    const { root, input } = home();
    const disk = canonicalizeSandboxPath(makeTempDirSync("user-folders-disk-"));
    symlinkSync(disk, path.join(root, "Archive"));
    symlinkSync("/usr/share", path.join(root, "share"));
    // The temp area is open to every run; only the system link matters here.
    const { closed } = userFolderReadRules(input(), { platform: "linux" });
    expect(closed).not.toContain("/usr/share");
  });
});

describe.skipIf(process.platform !== "darwin" || !existsSync("/usr/bin/sandbox-exec"))(
  "the user's folders under the real sandbox",
  () => {
    const cat = (input: ShellSandboxProfileInput, target: string) =>
      spawnSync("/usr/bin/sandbox-exec", ["-p", buildSeatbeltProfile(input), "/bin/cat", target], {
        encoding: "utf8"
      });

    it("keeps them closed, the repository around the project open, and opens what the user allowed", () => {
      const { root, project, input } = home();
      const letter = path.join(root, "Documents", "letter.txt");
      expect(cat(input(), path.join(project, "readme.md")).stdout).toBe("project");
      expect(cat(input(), path.join(root, "code", "mono", "package.json")).stdout).toBe("{}");
      expect(cat(input(), path.join(root, "code", "other", "main.c")).status).not.toBe(0);
      const denied = cat(input(), letter);
      expect(denied.stdout).toBe("");
      expect(unreadableUserPath(denied.stderr, project, userFolderReadRules(input()))).toBe(letter);
      expect(cat(input({ openedReads: [letter] }), letter).stdout).toBe("letter");
      expect(cat(input({ openedReads: [path.join(root, "Documents")] }), letter).stdout).toBe(
        "letter"
      );
    });

    it("lists the folders above the project, which script runners climb, and opens nothing in them", () => {
      const { root, project, input } = home();
      const list = (target: string) =>
        spawnSync(
          "/usr/bin/sandbox-exec",
          ["-p", buildSeatbeltProfile(input()), "/bin/ls", target],
          {
            cwd: project,
            encoding: "utf8"
          }
        );
      expect(list(path.join(root, "code")).stdout).toBe("mono\nother\n");
      expect(list(path.join(root, "code", "other")).status).not.toBe(0);
      const workspaceFile = write(path.join(root, "code", "go.work"), "go 1.21");
      const note = write(path.join(root, "code", "note.txt"), "private");
      const token = write(path.join(root, "code", ".npmrc"), "//registry/:_authToken=x");
      expect(cat(input(), workspaceFile).stdout).toBe("go 1.21");
      expect(cat(input(), note).status).not.toBe(0);
      expect(cat(input(), token).status).not.toBe(0);
      expect(list(path.join(root, "Documents")).status).not.toBe(0);
    });

    it("keeps a credential file closed inside a folder the user opened", () => {
      const { root, input } = home();
      const env = write(path.join(root, "code", "other", ".env"), "TOKEN=x");
      const opened = input({ openedReads: [path.join(root, "code", "other")] });
      expect(cat(opened, path.join(root, "code", "other", "main.c")).stdout).toBe("other");
      expect(cat(opened, env).status).not.toBe(0);
    });
  }
);

describe("the bubblewrap mounts", () => {
  it("empties a closed folder, binds the opened roots back and seals it", () => {
    const { root, input } = home();
    const bwrap = write(path.join(makeTempDirSync("user-folders-bwrap-"), "bwrap"));
    vi.stubEnv("MOKUN_BWRAP_PATH", bwrap);
    const original = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const { argv } = buildBwrapArgv(input(), ["/bin/sh"]);
      const code = path.join(root, "code");
      const at = (...words: string[]) =>
        argv.findIndex((_, i) => words.every((word, n) => argv[i + n] === word));
      const mono = path.join(code, "mono");
      expect(at("--tmpfs", code)).toBeGreaterThan(0);
      expect(at("--ro-bind", mono, mono)).toBeGreaterThan(at("--tmpfs", code));
      expect(at("--remount-ro", code)).toBeGreaterThan(at("--ro-bind", mono, mono));
      expect(at("--bind", input().workspaceRoot)).toBeGreaterThan(at("--remount-ro", code));
    } finally {
      Object.defineProperty(process, "platform", original);
    }
  });
});

describe("the note for a closed folder", () => {
  it("names the path and how to ask for it, on macOS and on Linux", () => {
    const { root, project, input } = home();
    const letter = path.join(root, "Documents", "letter.txt");
    const rules = userFolderReadRules(input(), { platform: "linux" });
    expect(unreadableUserPath(`cat: ${letter}: No such file or directory`, project, rules)).toBe(
      letter
    );
    expect(
      unreadableUserPath("cat: ../../../other/main.c: No such file or directory", project, rules)
    ).toBe(path.join(root, "code", "other", "main.c"));
    expect(unreadableUserPath("cat: gone.txt: No such file or directory", project, rules)).toBe(
      undefined
    );
    const hint = sandboxEscalateHint("sandbox-exec", { unreadablePath: letter });
    expect(hint).toContain(letter);
    expect(hint).not.toContain("Retry with escalate=true");
  });
});
