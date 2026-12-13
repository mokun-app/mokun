/** The localized words of one bundled agent template. */
export interface AgentTemplateWords {
  title: string;
  description: string;
  /** The agent's instructions, written to the model in the template's language. */
  instruction: string;
}

/** Every bundled template id: the catalog of one language must carry all of them. */
export type AgentTemplateId =
  | "morning-briefing"
  | "weekly-review"
  | "page-watcher"
  | "subscription-check"
  | "flashcards"
  | "overnight-research"
  | "disk-backup-check"
  | "invoice-sorter"
  | "scan-to-archive"
  | "voice-memo-tasks"
  | "error-screenshot"
  | "contract-deadlines"
  | "photo-renamer"
  | "textprofi"
  | "translator"
  | "meeting-notes"
  | "code-reviewer"
  | "reply-draft"
  | "reminder-summary";

export type AgentTemplateText = Readonly<Record<AgentTemplateId, AgentTemplateWords>>;
