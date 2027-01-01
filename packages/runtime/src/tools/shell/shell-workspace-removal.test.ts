import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { workspaceEntryRemovals } from "./shell-workspace-removal.js";

const ROOT = "/work/project";
const SCRATCH = ".mokun/tmp/s1";
const proven = (command: string, cwd?: string) => [
  ...workspaceEntryRemovals(command, ROOT, { cwd, scratchFolder: SCRATCH })
];

afterEach(() => vi.unstubAllEnvs());

describe("workspaceEntryRemovals", () => {
  it("proves an rm whose operands are literal entries below the root", () => {
    expect(proven("rm -rf dist")).toEqual(["rm -rf dist"]);
    expect(proven("rm -rf dist node_modules .next")).toEqual(["rm -rf dist node_modules .next"]);
    expect(proven("rm -f ./package-lock.json 2>/dev/null")).toEqual([
      "rm -f ./package-lock.json 2>/dev/null"
    ]);
    expect(proven("/bin/rm -r -- -odd-name")).toEqual(["/bin/rm -r -- -odd-name"]);
    expect(proven("rm -rf /work/project/app/dist")).toEqual(["rm -rf /work/project/app/dist"]);
    expect(proven("ls -la; rm -rf out && npm run build | tail -3")).toEqual(["rm -rf out"]);
  });

  it("proves nothing for the root, what holds it, or what lies apart", () => {
    for (const command of [
      "rm -rf .",
      "rm -rf ./",
      "rm -rf /work/project",
      "rm -rf /work",
      "rm -rf /",
      "rm -rf ..",
      "rm -rf ../sibling",
      "rm -rf /tmp/elsewhere",
      "rm -rf ~/project",
      "rm -rf app/../..",
      "rm -rf"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("proves nothing for a word the shell rewrites before rm sees it", () => {
    for (const command of [
      "rm -rf *",
      "rm -rf dist/*",
      'rm -rf "$OUT"',
      "rm -rf dist $EXTRA",
      "rm -$FLAGS dist",
      "rm -rf {dist,build}",
      "rm -rf =ls",
      "$RM -rf dist"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("reads on past a folder the line makes", () => {
    expect(proven("mkdir -p .tmp/run && rm -f .tmp/run/test.log; npm test")).toEqual([
      "rm -f .tmp/run/test.log"
    ]);
    expect(proven("mkdir -p a && cd a && rm -rf b")).toEqual(["rm -rf b"]);
    expect(proven("mkdir -p a && rm -rf a/../../sibling")).toEqual([]);
    expect(proven("mkdir -p a && ln -s .. a/up && rm -rf a/up/project")).toEqual([]);
    expect(proven("PATH=. mkdir a && rm -rf a/b")).toEqual([]);
  });

  it("proves a path into the scratch folder behind a build step", () => {
    expect(proven("bin/seed a.db; rm -f .mokun/tmp/s1/fresh.db; bin/seed b.db")).toEqual([
      "rm -f .mokun/tmp/s1/fresh.db"
    ]);
    expect(proven("bin/seed >seed.log 2>&1; rc=$?; set +e; rm -rf .mokun/tmp/s1/run")).toEqual([
      "rm -rf .mokun/tmp/s1/run"
    ]);
    for (const command of [
      "bin/seed a.db; rm -f data/fresh.db",
      "bin/seed a.db; rm -rf .mokun/tmp",
      "bin/seed a.db; rm -rf .mokun/tmp/s2/run",
      "bin/seed a.db; rm -rf .mokun/tmp/../../data/x",
      "ln -s ../../data .mokun/tmp/s1; rm -rf .mokun/tmp/s1/x"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("reads up to the last removal that would ask", () => {
    expect(
      proven(
        't=.mokun/tmp/s1/repo; rm -rf "$t"; mkdir -p "$t"; cat > "$t/a.sql" <<\'X\'\nSELECT 1;\nX\nrm "$t/a.sql"'
      )
    ).toEqual(['rm -rf "$t"']);
  });

  it("proves a dropped table only in a database of the scratch folder", () => {
    const drop = 'sqlite3 .mokun/tmp/s1/try.db "DROP TABLE plums"';
    expect(proven(`cp data/plums.db .mokun/tmp/s1/try.db && ${drop}`)).toEqual([drop]);
    for (const command of [
      'sqlite3 data/plums.db "DROP TABLE plums"',
      'sqlite3 plums.db "DROP TABLE plums"',
      'sqlite3 .mokun/tmp/s2/try.db "DROP TABLE plums"',
      'sqlite3 "$DB" "DROP TABLE plums"',
      'sqlite3 .mokun/tmp/s1/../../../data/plums.db "DROP TABLE plums"',
      "sqlite3 .mokun/tmp/s1/try.db \"ATTACH 'data/plums.db' AS d; DROP TABLE d.plums\"",
      'sqlite3 .mokun/tmp/s1/try.db ".open data/plums.db" "DROP TABLE plums"',
      'sqlite3 -cmd ".open data/plums.db" .mokun/tmp/s1/try.db "DROP TABLE plums"',
      'psql .mokun/tmp/s1/try.db -c "DROP TABLE plums"',
      'ln -s ../../../data/plums.db .mokun/tmp/s1/try.db; sqlite3 .mokun/tmp/s1/try.db "DROP TABLE plums"'
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("leaves the first directory behind only with a cd that runs, into a folder that is there", () => {
    const root = makeTempDirSync("removal-cd-");
    mkdirSync(path.join(root, ".mokun/tmp/s1"), { recursive: true });
    const drop = 'sqlite3 try.db "DROP TABLE plums"';
    const read = (command: string) => [
      ...workspaceEntryRemovals(command, root, { scratchFolder: SCRATCH })
    ];
    expect(read(`set -e\ncd .mokun/tmp/s1\n../../../bin/seed try.db >out 2>err\n${drop}`)).toEqual([
      drop
    ]);
    expect(read(`cd .mokun/tmp/s2; ${drop}`)).toEqual([]);
    expect(read(`bin/check && cd .mokun/tmp/s1; ${drop}`)).toEqual([]);
    expect(read(`rm -rf .mokun/tmp/s1; cd .mokun/tmp/s1; ${drop}`)).toEqual([
      "rm -rf .mokun/tmp/s1"
    ]);
  });

  it("never covers a repository's own folder", () => {
    for (const command of ["rm -rf .git", "rm -rf app/.git/refs", "rm -rf .GIT"]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("follows literal cd and holds the operand to every directory the line could be in", () => {
    expect(proven("cd app && rm -rf dist")).toEqual(["rm -rf dist"]);
    expect(proven("cd /work/project/app && rm -rf dist")).toEqual(["rm -rf dist"]);
    expect(proven("cd app; cd lib; rm -rf ./out")).toEqual(["rm -rf ./out"]);
    // The cd may not have run: `../dist` from the root lies outside.
    expect(proven("cd app && rm -rf ../dist")).toEqual([]);
    expect(proven("cd .. && rm -rf project")).toEqual([]);
    expect(proven("cd /work && rm -rf project")).toEqual([]);
    // From the root and from /work alike this names an entry below the root.
    expect(proven("cd /work && rm -rf project/dist")).toEqual(["rm -rf project/dist"]);
    expect(proven("cd / && rm -rf work/project")).toEqual([]);
  });

  it("starts in the directory the call names", () => {
    expect(proven("rm -rf ../dist", "app")).toEqual(["rm -rf ../dist"]);
    expect(proven("rm -rf ../..", "app")).toEqual([]);
    expect(proven("rm -rf dist", "/somewhere/else")).toEqual([]);
  });

  it("ends the proof where the directory is no longer told by the text", () => {
    for (const command of [
      "cd - && rm -rf dist",
      "cd ~ && rm -rf dist",
      "cd && rm -rf dist",
      'cd "$HOME" && rm -rf dist',
      "pushd /work && rm -rf project/dist",
      "eval 'cd ..'; rm -rf dist",
      "source ./env.sh; rm -rf dist",
      ". ./env.sh; rm -rf dist",
      "setopt autocd; rm -rf dist",
      "CDPATH=/work cd project; rm -rf dist",
      "export CDPATH=/; cd work; rm -rf project",
      "PATH=tools; rm -rf dist",
      "$step && rm -rf dist"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("proves nothing while a cd search path is set for the shell", () => {
    vi.stubEnv("CDPATH", "/work");
    expect(proven("cd app && rm -rf dist")).toEqual([]);
  });

  it("proves nothing on a line that runs commands the parser did not list", () => {
    for (const command of [
      "(cd .. && rm -rf project)",
      "rm -rf dist; sh -c 'cd .. && rm -rf dist'",
      "echo $(rm -rf dist)",
      "for d in a b; do rm -rf dist; done",
      "if true; then rm -rf dist; fi",
      "{ rm -rf dist; }",
      "rm -rf dist <<EOF\nx\nEOF",
      "rm -rf 'dist"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("proves nothing after a command that could make a path name something else", () => {
    for (const command of [
      "ln -s .. up && cd up && rm -rf project",
      "ln -s .. up && rm -rf up/project",
      "mv .git keep && rm -rf keep",
      "npm run clean; rm -rf app/dist",
      "make clean; cd build && rm -rf old",
      "make; /usr/bin/env mv .git keep; rm -rf keep",
      "make; python3 pack.py .git keep; rm -rf keep",
      "make clean; rm -rf ..",
      "make clean; rm -rf .git",
      "PATH=.:$PATH make; rm -rf dist",
      "ls > listing.txt; rm -rf app/dist"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
    // What runs after the rm cannot change what it deleted.
    expect(proven("rm -rf dist && ln -s .. up")).toEqual(["rm -rf dist"]);
  });

  it("proves a plain name in the directory behind a build step", () => {
    expect(proven("make clean 2>/dev/null; rm -f tool test_tool; make test")).toEqual([
      "rm -f tool test_tool"
    ]);
    expect(proven("cd app && npm run clean; rm -rf ./dist/")).toEqual(["rm -rf ./dist/"]);
  });

  it("proves nothing while a command of the line runs in the background", () => {
    expect(proven("rm -rf up/project & ln -s .. up")).toEqual([]);
    expect(proven("npm run dev & rm -rf dist")).toEqual([]);
  });

  it("proves nothing for a word zsh may read as a pattern", () => {
    for (const command of ["rm -rf ^keep", "rm -rf build#", "rm -rf notes~", "rm -rf a~b"]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("lists a spelling only when every rm spelled that way is proven", () => {
    expect(proven("rm -rf dist; cd ..; rm -rf dist")).toEqual([]);
    expect(proven("rm -rf dist && cd app && rm -rf out")).toEqual(["rm -rf dist", "rm -rf out"]);
  });

  it("lists only the rm itself on a line that also feeds one through xargs", () => {
    expect(proven("rm -rf dist; echo ../.. | xargs rm -rf dist")).toEqual(["rm -rf dist"]);
  });

  it("proves nothing behind an assignment in front of rm or cd", () => {
    for (const command of [
      "PATH=tools rm -rf dist",
      "HOME=/work cd project && rm -rf dist",
      "LC_ALL=C rm -rf dist"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("leaves wrapped and foreign removals to the classifier", () => {
    for (const command of [
      "sudo rm -rf dist",
      "env rm -rf dist",
      "command rm -rf dist",
      "git rm -rf dist",
      "docker rm -f web",
      "find dist -delete",
      "rm -rf dist > report.txt"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });
});

describe("workspaceEntryRemovals on disk", () => {
  it("does not cover a folder that is a repository or a link out of the workspace", () => {
    const outer = makeTempDirSync("mokun-removal-");
    const root = path.join(outer, "project");
    mkdirSync(path.join(root, "vendor", "lib", ".git"), { recursive: true });
    mkdirSync(path.join(root, "build"), { recursive: true });
    writeFileSync(path.join(root, "build", "a.txt"), "a");
    symlinkSync(outer, path.join(root, "up"));
    symlinkSync(path.join(root, "build"), path.join(root, "latest"));
    const held = (command: string) => [...workspaceEntryRemovals(command, root)];

    expect(held("rm -rf build")).toEqual(["rm -rf build"]);
    expect(held("rm -rf latest")).toEqual(["rm -rf latest"]);
    expect(held("rm -rf vendor/lib")).toEqual([]);
    expect(held("rm -rf up")).toEqual([]);
    // Through the link and back down: still an entry below the root.
    expect(held("rm -rf up/project/build")).toEqual(["rm -rf up/project/build"]);
    expect(held("rm -rf up/project")).toEqual([]);
    expect(held("cd up && rm -rf project")).toEqual([]);
  });

  it("follows a link before a later `..`, as the kernel does", () => {
    const outer = makeTempDirSync("mokun-removal-");
    const root = path.join(outer, "project");
    mkdirSync(path.join(root, "sub"), { recursive: true });
    mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
    mkdirSync(path.join(outer, "other"));
    symlinkSync(path.join(outer, "other"), path.join(root, "link"));
    symlinkSync(path.join(root, ".git", "hooks"), path.join(root, "sub", "hooks"));
    symlinkSync(path.join(root, "sub"), path.join(root, "inner"));
    const held = (command: string) => [...workspaceEntryRemovals(command, root)];

    // `link/..` is the folder that holds the link's target, not the workspace.
    expect(held("rm -rf link/../dist")).toEqual([]);
    expect(held("cd link/.. && rm -rf project")).toEqual([]);
    expect(held("rm -rf sub/hooks/../refs")).toEqual([]);
    expect(held("rm -rf inner/../dist")).toEqual(["rm -rf inner/../dist"]);
    expect(held("rm -rf sub/../dist")).toEqual(["rm -rf sub/../dist"]);
  });

  it("reads the root through its own symlink", () => {
    const outer = makeTempDirSync("mokun-removal-");
    mkdirSync(path.join(outer, "real", "dist"), { recursive: true });
    symlinkSync(path.join(outer, "real"), path.join(outer, "alias"));
    const viaAlias = path.join(outer, "alias");
    expect([...workspaceEntryRemovals("rm -rf dist", viaAlias)]).toEqual(["rm -rf dist"]);
    expect([...workspaceEntryRemovals(`rm -rf ${viaAlias}/dist`, viaAlias)]).toEqual([
      `rm -rf ${viaAlias}/dist`
    ]);
    expect([...workspaceEntryRemovals(`rm -rf ${viaAlias}`, viaAlias)]).toEqual([]);
  });
});
