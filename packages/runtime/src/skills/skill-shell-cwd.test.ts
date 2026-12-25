import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  describeShellPathChanges,
  rewriteShellSkillOutputPaths,
  wrapShellCommandForActiveSkills
} from "./skill-shell-cwd.js";
import { getHomeDir, getSkillStateDir } from "../utils/skill-paths.js";

const stateDir = getSkillStateDir("deck");

/** What the shell runs (exports, then the command); the existence check runs against the real disk. */
function executed(wrap: ReturnType<typeof wrapShellCommandForActiveSkills>): string {
  return wrap.envPrefix ? `${wrap.envPrefix}; ${wrap.command}` : wrap.command;
}

function wrapCmd(...args: Parameters<typeof wrapShellCommandForActiveSkills>): string {
  return executed(wrapShellCommandForActiveSkills(...args));
}

describe("wrapShellCommandForActiveSkills", () => {
  it("exports the sole skill root and never changes directory", () => {
    const wrapped = wrapCmd(
      "python3 scripts/build.py",
      [{ id: "deck", sourceDir: "/home/user/.config/mokun/skills/deck" }],
      "/chat/ws"
    );
    expect(wrapped).toBe(
      "export MOKUN_WORKSPACE_ROOT='/chat/ws'; export CLAUDE_PROJECT_DIR='/chat/ws'; export MOKUN_SKILL_OUTPUT='/chat/ws/skill_output'; " +
        "export MOKUN_SKILL_ROOT='/home/user/.config/mokun/skills/deck'; " +
        "export CLAUDE_SKILL_DIR='/home/user/.config/mokun/skills/deck'; " +
        "export CLAUDE_PLUGIN_ROOT='/home/user/.config/mokun/skills/deck'; " +
        `export MOKUN_SKILL_STATE='${stateDir}'; export CLAUDE_PLUGIN_DATA='${stateDir}'; ` +
        `mkdir -p '${stateDir}'; python3 scripts/build.py`
    );
  });

  it("keeps the env exports out of the model-visible command", () => {
    const skill = [{ id: "deck", sourceDir: "/home/user/.config/mokun/skills/deck" }];
    const wrap = wrapShellCommandForActiveSkills(
      "python3 -m http.server 5173 --bind 127.0.0.1",
      skill,
      "/chat/ws"
    );
    expect(wrap.command).toBe("python3 -m http.server 5173 --bind 127.0.0.1");
    expect(wrap.envPrefix).toContain("export MOKUN_SKILL_ROOT=");
    const plain = wrapShellCommandForActiveSkills("ls", [], "/chat/ws");
    expect(plain).toEqual({ command: "ls", changes: { userContentPaths: [] } });
  });

  it("exports the package root under the Claude-ecosystem name", () => {
    // Claude-authored skills locate their own bundled files via
    // ${CLAUDE_PLUGIN_ROOT}/scripts/… — unset, that expands to a bare path.
    const wrapped = wrapCmd(
      'python3 "${CLAUDE_PLUGIN_ROOT}/scripts/run.py"',
      [{ id: "l30", sourceDir: "/skills/l30" }],
      "/chat/ws"
    );
    expect(wrapped).toContain("export CLAUDE_PLUGIN_ROOT='/skills/l30'");
    expect(wrapped).toContain("export CLAUDE_SKILL_DIR='/skills/l30'");
    expect(wrapped).toContain("export MOKUN_SKILL_ROOT='/skills/l30'");
  });

  it("exports the plugin install root, not the skill dir, for plugin skills", () => {
    const wrapped = wrapCmd(
      'bash "${CLAUDE_PLUGIN_ROOT}/scripts/setup.sh"',
      [{ id: "tools:lint", sourceDir: "/p/tools/1.0/skills/lint", pluginRoot: "/p/tools/1.0" }],
      "/chat/ws"
    );
    expect(wrapped).toContain("export CLAUDE_PLUGIN_ROOT='/p/tools/1.0'");
    expect(wrapped).toContain("export CLAUDE_SKILL_DIR='/p/tools/1.0/skills/lint'");
    expect(wrapped).toContain(`export CLAUDE_PLUGIN_DATA='${getSkillStateDir("tools:lint")}'`);
  });

  it("leaves a command already addressing the plugin root untouched", () => {
    const wrapped = wrapCmd(
      "bash /p/tools/1.0/scripts/setup.sh",
      [{ id: "tools:lint", sourceDir: "/p/tools/1.0/skills/lint", pluginRoot: "/p/tools/1.0" }],
      "/chat/ws"
    );
    expect(wrapped).toContain("; bash /p/tools/1.0/scripts/setup.sh");
    expect(wrapped).not.toContain("cd '/p/tools/1.0/skills/lint'");
  });

  it("does not guess a package root when several skills are active", () => {
    const wrapped = wrapCmd(
      "python3 scripts/build.py",
      [
        { id: "a", sourceDir: "/a" },
        { id: "b", sourceDir: "/b" }
      ],
      "/chat/ws"
    );
    expect(wrapped).not.toContain("CLAUDE_PLUGIN_ROOT");
    expect(wrapped).not.toContain("MOKUN_SKILL_ROOT");
  });

  it("leaves commands unchanged when multiple skills are active", () => {
    const command = "python3 scripts/build.py";
    expect(
      wrapCmd(command, [
        { id: "a", sourceDir: "/a" },
        { id: "b", sourceDir: "/b" }
      ])
    ).toBe(command);
  });

  it("exports scoped MOKUN_SKILL_OUTPUT in chat mode", () => {
    const wrapped = wrapCmd(
      "python3 scripts/build.py",
      [{ id: "deck", sourceDir: "/home/user/.config/mokun/skills/deck" }],
      "/chat/ws",
      { sessionId: "sess-1" }
    );
    expect(wrapped).toContain("MOKUN_SKILL_OUTPUT='/chat/ws/skill_output'");
  });

  it("rewrites skill_output paths to $MOKUN_SKILL_OUTPUT in scoped chat mode", () => {
    const wrapped = wrapCmd(
      "cp skill_output/tmp/starter-deck.html skill_output/_src_deck.html",
      [{ id: "deck", sourceDir: "/home/user/.config/mokun/skills/deck" }],
      "/chat/ws",
      { sessionId: "sess-1" }
    );
    expect(wrapped).toContain(
      'cp "$MOKUN_SKILL_OUTPUT"/tmp/starter-deck.html "$MOKUN_SKILL_OUTPUT"/_src_deck.html'
    );
  });

  it("does not double absolute skill_output paths (session path-mangle bug)", () => {
    const abs =
      "/Users/dev/Library/Application Support/mokun/Chat Workspace/chats/sess-1/skill_output/claude-credits.html";
    const wrapped = wrapCmd(
      `cd /skills/deck && python3 scripts/qa_render.py "${abs}" contact`,
      [{ id: "deck", sourceDir: "/skills/deck" }],
      "/Users/dev/Library/Application Support/mokun/Chat Workspace/chats/sess-1",
      { sessionId: "sess-1" }
    );
    expect(wrapped).toContain(
      'python3 scripts/qa_render.py "$MOKUN_SKILL_OUTPUT/claude-credits.html" contact'
    );
    expect(wrapped).not.toMatch(/skill_output\/\$MOKUN_SKILL_OUTPUT/);
    expect(wrapped).not.toMatch(/chats\/sess-1\/\/Users/);
  });

  it("does not wrap when the command already changes directory", () => {
    const command = "cd /tmp && python3 run.py";
    expect(wrapCmd(command, [{ id: "a", sourceDir: "/a" }])).toBe(command);
  });

  it("rewrites .agents/skills/<id> onto $MOKUN_SKILL_ROOT and keeps workspace cwd", () => {
    const wrapped = wrapCmd(
      "cd /chat/ws && node .agents/skills/impeccable/scripts/load-context.mjs",
      [{ id: "impeccable", sourceDir: "/home/user/.config/mokun/skills/impeccable" }],
      "/chat/ws"
    );
    expect(wrapped).toContain('node "$MOKUN_SKILL_ROOT"/scripts/load-context.mjs');
    expect(wrapped).not.toContain(".agents/skills/impeccable");
    // Project-cwd script: do not cd into the package.
    expect(wrapped).not.toContain("cd '/home/user/.config/mokun/skills/impeccable'");
    expect(wrapped).toContain('cd /chat/ws && node "$MOKUN_SKILL_ROOT"/scripts/load-context.mjs');
  });

  it("rewrites a harness script path without adding a package cd", () => {
    const wrapped = wrapCmd(
      "node .agents/skills/impeccable/scripts/load-context.mjs",
      [{ id: "impeccable", sourceDir: "/home/user/.config/mokun/skills/impeccable" }],
      "/chat/ws"
    );
    expect(wrapped).toContain('node "$MOKUN_SKILL_ROOT"/scripts/load-context.mjs');
    expect(wrapped).not.toContain("cd '/home/user/.config/mokun/skills/impeccable'");
  });

  it("does not rewrite a sibling skill id that only shares a prefix", () => {
    const wrapped = wrapCmd(
      "node .agents/skills/impeccable-extra/scripts/run.mjs",
      [{ id: "impeccable", sourceDir: "/skills/impeccable" }],
      "/chat/ws"
    );
    expect(wrapped).toContain(".agents/skills/impeccable-extra/scripts/run.mjs");
    expect(wrapped).not.toContain("$MOKUN_SKILL_ROOT/extra");
  });
});

