/**
 * Whether an agent's grants cover a script command. A script run has nobody to
 * ask, so only explicit `Bash(<command>)` / `Bash(<prefix>:*)` allow rules
 * count — a bare `Bash`, a path rule or a rule that does not parse never
 * does. The verdict is the policy engine's own (`evaluatePermissionRules`), so
 * a chain `a && b` is covered when every segment is, by any of the rules.
 */

import {
  evaluatePermissionRules,
  type ParsedPermissionRule
} from "../../permissions/permission-rules.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { claudeToolFamily } from "../../skills/skill-tool-vocabulary-map.js";

const SHELL_TOOL = claudeToolFamily("Bash")?.[0] ?? "shell_task";

export function scriptCoveredByGrants(
  command: string,
  grants: readonly string[],
  workspaceRoot: string
): boolean {
  const rules = grants.flatMap((grant): ParsedPermissionRule[] => {
    const rule = parsePermissionRule(grant, "allow", "session");
    return rule?.pattern?.kind === "command" ? [rule] : [];
  });
  const matched = evaluatePermissionRules(rules, { toolName: SHELL_TOOL, command }, workspaceRoot);
  return matched?.decision === "allow";
}
