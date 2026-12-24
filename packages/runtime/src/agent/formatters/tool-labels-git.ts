/**
 * Activity labels for the `git` frontdoor, as display-catalog phrases. Split out of
 * `tool-labels.ts` by domain; `undefined` means "not a git tool".
 */

import { asScalarString } from "../../utils/unknown-record.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase } from "../presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../presentation/display-catalog/step-prose-en.js";
import { truncate } from "../../utils/text-utils.js";

const BRANCH_LABELS: Readonly<Record<string, StepProseKey>> = {
  list: "label.listing_branches",
  create: "label.creating_branch",
  delete: "label.deleting_branch",
  checkout: "label.checking_out_branch"
};

const WORKTREE_LABELS: Readonly<Record<string, StepProseKey>> = {
  list: "label.listing_worktrees",
  add: "label.adding_worktree",
  remove: "label.removing_worktree"
};

export function gitToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "git": {
      const action = typeof parsedArgs.action === "string" ? parsedArgs.action.trim() : "";
      const operation = typeof parsedArgs.operation === "string" ? parsedArgs.operation.trim() : "";
      const file = parsedArgs.file ? { file: asScalarString(parsedArgs.file) } : undefined;
      if (action === "status") return phrase("label.checking_git_status");
      if (action === "diff") {
        return file ? phrase("label.showing_diff_for", file) : phrase("label.showing_changes");
      }
      if (action === "log") {
        return file
          ? phrase("label.showing_log_for", file)
          : phrase("label.viewing_commit_history");
      }
      if (action === "add") return phrase("label.staging_changes");
      if (action === "commit") {
        const message = parsedArgs.message as string | undefined;
        return message
          ? phrase("label.committing_message", { message: truncate(message, 50, "") })
          : phrase("label.making_git_commit");
      }
      if (action === "push") {
        return parsedArgs.branch
          ? phrase("label.pushing_named", { branch: asScalarString(parsedArgs.branch) })
          : phrase("label.pushing_branch");
      }
      if (action === "pr_review") return pullRequestPhrase(operation);
      if (action === "branch")
        return phrase(BRANCH_LABELS[operation] ?? "label.managing_git_branches");
      if (action === "stash") return phrase("label.stashing_changes");
      if (action === "worktree") {
        return phrase(WORKTREE_LABELS[operation] ?? "label.managing_worktrees");
      }
      return phrase("label.running_git_operation");
    }
    default:
      return undefined;
  }
}

function pullRequestPhrase(operation: string): DisplayPhrase {
  if (operation === "create") return phrase("label.creating_pull_request");
  if (operation === "checks") return phrase("label.checking_ci_status");
  if (operation === "ci_logs") return phrase("label.reading_failed_ci_logs");
  return phrase("label.fetching_pr_review_comments");
}