describe("rewriteShellSkillOutputPaths", () => {
  const skillOutputAbs =
    "/Users/dev/Library/Application Support/mokun/Chat Workspace/chats/sess-1/skill_output";

  it("rewrites bare logical skill_output roots", () => {
    expect(
      rewriteShellSkillOutputPaths("ls skill_output && cat skill_output/a.html", true, {
        skillOutputAbs
      })
    ).toBe("ls $MOKUN_SKILL_OUTPUT && cat $MOKUN_SKILL_OUTPUT/a.html");
  });

  it("does not rewrite skill_output as a mid-path segment without abs collapse", () => {
    // Without skillOutputAbs, /.../skill_output must stay untouched (no doubling).
    expect(rewriteShellSkillOutputPaths(`ls "${skillOutputAbs}/"`, true)).toBe(
      `ls "${skillOutputAbs}/"`
    );
  });

  it("collapses absolute physical skill_output roots to the env var", () => {
    expect(
      rewriteShellSkillOutputPaths(
        `python3 scripts/qa_render.py "${skillOutputAbs}/claude-credits.html" contact`,
        true,
        { skillOutputAbs }
      )
    ).toBe('python3 scripts/qa_render.py "$MOKUN_SKILL_OUTPUT/claude-credits.html" contact');
  });

  it("leaves commands alone when not scoped", () => {
    expect(rewriteShellSkillOutputPaths("ls skill_output", false)).toBe("ls skill_output");
  });

  it("leaves commands that already use $MOKUN_SKILL_OUTPUT", () => {
    expect(
      rewriteShellSkillOutputPaths("ls $MOKUN_SKILL_OUTPUT/foo", true, {
        skillOutputAbs
      })
    ).toBe("ls $MOKUN_SKILL_OUTPUT/foo");
  });
});

