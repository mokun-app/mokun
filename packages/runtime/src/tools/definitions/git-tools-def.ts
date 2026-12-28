import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const GIT_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "git",
      description:
        "Git through one tool, action = status|diff|log|commit|push|pr_review. status, diff {file?, staged?}, log {maxCount?, file?} run in the sandbox without a prompt. commit {message, paths?} stages exactly `paths` and commits only them (stageAll:true stages everything; neither commits what is already staged); match the subject style of git log. commit {commits: [{message, paths}]} makes several in that order after one approval: a changed file goes into exactly one, a mistake in the list stops the call before the first commit, a failing commit ends the series. push {remote?, branch?, setUpstream?} pushes the current branch. commit, push and pr_review create run outside the sandbox after the user approves, with the user's git identity and sign-ins. pr_review (GitHub via gh, default = current branch PR): operation fetch_comments|checks|ci_logs, or create {title, body, base?, draft?} after pushing. Branches, stash, worktrees and staging without a commit go through the shell.",
      parameters: {
        type: "object" as const,
        properties: {
          action: {
            type: "string",
            enum: ["status", "diff", "log", "commit", "push", "pr_review"]
          },
          operation: {
            type: "string",
            enum: ["fetch_comments", "create", "checks", "ci_logs"]
          },
          file: { type: "string" },
          staged: { type: "boolean" },
          message: { type: "string" },
          paths: { type: "array", items: { type: "string" } },
          stageAll: { type: "boolean" },
          commits: {
            type: "array",
            items: {
              type: "object",
              properties: {
                message: { type: "string" },
                paths: { type: "array", items: { type: "string" } }
              },
              required: ["message", "paths"]
            }
          },
          authorName: { type: "string" },
          authorEmail: { type: "string" },
          maxCount: { type: "number" },
          remote: { type: "string" },
          branch: { type: "string" },
          setUpstream: { type: "boolean" },
          pr: { type: "string" },
          title: { type: "string" },
          body: { type: "string" },
          base: { type: "string" },
          draft: { type: "boolean" }
        },
        required: ["action"]
      }
    }
  }
];

export const GIT_TOOLS_DEF_ICONS = toolIcons({
  git: ["git"]
});
