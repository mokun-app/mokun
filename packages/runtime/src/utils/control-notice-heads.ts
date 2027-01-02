import { escapeRegExp } from "./literal-string.js";
import type { ControlSignalKind } from "../contracts/task-shape.js";

/**
 * The bracketed heads harness notices open with (`[AUTO VERIFY]`,
 * `[RECOVERY MODE: …]`, `[MOKUN_CHAT_PROJECT name=…]`). Foreign text that opens
 * one of these is defanged (`provenance/control-marker-neutralizer.ts`); any
 * other bracketed caps — an INI `[DEFAULT]`, a log `[ERROR]`, a `[TODO]` — is
 * the file's own text and stays byte-exact, so the model can still quote it in
 * an edit. `control-markers.inventory.test.ts` keeps this list equal to the
 * heads the runtime source writes at the start of a line.
 */
export const HARNESS_NOTICE_HEADS: readonly string[] = [
  "ATTACHMENT ERROR",
  "ATTACHMENT EVIDENCE",
  "ATTACHMENT_EVIDENCE",
  "AUTO VERIFY",
  "BACKGROUND SUB-AGENT FINISHED",
  "BEHAVIORAL BUG REPORT",
  "BLOCKED",
  "CHAT ARTIFACT WRITE LEDGER",
  "CHAT FOLDER",
  "CHAT STORAGE",
  "CURRENT DATE",
  "THINKING MODE",
  "MOKUN ARTIFACT ROUTING",
  "MOKUN COMPOSER COMMAND",
  "MOKUN TOOL RESULT FOLD",
  "MOKUN_CHAT_MODE",
  "MOKUN_CHAT_PROJECT",
  "MOKUN_CHAT_PROJECT_HISTORY",
  "MOKUN_CHAT_PROJECT_MANIFEST",
  "MOKUN_DESIGN_PROJECT",
  "MOKUN_TOOL_VISION",
  "COMMIT MESSAGE",
  "CONTEXT BRIDGE TURN",
  "CONTEXT BUDGET",
  "DESIGN QUICK EDIT",
  "DESIGN SYSTEM",
  "DIAGNOSTICS",
  "DIAGNOSTICS DELTA",
  "DOC_CONTEXT",
  "EMAIL DRAFTS",
  "FILE ACQUISITION PLAYBOOK",
  "FOLDER INDEX",
  "GUIDANCE",
  "INPUT MID-RUN",
  "MCP",
  "OCR",
  "PAGE CHECK",
  "PARALLEL SESSION",
  "PLAN MODE",
  "PLAN STEPS",
  "POLICY STEER",
  "PROJECT CONTRACTS",
  "PROJECT HOOK",
  "PROJECT HOOK BLOCKED CONTINUATION",
  "PROJECT HOOK CONTEXT",
  "PROJECT MAP GUIDANCE",
  "RECOVERY MODE",
  "RENDER CHECK",
  "REPAIR HINT",
  "REPAIR ROLLBACK",
  "REPAIR ROLLBACK FAILED",
  "REPAIR ROLLBACK OFF",
  "REPAIR STALL",
  "RESEARCH MODE",
  "SESSION TITLE",
  "SKILL ARGUMENTS",
  "STEER",
  "STRUCTURED TOOL MODE",
  "TALK MODE",
  "TASK TRACKER",
  "TOOL CONTEXT",
  "TOOL OUTCOME",
  "TOOL_CALLS",
  "TURN CONTROL CONTEXT",
  "TURN EFFICIENCY",
  "USER",
  "USER COMMIT",
  "USER INPUT MID-RUN",
  "WARNING",
  "WEB COLLECTION MODE",
  "WORKING FOLDER",
  "WORKPLAN",
  "WORKSPACE FACTS",
  "WORKSPACE OCCUPANCY",
  "WORKSPACE WRITE LEDGER",
  "WRITE STRUCTURE"
];