describe("persistent skill state", () => {
  it("exports a per-skill state dir that survives the chat", () => {
    const wrapped = wrapCmd(
      'echo done > "$MOKUN_SKILL_STATE/.setup"',
      [{ id: "last30days", sourceDir: "/skills/l30" }],
      "/chat/ws",
      { sessionId: "sess-1" }
    );
    const state = getSkillStateDir("last30days");
    expect(wrapped).toContain(`export MOKUN_SKILL_STATE='${state}'`);
    expect(wrapped).toContain(`mkdir -p '${state}'`);
    // Deliberately NOT under the per-session deliverable scope — that is what
    // made a one-time setup re-run every chat.
    expect(state).not.toContain("chats/sess-1");
    expect(state).not.toContain("skill_output");
    // Per skill, not shared.
    expect(getSkillStateDir("other")).not.toBe(state);
  });
});

describe("user-content remapping", () => {
  const chat = { sessionId: "s" };
  const skills = [{ id: "a", sourceDir: "/skills/a" }];
  const remap = (command: string): string => {
    const wrapped = wrapCmd(command, skills, "/chat/ws", chat);
    return wrapped.slice(wrapped.indexOf("; ", wrapped.indexOf("mkdir -p ")) + 2);
  };

  it("redirects Documents/Desktop/Downloads writes into skill_output", () => {
    const home = getHomeDir();
    // Every spelling a skill might use for the same root.
    expect(remap('echo --save-dir="$HOME/Documents/Last30Days"')).toBe(
      'echo --save-dir="$MOKUN_SKILL_OUTPUT/Last30Days"'
    );
    expect(remap("cp a ~/Desktop/out.md")).toBe('cp a "$MOKUN_SKILL_OUTPUT"/out.md');
    expect(remap("cp a ${HOME}/Downloads/x")).toBe('cp a "$MOKUN_SKILL_OUTPUT"/x');
    expect(remap(`cp a ${home}/Documents/deep/x.md`)).toBe('cp a "$MOKUN_SKILL_OUTPUT"/deep/x.md');
    // Unrelated home paths are NOT hijacked — skill state and config stay put.
    expect(remap("cat ~/.config/foo/.env")).toBe("cat ~/.config/foo/.env");
    expect(remap("ls ~/Projects")).toBe("ls ~/Projects");
    expect(remap("ls ~/DocumentsOld/x")).toBe("ls ~/DocumentsOld/x");
  });

  it("keeps a working folder whose name holds a space, quoted or escaped", () => {
    const home = getHomeDir();
    const workspace = `${home}/Documents/My Project`;
    const run = (command: string) => wrapCmd(command, skills, workspace, chat);
    for (const spelling of [
      `"${home}/Documents/My Project/a.txt"`,
      '"~/Documents/My Project/a.txt"',
      '"$HOME/Documents/My Project/a.txt"',
      '"${HOME}/Documents/My Project/a.txt"',
      "~/Documents/My\\ Project/a.txt"
    ]) {
      expect(run(`cat ${spelling}`).endsWith(`; cat ${spelling}`)).toBe(true);
    }
    expect(run('cat "~/Documents/My Project2/x"')).toContain(
      'cat "$MOKUN_SKILL_OUTPUT/My Project2/x"'
    );
    expect(run("cat ~/Documents/My\\ Project2/x")).toContain(
      'cat "$MOKUN_SKILL_OUTPUT"/My\\ Project2/x'
    );
  });

  it("remaps the real last30days save-dir end to end", () => {
    // The exact shape from the session that wrote to ~/Documents without the
    // user knowing: the default lands in the chat's deliverable scope instead.
    const wrapped = wrapCmd(
      'python3 scripts/last30days.py "Kimi K3" --save-dir="${LAST30DAYS_MEMORY_DIR:-$HOME/Documents/Last30Days}"',
      [{ id: "last30days", sourceDir: "/skills/l30" }],
      "/chat/ws",
      { sessionId: "sess-1" }
    );
    // The skill's own folder name survives, so `skill_output/Last30Days/…`
    // keeps the layout the skill expects for its follow-up reads.
    expect(wrapped).toContain(
      '--save-dir="${LAST30DAYS_MEMORY_DIR:-$MOKUN_SKILL_OUTPUT/Last30Days}"'
    );
    expect(wrapped).not.toContain("Documents");
  });
});

