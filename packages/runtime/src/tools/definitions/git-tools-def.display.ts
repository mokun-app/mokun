import type { ToolDisplayMap } from "./tool-display-card.js";

// One card for every action; each action's result carries its own keys (`tools/git/git-tools.ts`, `git-commit.ts`, `git-pr-tools.ts`).
export const GIT_TOOLS_DEF_DISPLAY: ToolDisplayMap = {
  git: {
    kind: "fields",
    facts: [
      { keys: ["currentBranch", "branch"], label: "detail.branch" },
      { keys: ["remote"], label: "detail.target" },
      { keys: ["message"], label: "detail.commit" },
      { keys: ["title"], label: "detail.title" },
      { keys: ["url"], label: "detail.url" },
      { keys: ["checks.state", "state", "reviewDecision"], label: "detail.status" },
      { keys: ["checks.failed"], label: "detail.errors", format: "count" },
      { keys: ["commentCount"], label: "detail.count", format: "count" },
      { keys: ["changedFiles"], label: "detail.files", format: "count" },
      { keys: ["unstaged"], label: "detail.unstaged", format: "list" },
      { keys: ["untracked"], label: "detail.untracked", format: "list" },
      { keys: ["notCommitted", "leftOver"], label: "detail.not_committed", format: "list" },
      { keys: ["note"], label: "detail.note" }
    ],
    items: {
      keys: ["entries", "commits", "comments", "staged", "checks.failing", "runs"],
      title: ["message", "body", "name", "runId"],
      fields: [
        { key: "hash", label: "detail.commit" },
        { key: "author", label: "detail.name" },
        { key: "date", label: "detail.created" },
        { key: "createdAt", label: "detail.created" },
        { key: "url", label: "detail.url" },
        { key: "error", label: "detail.reason" }
      ]
    },
    text: ["diff", "output", "log"],
    outcome: [
      { keys: ["changedFiles"], phrase: "outcome.files" },
      { keys: ["entries"], phrase: "outcome.entries", format: "length" }
    ]
  }
};
