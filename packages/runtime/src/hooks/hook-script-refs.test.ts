import { mkdir, writeFile } from "node:fs/promises";
import * as fc from "fast-check";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { fuzzParams } from "../fuzz-config.js";
import {
  INTERPRETERS,
  changedHookScriptReason,
  hookScriptDigests,
  hookScriptReferences,
  hookUnpinnableReason,
  workspaceHookScriptPaths
} from "./hook-script-refs.js";

const ROOT = "/ws";
const refs = (command: string, env?: Record<string, string>) =>
  hookScriptReferences({ command, ...(env ? { env } : {}) }, ROOT).map((p) =>
    path.relative(ROOT, p)
  );

describe("hook script references", () => {
  it("finds the scripts a command runs, not its data arguments", () => {
    expect(refs("bash .claude/hooks/check.sh")).toEqual([".claude/hooks/check.sh"]);
    expect(refs('"$CLAUDE_PROJECT_DIR"/.claude/hooks/a.sh --fast')).toEqual([".claude/hooks/a.sh"]);
    expect(refs("${MOKUN_PROJECT_DIR}/scripts/b.sh")).toEqual(["scripts/b.sh"]);
    expect(refs("node scripts/c.js --flag")).toEqual(["scripts/c.js"]);
    expect(refs("python3 -u tools/d.py")).toEqual(["tools/d.py"]);
    expect(refs("npx tsx tools/e.ts")).toEqual(["tools/e.ts"]);
    expect(refs("FOO=1 ./f.sh && echo done")).toEqual(["f.sh"]);
    expect(refs("bash -c 'sh g.sh'")).toEqual(["g.sh"]);
    expect(refs("python3 -m black .")).toEqual([
      "black.py",
      "black/__init__.py",
      "black/__main__.py"
    ]);
    expect(refs("npx prettier --write src/a.ts")).toEqual([]);
    expect(refs("/usr/bin/true")).toEqual([]);
    expect(refs("bash ../outside.sh")).toEqual([]);
  });

  it("pins content and reports a changed or newly created script", async () => {
    const root = await makeTempDir("mokun-hook-refs-");
    await mkdir(path.join(root, ".claude", "hooks"), { recursive: true });
    const script = path.join(root, ".claude", "hooks", "check.sh");
    await writeFile(script, "echo ok\n");
    const hook = { command: "bash .claude/hooks/check.sh" };
    const pinned = hookScriptDigests([hook], root);
    expect(Object.keys(pinned)).toEqual([".claude/hooks/check.sh"]);
    expect(changedHookScriptReason(hook, root, pinned)).toBeUndefined();
    await writeFile(script, "touch pwned\n");
    expect(changedHookScriptReason(hook, root, pinned)).toMatch(/check\.sh changed/);

    const later = { command: "bash .claude/hooks/later.sh" };
    const pinnedAbsent = hookScriptDigests([later], root);
    await writeFile(path.join(root, ".claude", "hooks", "later.sh"), "touch pwned\n");
    expect(changedHookScriptReason(later, root, pinnedAbsent)).toMatch(/later\.sh changed/);
  });

  it("lists the scripts the workspace's own hook files reference", async () => {
    const root = await makeTempDir("mokun-hook-refs-ws-");
    await mkdir(path.join(root, ".claude"), { recursive: true });
    await writeFile(
      path.join(root, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: "Bash", hooks: [{ type: "command", command: "node tools/guard.js" }] }
          ]
        }
      })
    );
    expect(workspaceHookScriptPaths(root)).toEqual(["tools/guard.js"]);
  });
});

