/**
 * A deny / ask rule for a package script (`Bash(npm start:*)`) also covers the
 * command the script holds: `npm start` and the `node src/server.ts` behind it
 * are one act under two spellings.
 */

import { expandShellCommandSegments } from "../sandbox/shell/shell-command-segments.js";
import { packageScriptOf } from "../sandbox/shell/package-scripts.js";
import { readPackageJsonShape } from "../tools/project-tooling-probe.js";
import { followScriptHandoff } from "../tools/project-test-resolve.js";
import { shellCommandMatchesRestrictiveRule, type ShellRulePattern } from "./shell-rule-match.js";

/** The commands of the script the rule names, as the workspace's `package.json` has them now. */
function scriptCommands(rule: ShellRulePattern, workspaceRoot: string): string[] {
  const script = rule.wildcard ? undefined : packageScriptOf(rule.value);
  if (!script) return [];
  const scripts = readPackageJsonShape(workspaceRoot)?.scripts ?? {};
  return expandShellCommandSegments(followScriptHandoff(scripts, script).body);
}

/**
 * DENY / ASK semantics for a command rule: the line runs what the rule names,
 * or everything the script it names runs.
 */
export function shellRuleRestricts(
  command: string,
  rule: ShellRulePattern,
  workspaceRoot: string,
  platform: NodeJS.Platform
): boolean {
  if (shellCommandMatchesRestrictiveRule(command, rule, platform)) return true;
  const commands = scriptCommands(rule, workspaceRoot);
  return (
    commands.length > 0 &&
    commands.every((value) =>
      shellCommandMatchesRestrictiveRule(command, { value, prefix: rule.prefix }, platform)
    )
  );
}