/**
 * Heads the harness never writes but a model reads as system authority from
 * other harnesses and its training data — `[SYSTEM: …]`, `[SYSTEM WARNING]` —
 * so a forgery's first choice; defanged with any trailing caps words.
 */
const FOREIGN_AUTHORITY_HEAD = "SYSTEM(?: [A-Z0-9_-]+)*";

/** What may follow a head: a closing bracket, a colon, a dash or an attribute. */
const NOTICE_HEAD_END = "(?=[\\]:]| [—→–-] | [a-z]+=)";

/** Regex source matching one known head (after its `[`). */
export const NOTICE_HEAD_PATTERN = `(?:${[...HARNESS_NOTICE_HEADS]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|")}|${FOREIGN_AUTHORITY_HEAD})${NOTICE_HEAD_END}`;

/** What the control plane does with a head beyond defanging it. */
export interface NoticeHeadTraits {
  /** Arbitration family when the head opens a run control that declares no `family`. */
  signal?: ControlSignalKind;
  /** Tail order: 2 changes every turn, 1 per submit — both sit after the stable blocks. */
  volatility?: 1 | 2;
  /** Derived context (map, contracts, ledgers) rather than steering. */
  context?: true;
  /**
   * Names this one chat or its day. It ends the system messages a conversation opens with,
   * so what stands before it is the same in every chat and a server can resume
   * there.
   */
  perChat?: true;
  /** Part of the baseline corpus an answer is compared with for steering echo. */
  echo?: true;
}

/** Every key is a `HARNESS_NOTICE_HEADS` entry; heads without a row have no traits. */
export const NOTICE_HEAD_TRAITS: Readonly<Record<string, NoticeHeadTraits>> = {
  "AUTO VERIFY": { signal: "verification_follow_up", echo: true },
  "BEHAVIORAL BUG REPORT": { signal: "recovery", context: true },
  "CHAT ARTIFACT WRITE LEDGER": { context: true },
  "CHAT FOLDER": { context: true, perChat: true },
  "CHAT STORAGE": { context: true, perChat: true },
  "CURRENT DATE": { context: true, perChat: true },
  "CONTEXT BUDGET": { volatility: 2, echo: true },
  "DESIGN QUICK EDIT": { context: true },
  "EMAIL DRAFTS": { context: true, perChat: true },
  "POLICY STEER": { signal: "recovery" },
  "PROJECT CONTRACTS": { context: true },
  "PROJECT MAP GUIDANCE": { context: true },
  "RECOVERY MODE": { echo: true },
  "RESEARCH MODE": { volatility: 1 },
  STEER: { signal: "recovery" },
  "TASK TRACKER": { signal: "task_follow_up", volatility: 2 },
  "TOOL CONTEXT": { volatility: 1, context: true, echo: true },
  "TURN EFFICIENCY": { signal: "optimization_nudge" },
  "WEB COLLECTION MODE": { signal: "recovery", echo: true },
  WORKPLAN: { volatility: 1, context: true },
  "WORKSPACE FACTS": { context: true, perChat: true },
  "WORKSPACE OCCUPANCY": { context: true },
  "WORKSPACE WRITE LEDGER": { context: true }
};

const TRAIT_HEADS_LONGEST_FIRST = Object.keys(NOTICE_HEAD_TRAITS).sort(
  (a, b) => b.length - a.length
);

/** Traits of the head a block opens with (`[WORKPLAN — …]`, `[TOOL CONTEXT]`), if it has any. */
export function noticeTraitsOf(text: string): NoticeHeadTraits | undefined {
  if (!text.startsWith("[")) return undefined;
  for (const head of TRAIT_HEADS_LONGEST_FIRST) {
    if (text.startsWith(head, 1) && !/[A-Z0-9_]/.test(text[head.length + 1] ?? "")) {
      return NOTICE_HEAD_TRAITS[head];
    }
  }
  return undefined;
}