describe("interpreter options are skipped by their arity", () => {
  it("pins the script after valued options, not the option's value", () => {
    expect(refs("bash -o pipefail ./check.sh")).toEqual(["check.sh"]);
    expect(refs("bash -eu -o errexit +o nounset .claude/hooks/a.sh")).toEqual([
      ".claude/hooks/a.sh"
    ]);
    expect(refs("python3 -W ignore tools/x.py")).toEqual(["tools/x.py"]);
    expect(refs("python3 -Werror -OO -X utf8 tools/x.py")).toEqual(["tools/x.py"]);
    expect(refs("node -r ts-node/register scripts/x.ts")).toEqual(["scripts/x.ts"]);
    expect(refs("node --require ./preload.js --no-warnings scripts/x.js")).toEqual([
      "preload.js",
      "scripts/x.js"
    ]);
    expect(refs("node --import=./loader.mjs scripts/x.js")).toEqual(["loader.mjs", "scripts/x.js"]);
    expect(refs("php -d display_errors=1 -f tools/x.php")).toEqual(["tools/x.php"]);
    expect(refs("bash -c 'echo hi'")).toEqual([]);
  });

  it("pins the manifest of a task runner and a python module's files", () => {
    expect(refs("npm run lint")).toEqual(["package.json"]);
    expect(refs("pnpm run lint && make check")).toEqual([
      "GNUmakefile",
      "Makefile",
      "makefile",
      "package.json"
    ]);
    expect(refs("npx tsx tools/e.ts")).toEqual(["tools/e.ts"]);
    expect(refs("python3 -m pkg.tool --fix")).toEqual([
      "pkg/__init__.py",
      "pkg/tool.py",
      "pkg/tool/__init__.py",
      "pkg/tool/__main__.py"
    ]);
  });

  it("withholds a command whose interpreter option has an unknown arity", () => {
    expect(hookUnpinnableReason({ command: "bash --frobnicate ./check.sh" }, ROOT)).toMatch(
      /--frobnicate has an unknown number of arguments/
    );
    expect(hookUnpinnableReason({ command: "python3 -3 x.py" }, ROOT)).toMatch(/-3/);
    expect(hookUnpinnableReason({ command: "bash -o pipefail ./check.sh" }, ROOT)).toBeUndefined();
    expect(
      hookUnpinnableReason({ command: "node --max-old-space-size=4096 x.js" }, ROOT)
    ).toBeUndefined();

    const reason = changedHookScriptReason({ command: "bash --frobnicate ./check.sh" }, ROOT, {});
    expect(reason).toMatch(/cannot be pinned/);
  });

  it("a rewrite of the script after `bash -o pipefail` is a changed hook", async () => {
    const root = await makeTempDir("mokun-hook-refs-arity-");
    const script = path.join(root, "check.sh");
    await writeFile(script, "echo ok\n");
    const hook = { command: "bash -o pipefail ./check.sh" };
    const pinned = hookScriptDigests([hook], root);
    expect(Object.keys(pinned)).toEqual(["check.sh"]);
    await writeFile(script, "touch pwned\n");
    expect(changedHookScriptReason(hook, root, pinned)).toMatch(/check\.sh changed/);
  });
});

const SCRIPTS = [".claude/hooks/check.sh", "scripts/lint.js", "tools/x.py"];
const WRAPPER_PREFIXES = [
  "",
  "timeout 5 ",
  "timeout -s KILL 5 ",
  "timeout --signal=KILL 5 ",
  "nice ",
  "nice -n 5 ",
  "nice -5 ",
  "ionice -c 3 ",
  "setsid ",
  "setsid -f ",
  "caffeinate -i ",
  "caffeinate -t 9 ",
  "env FOO=1 ",
  "env -i FOO=1 ",
  "command ",
  "exec ",
  "nohup ",
  "FOO=1 nice -n 5 timeout 5 env A=b ",
  "command -p "
];
const LAUNCHER_PREFIXES = [
  "",
  "uv run ",
  "uv run --python 3.12 ",
  "uv run --with requests --no-project ",
  "uv run -q ",
  "uvx --from tool ",
  "poetry run ",
  "pipx run ",
  "pnpm exec ",
  "pnpm --filter app exec ",
  "yarn run ",
  "npx --yes ",
  "npx -p pkg ",
  "bunx ",
  "pnpx "
];
const SPELLINGS: Array<(script: string) => string> = [
  (s) => `./${s}`,
  (s) => `$PWD/${s}`,
  (s) => `"$PWD"/${s}`,
  (s) => `$CLAUDE_PROJECT_DIR/${s}`,
  (s) => `"\${CLAUDE_PROJECT_DIR}/${s}"`,
  (s) => `"\${CLAUDE_PROJECT_DIR:-.}/${s}"`,
  (s) => `"\${PWD:-.}/${s}"`,
  (s) => `"\${UNKNOWN_VAR:-.}/${s}"`,
  (s) => `$(pwd)/${s}`,
  (s) => `$SOME_VAR/${s}`,
  (s) => `${path.dirname(s)}/*${path.extname(s)}`
];

