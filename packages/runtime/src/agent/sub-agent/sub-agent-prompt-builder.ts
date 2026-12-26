/**
 * Builds the sub-agent's initial task message: the main agent's brief, parent
 * support-plane excerpts, reference file contents, and what "done" means for
 * the agent type. Structured (not prose) so small models get clear sections.
 */

import type { SubAgentConfig } from "./types.js";

/**
 * Section 4: Reference files — embedded within the budget, the rest listed.
 * Nothing from ctx_files is dropped silently (sub-agent-context-files.ts).
 */
function appendReferenceFiles(parts: string[], config: SubAgentConfig): void {
  if (config.contextFiles.length > 0) {
    parts.push("## REFERENCE FILES");
    parts.push(
      "[These files were current when you were spawned — use this content instead of re-reading the same paths.]"
    );
    parts.push("");

    for (const file of config.contextFiles) {
      const partial =
        file.embeddedLines !== undefined && file.totalLines !== undefined
          ? ` — lines 1-${file.embeddedLines} of ${file.totalLines}; read the rest with workspace_read offset=${file.embeddedLines + 1}`
          : "";
      parts.push(`### File: \`${file.path}\`${partial}`);
      parts.push("```");
      parts.push(file.content);
      parts.push("```");
      parts.push("");
    }
  }
  const listed = config.listedContextFiles ?? [];
  if (listed.length > 0) {
    parts.push("## FILES TO OPEN YOURSELF");
    for (const file of listed) {
      const why =
        file.reason === "binary"
          ? "binary — inspect it with a tool that understands its format"
          : file.reason === "budget"
            ? "not embedded (brief budget) — read it with workspace_read"
            : `could not be read${file.detail ? `: ${file.detail}` : ""}`;
      parts.push(`- \`${file.path}\` — ${why}`);
    }
    parts.push("");
  }
}

export function buildSubAgentInitialMessage(config: SubAgentConfig): string {
  const parts: string[] = [];

  // Section 0: a named agent's own instructions (`.mokun/agents/<name>.md`).
  if (config.definition) {
    parts.push(`## YOUR ROLE (${config.definition.name})`);
    parts.push(config.definition.prompt);
    parts.push("");
  }

  // Section 1: Task specification (most important)
  parts.push("## TASK");
  parts.push(config.goal);
  parts.push("");

  // Section 2: Parent support planes (repo map + workplan)
  if (config.parentBrief?.workplanExcerpt) {
    parts.push("## ACTIVE WORKPLAN (from parent)");
    parts.push(config.parentBrief.workplanExcerpt);
    parts.push("");
  }
  if (config.parentBrief?.repoContextExcerpt) {
    parts.push("## REPO CONTEXT (slice from parent map)");
    parts.push(config.parentBrief.repoContextExcerpt);
    parts.push("");
  }

  // Section 3: Conversation context (if available)
  if (config.parentHistorySummary) {
    parts.push("## PROJECT CONTEXT");
    parts.push("Summary of what has been done so far:");
    parts.push(config.parentHistorySummary);
    parts.push("");
  }

  appendReferenceFiles(parts, config);

  // Section 5: What done looks like
  parts.push("## DONE MEANS");
  if (config.agentType === "general") {
    parts.push("1. The task is implemented in the workspace and the narrowest relevant check ran.");
    parts.push(
      "2. Your final message reports the outcome, every file changed, the checks and their results, and anything left open."
    );
  } else {
    parts.push(
      "1. The question is answered (or the plan is complete) from evidence you inspected."
    );
    parts.push(
      "2. Your final message reports it with file paths and symbols — the workspace stays unchanged."
    );
  }

  return parts.join("\n");
}
