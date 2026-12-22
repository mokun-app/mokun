/**
 * The head of the chat-mode workspace summary — the sentinel lines that switch
 * the system prompt, mode reminder, and tool surface to chat, plus what the
 * model is told about the chat's storage. One builder for the product (the
 * CLI's `buildChatWorkspaceSummary` adds documents and excerpts after it) and
 * for the live eval's chat surface, so the two cannot drift apart.
 *
 * Storage facts are physical (`chat-session-layout.ts`): the chat folder is where
 * tools work unless a working folder is attached, so the paths named here work
 * verbatim in workspace tools and the shell alike.
 */

import {
  designProjectSummaryLine,
  isDesignOutputType,
  type DesignOutputType,
  type DesignProjectFact
} from "../design/design-project.js";
import { trimTrailing } from "../utils/char-trim.js";

/**
 * Structural marker of a Design tab project and its declared output type. The
 * chat tool surface reads it (`chat-tool-surface.ts`) — like the chat-mode and
 * project-history sentinels, a runtime-written fact, never user text.
 */
export function designProjectSentinel(outputType: DesignOutputType): string {
  return `[MOKUN_DESIGN_PROJECT output="${outputType}"]`;
}

/** The output type a chat summary declares, or null for a non-design chat. */
export function designOutputTypeFromSummary(summary: string): DesignOutputType | null {
  const match = /^\[MOKUN_DESIGN_PROJECT output="([a-z0-9_]+)"\]$/m.exec(summary);
  return match && isDesignOutputType(match[1]) ? match[1] : null;
}

export interface ChatWorkspaceSummaryHead {
  projectName: string;
  projectSummary?: string;
  /** The chat session root — where tools work unless a working folder is attached. */
  sessionRoot: string;
  /** The project library (promoted artifacts), absolute. */
  libraryRoot?: string;
  /** Top-level entries of the project library. */
  libraryEntries?: ReadonlyArray<string>;
  /** What this chat kept in the project library: the chat path it used (`artifacts/…`) and the file's absolute place now. */
  keptFiles?: ReadonlyArray<{ from: string; abs: string }>;
  memoryEnabled: boolean;
  /** The project folder holds a manifest — the fact `update_project_instructions` and `save_project_document` need. */
  hasProjectManifest?: boolean;
  linkedProjectNames?: ReadonlyArray<string>;
  /** Set for Design tab projects (`design/design-project.ts`). */
  design?: DesignProjectFact | null;
}

const MAX_LISTED_ENTRIES = 20;

export function chatWorkspaceSummaryHead(input: ChatWorkspaceSummaryHead): string[] {
  const linked = input.linkedProjectNames ?? [];
  const library =
    input.libraryRoot === undefined ? undefined : trimTrailing(input.libraryRoot, "\\/");
  const libraryEntries = input.libraryEntries ?? [];
  const keptFiles = input.keptFiles ?? [];
  return [
    "[MOKUN_CHAT_MODE]",
    `[MOKUN_CHAT_PROJECT name="${input.projectName.replace(/"/g, "'")}"]`,
    input.projectSummary
      ? `Project purpose: ${input.projectSummary}`
      : "Project purpose: General chat.",
    ...(input.design
      ? [designProjectSummaryLine(input.design), designProjectSentinel(input.design.outputType)]
      : []),
    `Chat folder: ${input.sessionRoot} — where tools work unless a working folder is attached. ` +
      "artifacts/ holds this chat's deliverables; uploads/ holds the files the user attached in this chat.",
    ...(library && libraryEntries.length > 0
      ? [
          `Project library (artifacts the user kept in the project; every chat of the project may edit them in place by these absolute paths): ${library}/`,
          ...libraryEntries.slice(0, MAX_LISTED_ENTRIES).map((entry) => `- ${library}/${entry}/`)
        ]
      : []),
    ...(keptFiles.length > 0
      ? [
          "Kept in the project by this chat (it moved there; the path this chat used still leads to it):",
          ...keptFiles.slice(0, MAX_LISTED_ENTRIES).map((file) => `- ${file.from} → ${file.abs}`)
        ]
      : []),
    input.memoryEnabled ? "Memory: on." : "Memory: off.",
    ...(input.hasProjectManifest ? ["[MOKUN_CHAT_PROJECT_MANIFEST]"] : []),
    ...(input.memoryEnabled ? ["[MOKUN_CHAT_PROJECT_HISTORY]"] : []),
    ...(input.memoryEnabled && linked.length > 0
      ? [`Linked project memories (read-only): ${linked.join(", ")}.`]
      : [])
  ];
}
