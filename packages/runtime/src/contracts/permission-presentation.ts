/** The text of a permission dialog and the catalog phrases behind it. */

import type { DisplayPhrase } from "./presentation-types.js";
import type { DisplayLocale } from "../utils/display-locale.js";

/** The catalog phrases behind a permission dialog's runtime text (runtime-only, never on the wire). */
export interface PermissionPromptPhrases {
  reason?: DisplayPhrase;
  /** Why the call is asked although the approval mode would run it. */
  why?: DisplayPhrase;
  safetyWarning?: DisplayPhrase;
  /** The call's arguments as read-only form fields (`mcp-argument-fields.ts`). */
  fields?: PermissionFieldPhrases[];
  /** What the call does in one sentence per language (`mcp-tool-sentences.ts`). */
  sentences?: Partial<Record<DisplayLocale, string>>;
  /** The card's own text (`permission-card.ts`), re-rendered in each connection's language. */
  card?: PermissionCardPhrases;
}

/** What a remembered "always" answer covers; the client calls the channel of its kind. */
export type PermissionAlwaysKind = "path" | "rule" | "prefix" | "mcpTool" | "mode";

/**
 * How far a remembered command reaches: the project it was asked in, or every
 * project. `addAllowedCommands` takes it back with the choice.
 */
export type PermissionAlwaysScope = "project" | "global";

/** One remembered scope as the dialog shows it. */
export interface PermissionAlwaysOption {
  /**
   * The kind, or `program`: the second `prefix` choice, for every command of the
   * programs. `-everywhere` marks the choice whose `scope` is every project.
   */
  id: PermissionAlwaysKind | "program" | "prefix-everywhere" | "program-everywhere";
  kind: PermissionAlwaysKind;
  /** The whole choice in one line, for a client that lists the options flat. */
  label: string;
  /** Only a `prefix` choice: how far it reaches. */
  scope?: PermissionAlwaysScope;
  /** Heading of the choices that differ only in `scope`; they follow each other. */
  group?: string;
  /** The choice under its `group` heading. */
  shortLabel?: string;
  /** What choosing it does, for a tooltip. */
  help: string;
  /** The folder (`path`), the settings rule (`rule`), the approval mode to switch this chat to (`mode`) or the first name of `values`. */
  value: string;
  /** Every command prefix (`prefix`) or tool name (`mcpTool`) the choice saves. */
  values?: string[];
}

/**
 * The text of a permission dialog, owned by the runtime so every client reads
 * the same title, tool label, command preview and "always" scopes. Sent on
 * `pendingPermission.presentation` in the connection's UI language.
 */
export interface PermissionPresentation {
  title: string;
  /** "" when the card has nothing to say beside its title and preview. */
  subtitle: string;
  /** What will run (command, input, path); absent for a dry run's question. */
  preview?: string;
  /**
   * Why this is asked although the approval mode would run it, and what a yes
   * covers; absent when the title says it or the preview is that text already.
   */
  why?: string;
  /**
   * What a file-writing call would change: a unified diff in the format of a
   * tool row's `presentation.diff`, one block per file. Absent when it cannot
   * be told or the call is flagged.
   */
  diff?: string;
  /**
   * The call's arguments as a read-only form, for a tool whose preview is not
   * a command (an MCP tool): what the user is asked to let it send.
   */
  fields?: PermissionField[];
  /** What the call does in one sentence, in this language; absent when none was learned. */
  sentence?: string;
  /** The button text: what is allowed when only one thing can be, else "Always allow". */
  alwaysLabel: string;
  /** All scopes in one order (path, rule, prefix or MCP tool); empty when nothing may be remembered. */
  alwaysOptions: PermissionAlwaysOption[];
}

/** What the person can answer to a parked ask (`agent/permission/permission-ask-flags.ts`). */
export interface PermissionAskFlags {
  /** False: offer no Allow at all. */
  canAllow: boolean;
  /** The runtime refused the call outright; answering only dismisses the card. */
  refused: boolean;
  /** Safety-flagged (`safetyWarning` is set): deny is the emphasised answer. */
  flagged: boolean;
}

/** `pendingPermission.presentation` as the wire carries it. */
export type PermissionWirePresentation = PermissionPresentation & PermissionAskFlags;

/** One argument of a call as the approval dialog shows it: a form field, read-only. */
export interface PermissionField {
  label: string;
  /** "" for a group: the label heads the fields one level deeper. */
  value: string;
  /** The connector's own description of the field, for a tooltip. */
  hint?: string;
  /** Multi-line or long: shown as a block in a monospaced box. */
  block?: true;
  /** Nesting level; 0 for a top-level argument. */
  depth: number;
}

/** `PermissionField` as catalog phrases (runtime-only). */
export interface PermissionFieldPhrases {
  label: DisplayPhrase;
  value: DisplayPhrase;
  hint?: DisplayPhrase;
  block?: true;
  depth: number;
}

export interface PermissionAlwaysOptionPhrases {
  /** Set where it differs from `kind`. */
  id?: PermissionAlwaysOption["id"];
  kind: PermissionAlwaysKind;
  value: string;
  values?: string[];
  label: DisplayPhrase;
  help: DisplayPhrase;
  scope?: PermissionAlwaysScope;
  group?: DisplayPhrase;
  shortLabel?: DisplayPhrase;
}

/** `PermissionPresentation` as catalog phrases (runtime-only). */
export interface PermissionCardPhrases {
  title: DisplayPhrase;
  /** Absent when the tool has no phrase for its pending action. */
  subtitle?: DisplayPhrase;
  preview?: DisplayPhrase;
  why?: DisplayPhrase;
  fields?: PermissionFieldPhrases[];
  sentences?: Partial<Record<DisplayLocale, string>>;
  alwaysLabel: DisplayPhrase;
  alwaysOptions: PermissionAlwaysOptionPhrases[];
}
