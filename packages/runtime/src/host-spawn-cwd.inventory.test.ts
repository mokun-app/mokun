/**
 * A host spawn of an interpreter or package manager inherits `process.cwd()`,
 * which is the workspace in headless CLI mode: a workspace `ast.py`, `.npmrc`
 * or `node_modules` would then run or configure the host process. Every such
 * spawn passes an explicit `cwd`, and python spawns pass `-I`, or are a reviewed site that keeps the user
 * site and strips every `PYTHON*` variable from its env. Matched on the
 * TypeScript AST over runtime and cli sources.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { listProductTsFiles } from "../../../scripts/release/product-source-scan.mjs";

const SPAWNERS = new Set([
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "execFileAsync",
  "execFileLearned",
  "runHostProgram"
]);
/** `new X({ cwd })` constructors that spawn a child from their options. */
const SPAWNING_CONSTRUCTORS = new Set(["StdioClientTransport"]);
const SHELL_SPAWNERS = new Set(["exec", "execSync"]);
const INTERPRETER = /^(python[\d.]*|npm|pnpm|yarn|npx|node|bunx?|uvx?|pip[\d.]*|deno)$/;
/** A variable named after a package launcher (`npmCommand`) runs it as surely as the literal does. */
const LAUNCHER_NAME = /^(npm|npx|pnpm|yarn|bunx?|uvx?|pip[\d.]*)(Cmd|Command|Bin|Path|Exe)?$/i;
const SHELL_COMMAND = /^\s*(python[\d.]*|npm|pnpm|yarn|npx|node)\b/;

/**
 * Reviewed exceptions, keyed `file:callee(command)`: spawns whose cwd is
 * chosen by the caller's own contract (a user-supplied project or a skill
 * directory), listed with the reason.
 */
const REVIEWED: Record<string, string> = {
  "runtime/src/tools/document/fixtures/cowork-formats.ts:execFileAsync(<dynamic>)":
    "test-fixture generator run by the developer suite, not a product path"
};

/**
 * Python spawns that cannot use `-I` (it hides the user site holding a
 * `pip install --user` package) and so strip `PYTHON*` env instead, keyed like
 * REVIEWED. Each site must call `withoutPythonInterpreterEnv`.
 */
const SANITIZED_ENV: Record<string, string> = {
  "runtime/src/tools/definitions/handlers/web-crawl4ai.ts:execFileLearned(<dynamic>)":
    "crawl4ai is installed in the user site; Mokun-owned cwd plus PYTHON* stripped from env"
};

/**
 * A literal interpreter, or a command held in a variable whose argv runs inline
 * code (`-c`, `-e`, `-m`, `--eval`): both need the cwd. A variable naming a
 * fixed-purpose binary (unzip, a donsetch path) loads nothing from it.
 */
function isInterpreterCommand(arg: ts.Expression, argv: ts.Expression | undefined): string | null {
  if (ts.isStringLiteralLike(arg))
    return INTERPRETER.test(path.basename(arg.text)) ? arg.text : null;
  if (ts.isPropertyAccessExpression(arg) && arg.getText() === "process.execPath") return "node";
  if (ts.isIdentifier(arg) && LAUNCHER_NAME.test(arg.text)) return "<launcher>";
  const inline = ["-c", "-e", "-m", "--eval"];
  return inline.some((flag) => hasArg(argv, flag)) ? "<dynamic>" : null;
}

function hasArg(argv: ts.Expression | undefined, flag: string): boolean {
  return (
    argv !== undefined &&
    ts.isArrayLiteralExpression(argv) &&
    argv.elements.some((el) => ts.isStringLiteralLike(el) && el.text === flag)
  );
}

function hasCwd(arg: ts.Expression | undefined): boolean {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some(
    (p) => ts.isSpreadAssignment(p) || (p.name !== undefined && p.name.getText() === "cwd")
  );
}

function calleeName(call: ts.CallExpression): string | null {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return null;
}