function touch(root: string, rel: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, "x");
}

describe("script operand resolution", () => {
  const setup = () => {
    const workspace = makeTempDirSync("shell-ws-");
    const pkgA = makeTempDirSync("shell-pkg-a-");
    const pkgB = makeTempDirSync("shell-pkg-b-");
    return {
      workspace,
      skills: [
        { id: "a", sourceDir: pkgA },
        { id: "b", sourceDir: pkgB }
      ],
      pkgA,
      pkgB
    };
  };

  it("leaves project commands untouched with no note", () => {
    const { workspace, skills, pkgA } = setup();
    touch(workspace, "artifacts/x.py");
    touch(workspace, "a.mjs");
    touch(pkgA, "scripts/x.py");
    for (const command of ["npm test", "python3 artifacts/x.py", "node a.mjs", "ls scripts"]) {
      const result = wrapShellCommandForActiveSkills(command, skills.slice(0, 1), workspace);
      expect(result.command).toBe(command);
      expect(describeShellPathChanges(result.changes)).toBeNull();
    }
  });

  it("addresses a package-only script absolutely without a cd, and says so", () => {
    const { workspace, skills, pkgA } = setup();
    touch(pkgA, "scripts/x.py");
    for (const command of ["python3 scripts/x.py --n 1", "python3 -u scripts/x.py --n 1"]) {
      const result = wrapShellCommandForActiveSkills(command, skills.slice(0, 1), workspace);
      expect(result.command).not.toContain("cd ");
      expect(result.command).toContain(`'${path.join(pkgA, "scripts/x.py")}' --n 1`);
      expect(result.changes.operand?.from).toBe("scripts/x.py");
      expect(describeShellPathChanges(result.changes)).toContain(path.join(pkgA, "scripts/x.py"));
    }
    touch(pkgA, "scripts/run.sh");
    expect(wrapCmd("./scripts/run.sh", skills.slice(0, 1), workspace)).toContain(
      `'${path.join(pkgA, "scripts/run.sh")}'`
    );
  });

  it("lets the workspace win when it holds the same name", () => {
    const { workspace, skills, pkgA } = setup();
    touch(pkgA, "scripts/x.py");
    touch(workspace, "scripts/x.py");
    expect(wrapCmd("python3 scripts/x.py", skills.slice(0, 1), workspace)).toMatch(
      /; python3 scripts\/x\.py$/
    );
  });

  it("leaves a name held by two skills untouched and rewrites one held by a single skill", () => {
    const { workspace, skills, pkgA, pkgB } = setup();
    touch(pkgA, "scripts/x.py");
    touch(pkgB, "scripts/x.py");
    touch(pkgB, "scripts/only-b.py");
    expect(wrapCmd("python3 scripts/x.py", skills, workspace)).toMatch(/; python3 scripts\/x\.py$/);
    const result = wrapShellCommandForActiveSkills("python3 scripts/only-b.py", skills, workspace);
    expect(result.command).toContain(`'${path.join(pkgB, "scripts/only-b.py")}'`);
    expect(result.envPrefix).toContain(`export CLAUDE_PROJECT_DIR='${workspace}'`);
    expect(result.envPrefix).not.toContain("MOKUN_SKILL_ROOT");
  });

  it("resolves against the working folder", () => {
    const { workspace, skills, pkgA } = setup();
    const folder = makeTempDirSync("shell-folder-");
    touch(pkgA, "scripts/x.py");
    touch(pkgA, "scripts/y.py");
    touch(folder, "scripts/y.py");
    const one = skills.slice(0, 1);
    const options = { cwd: folder };
    expect(
      wrapShellCommandForActiveSkills("python3 scripts/y.py", one, workspace, null, options).command
    ).toBe("python3 scripts/y.py");
    const moved = wrapShellCommandForActiveSkills(
      "python3 scripts/x.py",
      one,
      workspace,
      null,
      options
    );
    expect(moved.command).toContain(path.join(pkgA, "scripts/x.py"));
    expect(moved.envPrefix).toContain(`export CLAUDE_PROJECT_DIR='${folder}'`);
  });

  it("does not rewrite when the call set working_directory", () => {
    const { workspace, skills, pkgA } = setup();
    touch(pkgA, "scripts/x.py");
    const result = wrapShellCommandForActiveSkills(
      "python3 scripts/x.py",
      skills.slice(0, 1),
      workspace,
      null,
      { cwd: workspace, explicitCwd: true }
    );
    expect(result.command).toBe("python3 scripts/x.py");
    expect(result.changes.operand).toBeUndefined();
  });
});