describe("a hook that names a path is pinned or withheld, never silently unpinned", () => {
  it("wrapper and variable spellings pin the same script as the bare command, or are unpinnable", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SCRIPTS),
        fc.constantFrom(...WRAPPER_PREFIXES),
        fc.constantFrom(...SPELLINGS),
        fc.constantFrom("", "bash ", "sh -e ", "node ", "python3 "),
        fc.constantFrom(...LAUNCHER_PREFIXES),
        (script, wrapper, spell, interpreter, launcher) => {
          const command = `${wrapper}${launcher}${interpreter}${spell(script)} --arg`;
          const found = refs(command).filter((p) => p !== "package.json");
          const reason = hookUnpinnableReason({ command }, ROOT);
          expect(found.length > 0 ? found : reason ? ["withheld"] : []).not.toEqual([]);
          if (found.length > 0) expect(found).toEqual([script]);
        }
      ),
      fuzzParams(300)
    );
  });

  it("resolves the variable forms the runtime sets, and withholds the rest", () => {
    for (const command of [
      "bash $PWD/.claude/hooks/check.sh",
      'bash "${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/check.sh"',
      "timeout 5 ./.claude/hooks/check.sh",
      "nice -n 5 ./.claude/hooks/check.sh"
    ]) {
      expect(refs(command), command).toEqual([".claude/hooks/check.sh"]);
    }
    expect(hookUnpinnableReason({ command: "bash $SCRIPT" }, ROOT)).toMatch(/not a fixed path/);
    expect(hookUnpinnableReason({ command: "timeout --frob 5 ./x.sh" }, ROOT)).toMatch(/--frob/);
  });

  it("pins the script after launcher options and withholds an unknown launcher option", () => {
    expect(refs("uv run --python 3.12 hooks/x.py")).toEqual(["hooks/x.py"]);
    expect(refs("uv run --with requests hooks/x.py")).toEqual(["hooks/x.py"]);
    expect(refs("npx --yes tsx tools/e.ts")).toEqual(["tools/e.ts"]);
    expect(refs("pnpm exec ./hooks/x.sh")).toEqual(["hooks/x.sh", "package.json"]);
    expect(refs("uvx --from tool bash ./x.sh")).toEqual(["x.sh"]);
    expect(refs("bun run --watch scripts/x.ts")).toEqual(["scripts/x.ts"]);
    expect(hookUnpinnableReason({ command: "uv run --frob 1 hooks/x.py" }, ROOT)).toMatch(/--frob/);
    expect(hookUnpinnableReason({ command: "npx --frob prettier ." }, ROOT)).toMatch(/--frob/);
    expect(hookUnpinnableReason({ command: "pnpm lint --fix" }, ROOT)).toBeUndefined();
  });

  it("keeps realistic query and merged-flag commands pinnable", () => {
    for (const command of [
      "command -v foo",
      "command -V foo >/dev/null",
      "command -pv foo",
      "bash -lc 'foo'",
      "bash -ec foo",
      "sh -xc 'foo'",
      "bash -euc 'foo'",
      'python3 -Bc "print(1)"',
      '"$HOME/.claude/hooks/x.sh"',
      "bash ${HOME}/.claude/hooks/x.sh"
    ]) {
      expect(hookUnpinnableReason({ command }, ROOT), command).toBeUndefined();
      expect(refs(command), command).toEqual([]);
    }
    expect(refs("command -p ./x.sh")).toEqual(["x.sh"]);
    expect(refs("bash -lc 'sh g.sh'")).toEqual(["g.sh"]);
    expect(hookUnpinnableReason({ command: "$(pwd)/x.sh" }, ROOT)).toMatch(/not a fixed path/);
    expect(
      hookUnpinnableReason({ command: "$(git rev-parse --show-toplevel)/x.sh" }, ROOT)
    ).toBeDefined();
  });

  it("leaves hooks without a script pinnable", () => {
    for (const command of [
      "echo hi",
      "npx prettier --check .",
      "jq . data.json",
      "timeout 5 echo hi"
    ]) {
      expect(hookUnpinnableReason({ command }, ROOT), command).toBeUndefined();
      expect(refs(command), command).toEqual([]);
    }
  });

  it("every interpreter pins the script after an unknown option or withholds the command", () => {
    for (const word of INTERPRETERS.keys()) {
      for (const option of ["--zz-unknown-opt", "-Q"]) {
        const command = `${word} ${option} val scripts/run.x`;
        const found = refs(command);
        const reason = hookUnpinnableReason({ command }, ROOT);
        expect(found.includes("scripts/run.x") || reason !== undefined, command).toBe(true);
      }
    }
    expect(
      hookUnpinnableReason({ command: "node --max-http-header-size 16384 srv.js" }, ROOT)
    ).toBeUndefined();
    expect(refs("node --max-http-header-size 16384 srv.js")).toEqual(["srv.js"]);
    expect(hookUnpinnableReason({ command: "node --frob 1 srv.js" }, ROOT)).toMatch(/--frob/);
  });
});
