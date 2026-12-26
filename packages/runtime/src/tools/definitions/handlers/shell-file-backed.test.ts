import { describe, expect, it } from "vitest";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { wrapAgentShellCommand } from "../../../sandbox/agent-shell-path.js";
import { buildFileBackedShellScripts } from "../../shell/shell-spawn.js";
import { interpretShellCommandResult } from "../../shell/shell-result-interpretation.js";
import { makeTempDirSync } from "@mokun/core/test-support";

/**
 * zsh is the agent shell on macOS only; Linux resolves bash, so the zsh
 * preamble is exercised against an explicit zsh path wherever zsh exists.
 */
const ZSH = ["/bin/zsh", "/usr/bin/zsh"].find((candidate) => existsSync(candidate));

describe("file-backed shell scripts", () => {
  it.skipIf(!ZSH)("keeps heredoc terminators intact so cat heredocs succeed", () => {
    const dir = makeTempDirSync("mokun-fb-heredoc-");
    const target = path.join(dir, "out.html");
    const commandPath = path.join(dir, "command.sh");
    const outputPath = path.join(dir, "output.log");
    const exitCodePath = path.join(dir, "exit-code");
    // No trailing newline after terminator — the exact shape that used to glue
    // `)` onto HTMLEOF and fail with exit 127 under the old wrapper.
    const command = `cat > ${target} << 'HTMLEOF'\n<!DOCTYPE html>\n<html></html>\nHTMLEOF`;
    const { commandScript, runnerScript } = buildFileBackedShellScripts({
      command,
      commandPath,
      outputPath,
      exitCodePath
    });
    writeFileSync(commandPath, commandScript, { mode: 0o700 });
    expect(commandScript.endsWith("\n")).toBe(true);
    expect(commandScript).toMatch(/HTMLEOF\n$/);

    execFileSync(ZSH!, ["-c", runnerScript], { cwd: dir });
    expect(readFileSync(exitCodePath, "utf8")).toBe("0");
    expect(existsSync(target)).toBe(true);
    expect(readFileSync(target, "utf8")).toContain("<!DOCTYPE html>");
  });

  it("zsh preamble sets nomatch+pipefail; bash gets pipefail only", () => {
    expect(wrapAgentShellCommand("mkdir -p x", "/bin/zsh")).toContain("NO_NOMATCH");
    expect(wrapAgentShellCommand("mkdir -p x", "/bin/zsh")).toContain("pipefail");
    expect(wrapAgentShellCommand("mkdir -p x", "/bin/bash")).toContain("set -o pipefail");
    expect(wrapAgentShellCommand("mkdir -p x", "/bin/bash").endsWith("mkdir -p x")).toBe(true);
  });

  it.skipIf(!ZSH)("nomatch off lets Next.js [slug] mkdir paths succeed", () => {
    const dir = makeTempDirSync("mokun-fb-slug-");
    const slugDir = path.join(dir, "app", "projects", "[slug]");
    execFileSync(ZSH!, ["-c", wrapAgentShellCommand(`mkdir -p ${slugDir}`, ZSH)], {
      cwd: dir
    });
    expect(existsSync(slugDir)).toBe(true);
  });

  it.skipIf(!ZSH)("keeps brace expansion so mkdir -p a/{b,c} still expands", () => {
    const dir = makeTempDirSync("mokun-fb-brace-");
    execFileSync(ZSH!, ["-c", wrapAgentShellCommand("mkdir -p nested/{one,two}", ZSH)], {
      cwd: dir
    });
    expect(existsSync(path.join(dir, "nested", "one"))).toBe(true);
    expect(existsSync(path.join(dir, "nested", "two"))).toBe(true);
  });

  describe("SIGPIPE exit trap (pipefail)", () => {
    const BASH = "/bin/bash";
    const shells = [ZSH, existsSync(BASH) ? BASH : undefined].filter(
      (shell): shell is string => shell !== undefined
    );

    function exitOf(shell: string, command: string): number | null {
      return spawnSync(shell, ["-c", wrapAgentShellCommand(command, shell)], { encoding: "utf8" })
        .status;
    }

    it.each(shells)(
      "%s: a reader that closed early is the intended end, not a failure",
      (shell) => {
        expect(exitOf(shell, "yes | head -1")).toBe(0);
        expect(exitOf(shell, "yes | yes | head -1")).toBe(0);
        expect(exitOf(shell, "yes | head -1; echo done")).toBe(0);
      }
    );

    it.each(shells)(
      "%s: subshell and substitution idioms settle through the interpreter",
      (shell) => {
        const isError = (command: string): boolean =>
          interpretShellCommandResult(command, exitOf(shell, command) ?? -1).isError;
        for (const ok of [
          "(cd . && yes | head -1)",
          "(yes | head -1)",
          "x=$(yes | head -1)",
          'x="$(yes | head -1)"',
          'x=$(yes | head -1); echo "$x"',
          "{ yes | head -1; }",
          "cd . && { yes | head -1; }"
        ]) {
          expect(isError(ok), ok).toBe(false);
        }
        for (const bad of [
          "(yes | head -1); sh -c 'exit 141'",
          "x=$(yes | head -1); sh -c 'exit 141'",
          "(sh -c 'exit 141')",
          "(echo 'a|b'; sh -c 'exit 141')"
        ]) {
          expect(isError(bad), bad).toBe(true);
        }
      }
    );

    it.each(shells)(
      "%s: other failures, and a 141 that is not a pipe stage, stay visible",
      (shell) => {
        // A later statement owns the exit: `./x` exiting 141 is not a SIGPIPE'd writer.
        expect(exitOf(shell, "yes | head -1; sh -c 'exit 141'")).toBe(141);
        expect(exitOf(shell, "echo 'a|b'; sh -c 'exit 141'")).toBe(141);
        expect(exitOf(shell, "true | sh -c 'exit 141'")).toBe(141);
        expect(exitOf(shell, "sh -c 'exit 141'")).toBe(141);
        expect(exitOf(shell, "yes | head -1; false")).toBe(1);
        // The earlier stage failed for its own reason; pipefail alone would report 141.
        expect(exitOf(shell, "sh -c 'exit 7' | yes | head -1")).toBe(7);
        expect(exitOf(shell, "yes | head -1; exit 3")).toBe(3);
        expect(exitOf(shell, "false | true")).toBe(1);
      }
    );
  });
});