export function findViolations(rel: string, text: string): string[] {
  const sanitizedSite = (key: string): boolean =>
    key in SANITIZED_ENV && text.includes("withoutPythonInterpreterEnv(");
  const out: string[] = [];
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      const [first, second, third] = node.arguments;
      if (name && first && SPAWNERS.has(name)) {
        const command = isInterpreterCommand(first, second);
        if (command) {
          const options = [second, third].find((a) => a && ts.isObjectLiteralExpression(a));
          const key = `${rel}:${name}(${command})`;
          // A variable command running inline code (`-c`) is a python-ish spawn too.
          const python =
            /^python/.test(path.basename(command)) ||
            (command === "<dynamic>" && hasArg(second, "-c"));
          const isolated =
            !python || hasArg(second, "-I") || hasArg(second, "-P") || sanitizedSite(key);
          if ((!hasCwd(options) || !isolated) && !(key in REVIEWED)) out.push(key);
        }
      } else if (name && first && SHELL_SPAWNERS.has(name) && ts.isStringLiteralLike(first)) {
        if (SHELL_COMMAND.test(first.text) && !hasCwd(second)) out.push(`${rel}:${name}(shell)`);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      const [options] = node.arguments ?? [];
      if (SPAWNING_CONSTRUCTORS.has(node.expression.text) && !hasCwd(options)) {
        out.push(`${rel}:new ${node.expression.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe("host spawn cwd inventory", () => {
  it("flags an interpreter spawn without cwd or python without -I", () => {
    expect(findViolations("x.ts", `spawn("npm", ["view"], {});`)).toHaveLength(1);
    expect(findViolations("x.ts", `spawn("python3", ["-c", "1"], { cwd: d });`)).toHaveLength(1);
    expect(findViolations("x.ts", `spawn("python3", ["-I", "-c", "1"], { cwd: d });`)).toEqual([]);
    expect(findViolations("x.ts", `execFile(process.execPath, ["a"]);`)).toHaveLength(1);
  });

  it("accepts a user-site python spawn only at a reviewed sanitized-env site", () => {
    const call = `execFileLearned(command, ["-c", s], { cwd: d }, l); withoutPythonInterpreterEnv(e);`;
    expect(findViolations("x.ts", call)).toHaveLength(1);
    const rel = "runtime/src/tools/definitions/handlers/web-crawl4ai.ts";
    expect(findViolations(rel, call)).toEqual([]);
    expect(findViolations(rel, `execFileLearned(command, ["-c", s], { cwd: d }, l);`)).toHaveLength(
      1
    );
    expect(findViolations(rel, `execFileLearned(command, ["-c", s], { env }, l);`)).toHaveLength(1);
  });

  it("covers the spawn wrappers and commands held in variables", () => {
    const original = `execFileLearned(command, ["-c", script, url], { maxBuffer: 1 }, learn);`;
    expect(findViolations("x.ts", original)).toHaveLength(1);
    expect(
      findViolations("x.ts", `execFileLearned(command, ["-I", "-c", s], { cwd: d }, learn);`)
    ).toEqual([]);
    expect(
      findViolations("x.ts", `execFileLearned(command, ["-c", s], { cwd: d }, l);`)
    ).toHaveLength(1);
    expect(findViolations("x.ts", `runHostProgram(file, ["-e", code], { env });`)).toHaveLength(1);
    expect(findViolations("x.ts", `runHostProgram("git", argv, { env });`)).toEqual([]);
  });

  it("flags a package launcher held in a variable and a spawning constructor without cwd", () => {
    expect(
      findViolations("x.ts", `execFileAsync(npmCommand, ["install", "--global"], { env });`)
    ).toHaveLength(1);
    expect(
      findViolations("x.ts", `execFileAsync(npmCommand, ["install"], { cwd: hostSpawnCwd() });`)
    ).toEqual([]);
    expect(findViolations("x.ts", `spawn("uvx", ["tool"], {});`)).toHaveLength(1);
    expect(
      findViolations("x.ts", `new StdioClientTransport({ command, args, env });`)
    ).toHaveLength(1);
    expect(findViolations("x.ts", `new StdioClientTransport({ command, cwd });`)).toEqual([]);
  });

  it("every host interpreter spawn in runtime and cli passes an explicit cwd (python with -I)", () => {
    const violations = listProductTsFiles()
      .map((abs) => abs.split(path.sep).join("/"))
      .filter((abs) => /packages\/(runtime|cli)\/src\//.test(abs))
      .flatMap((abs) => {
        const text = readFileSync(abs, "utf8");
        return /spawn|exec/.test(text)
          ? findViolations(abs.replace(/^.*packages\//, ""), text)
          : [];
      });
    expect(violations).toEqual([]);
  });
});
