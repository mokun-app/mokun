/**
 * Git-specific tool result formatters.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { joinPhrases, linesOf } from "../../../tools/tool-result/result-phrase.js";

/** `[✓] {text}`: a tool's own line (or a default) behind the success mark. */
function checkLine(text: unknown, fallback: StepProseKey): DisplayPhrase {
  return phrase("result.git.line", { text: text ? asScalarString(text) : phrase(fallback) });
}

function formatGitStatus(parsed: Record<string, unknown>): DisplayPhrase {
  const counts: Array<[StepProseKey, string[] | undefined]> = [
    ["result.git.staged", parsed.staged as string[] | undefined],
    ["result.git.unstaged", parsed.unstaged as string[] | undefined],
    ["result.git.untracked", parsed.untracked as string[] | undefined]
  ];
  const parts = counts.flatMap(([key, paths]) =>
    paths?.length ? [phrase(key, { count: paths.length })] : []
  );
  return phrase("result.git.status", {
    branch: (parsed.currentBranch as string) || "main",
    parts: joinPhrases("ask.layout.list", parts)
  });
}

function formatGitLog(parsed: Record<string, unknown>): DisplayPhrase {
  const entries = parsed.entries as Array<{ message: string }> | undefined;
  if (!entries) return phrase("result.git.no_commits");
  const preview = entries
    .slice(0, 5)
    .map((e) => `  ${e.message}`)
    .join("\n");
  const styleHint = parsed.messageStyleHint as string | undefined;
  const more = entries.length > 5;
  return linesOf([
    more
      ? phrase("result.git.last_commits", { count: entries.length })
      : phrase("result.git.recent_commits"),
    textPhrase(preview),
    ...(more ? [phrase("result.git.and_more", { count: entries.length - 5 })] : []),
    ...(styleHint ? [phrase("result.git.style", { hint: styleHint })] : [])
  ]);
}

function formatGitPrReview(parsed: Record<string, unknown>): DisplayPhrase {
  if (
    typeof parsed.url === "string" &&
    parsed.commentCount === undefined &&
    parsed.title === undefined &&
    parsed.branch
  ) {
    return phrase("result.git.pr_opened", { url: parsed.url });
  }
  const checks = parsed.checks as { state?: string; failed?: number; total?: number } | undefined;
  if (checks?.state) {
    return phrase("result.git.ci", {
      state: checks.state,
      failed: checks.failed ?? 0,
      total: checks.total ?? 0
    });
  }
  if (parsed.pr === null) return phrase("result.git.no_pr");
  const count = parsed.commentCount as number | undefined;
  const title = parsed.title as string | undefined;
  if (title && count !== undefined) return phrase("result.git.pr_items", { title, count });
  return phrase("result.git.pr_loaded");
}

export function formatGitResult(action: string, parsed: Record<string, unknown>): DisplayPhrase {
  switch (action) {
    case "status":
      return formatGitStatus(parsed);

    case "diff": {
      const diff = parsed.diff as string | undefined;
      if (diff && diff !== "(no changes)") {
        const lines = diff.split("\n").filter((l) => l.startsWith("+") || l.startsWith("-")).length;
        return phrase("result.git.changed_lines", { count: lines });
      }
      return phrase("result.git.no_changes");
    }

    case "commit": {
      const series = parsed.commits as Array<{ hash: string; message: string }> | undefined;
      if (series?.length === 1) {
        const { message, hash } = series[0]!;
        return phrase("result.git.committed_hash", { message, hash: hash.slice(0, 7) });
      }
      if (series) return phrase("result.git.committed_series", { count: series.length });
      const message = String(parsed.message);
      const output = parsed.output as string | undefined;
      if (output && output.includes("branch")) {
        const hashMatch = output.match(/[0-9a-f]{7,40}/);
        return phrase("result.git.committed_hash", {
          message,
          hash: hashMatch?.[0]?.slice(0, 7) || ""
        });
      }
      return phrase("result.git.committed", { message });
    }

    case "add": {
      const staged = parsed.staged as string[] | undefined;
      return staged
        ? phrase("result.git.staged_paths", { count: staged.length })
        : phrase("result.git.changes_staged");
    }

    case "branch": {
      const branches = parsed.branches as Array<{ name: string; current: boolean }> | undefined;
      if (branches) {
        const current = branches.find((b) => b.current);
        const others = branches.filter((b) => !b.current).map((b) => b.name);
        return phrase("result.git.branches", {
          count: branches.length,
          current: current?.name || "?",
          others: others.length > 0 ? `+${others.length}` : ""
        });
      }
      return checkLine(parsed.message, "result.git.branch_done");
    }

    case "log":
      return formatGitLog(parsed);

    case "push":
      return checkLine(parsed.output, "result.git.push_done");

    case "worktree": {
      const worktrees = parsed.worktrees as Array<{ path: string; branch?: string }> | undefined;
      if (worktrees) return phrase("result.git.worktrees", { count: worktrees.length });
      return checkLine(parsed.message || parsed.action, "result.git.worktree_updated");
    }

    case "pr_review":
      return formatGitPrReview(parsed);

    default:
      return textPhrase(JSON.stringify(parsed));
  }
}