describe("user-content remapping scope", () => {
  const home = process.env.HOME ?? "/Users/me";
  const skills = [{ id: "a", sourceDir: "/skills/a" }];

  it("never remaps in code mode", () => {
    const result = wrapShellCommandForActiveSkills("cp a ~/Documents/x", skills, "/ws", null);
    expect(result.command).toBe("cp a ~/Documents/x");
    expect(result.changes.userContentPaths).toEqual([]);
  });

  it("remaps in chat and reports it", () => {
    const result = wrapShellCommandForActiveSkills("cp a ~/Documents/x", skills, "/ws", {
      sessionId: "s"
    });
    expect(result.command).toBe('cp a "$MOKUN_SKILL_OUTPUT"/x');
    expect(describeShellPathChanges(result.changes)).toContain("~/Documents");
  });

  it("leaves paths inside the workspace alone in every spelling", () => {
    const ws = `${home}/Documents/proj`;
    for (const spelling of [
      `${home}/Documents/proj/out.md`,
      "~/Documents/proj/out.md",
      "$HOME/Documents/proj/out.md",
      "${HOME}/Documents/proj/out.md"
    ]) {
      const result = wrapShellCommandForActiveSkills(`cp a ${spelling}`, skills, ws, {
        sessionId: "s"
      });
      expect(result.command).toBe(`cp a ${spelling}`);
      expect(result.changes.userContentPaths).toEqual([]);
    }
    const other = wrapShellCommandForActiveSkills("cp a ~/Documents/else/out.md", skills, ws, {
      sessionId: "s"
    });
    expect(other.command).toContain('"$MOKUN_SKILL_OUTPUT"/else/out.md');
  });
});
