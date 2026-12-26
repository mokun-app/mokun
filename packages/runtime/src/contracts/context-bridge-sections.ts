/**
 * The user's own messages, verbatim and newest first, carry their constraints
 * and preferences across compaction in any language.
 */
export const USER_WORDS_SECTION = "User Words (verbatim)";

/** The bridge's own placeholders for a section without content; display digests drop them. */
export const BRIDGE_EMPTY_MARKER = "(none)";

export const BRIDGE_UNKNOWN_MARKER = "(unknown)";

/** Heading of the section that lists the identifiers a model summary dropped. */
export const FIDELITY_ANCHORS_SECTION = "Fidelity Anchors (deterministic)";

/** Sections whose items are identifiers rather than prose. */
export const RELEVANT_FILES_SECTION = "Relevant Files";

export const TOOL_RECEIPTS_SECTION = "Tool Receipts";

export const BRIDGE_SECTION_HEADINGS = [
  "Goal",
  "Constraints & Preferences",
  "Progress",
  "Done",
  "In Progress",
  "Blocked",
  "Key Decisions",
  "Next Steps",
  "Critical Context",
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION
] as const;
