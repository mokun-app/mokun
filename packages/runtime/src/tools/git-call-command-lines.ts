/**
 * The command lines the `git` frontdoor runs for one call, spelled as the shell
 * would, so a `Bash(git push:*)` rule judges the builtin like the same command in
 * a shell. The argv itself is built in `definitions/git-tools.ts` and
 * `git-pr-tools.ts`; this table names, per action, the programs and subcommands
 * those builders run (`permissions/permission-rules.scope.test.ts` covers every action).
 */

import { commitPaths, plannedCommits } from "./git-commit-plan.js";
import { resolveGitCall } from "./tool-selectors.js";

function quote(text: string): string {
  return /^[\w@%+=:,./-]+$/u.test(text) ? text : `'${text.replace(/'/gu, `'\\''`)}'`;
}

function textArgument(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? value.trim() : "";
}

function pathspec(paths: readonly string[]): string {
  return paths.length > 0 ? ` -- ${paths.map(quote).join(" ")}` : "";
}

function commitLines(args: Record<string, unknown>): string[] {
  const series = plannedCommits(args);
  if (series) return series.flatMap(({ message, paths }) => commitLines({ message, paths }));
  const paths = commitPaths(args.paths);
  const message = typeof args.message === "string" ? args.message : "";
  const stage =
    paths.length > 0 ? [`git add${pathspec(paths)}`] : args.stageAll === true ? ["git add ."] : [];
  return [...stage, `git commit -m ${quote(message)}${pathspec(paths)}`];
}

function pushLine(args: Record<string, unknown>): string {
  const remote = textArgument(args.remote) || "origin";
  const branch = textArgument(args.branch);
  return `git push${args.setUpstream === true ? " -u" : ""} ${quote(remote)}${branch ? ` ${quote(branch)}` : ""}`;
}

function pullRequestLines(args: Record<string, unknown>, operation: string): string[] {
  const pr = textArgument(args.pr);
  const view = `gh pr view${pr ? ` ${quote(pr)}` : ""}`;
  if (operation === "create") {
    const base = textArgument(args.base);
    const draft = args.draft === true || args.draft === "true";
    return [
      `gh pr create --title ${quote(textArgument(args.title))}${base ? ` --base ${quote(base)}` : ""}${draft ? " --draft" : ""}`
    ];
  }
  if (operation === "ci_logs") return [view, "gh run view --log-failed"];
  return [view];
}

/** One line per program the call runs; empty for every tool but `git` and for an unresolvable action. */
export function gitCallCommandLines(toolName: string, args: Record<string, unknown>): string[] {
  const call = resolveGitCall(toolName, args);
  if (!call) return [];
  switch (call.domain) {
    case "status":
      return ["git status"];
    case "diff": {
      const file = textArgument(args.file);
      return [`git diff${args.staged === true ? " --cached" : ""}${pathspec(file ? [file] : [])}`];
    }
    case "log": {
      const file = textArgument(args.file);
      return [`git log${pathspec(file ? [file] : [])}`];
    }
    case "commit":
      return commitLines(args);
    case "push":
      return [pushLine(args)];
    default:
      return pullRequestLines(args, call.operation);
  }
}
