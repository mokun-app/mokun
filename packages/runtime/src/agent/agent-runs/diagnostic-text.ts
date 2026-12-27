/**
 * The one place that words why an automation does not start: a preflight or
 * occurrence code plus its subject, in any catalog language
 * (`display-catalog/agent-diagnostics-<locale>.ts`). `code` and `subject` stay
 * on the wire beside the sentence; clients show the sentence and branch on the code.
 */

import { AGENT_DIAGNOSTIC_TEXT_DE } from "../../display-catalog/agent-diagnostics-de.js";
import { AGENT_DIAGNOSTIC_TEXT_EN } from "../../display-catalog/agent-diagnostics-en.js";
import { AGENT_DIAGNOSTIC_TEXT_ES } from "../../display-catalog/agent-diagnostics-es.js";
import { AGENT_DIAGNOSTIC_TEXT_FR } from "../../display-catalog/agent-diagnostics-fr.js";
import { AGENT_DIAGNOSTIC_TEXT_JA } from "../../display-catalog/agent-diagnostics-ja.js";
import { AGENT_DIAGNOSTIC_TEXT_ZH_HANS } from "../../display-catalog/agent-diagnostics-zh-hans.js";
import type {
  AgentDiagnosticCode,
  AgentDiagnosticWords,
  AgentRowStatus
} from "../../display-catalog/agent-diagnostic-text-types.js";
import { resolveDisplayLocale, type DisplayLocale } from "../../utils/display-locale.js";
import { SKIP_REASON_PAUSED } from "./run-policy.js";

const TEXT: { readonly [L in DisplayLocale]: AgentDiagnosticWords } = {
  en: AGENT_DIAGNOSTIC_TEXT_EN,
  de: AGENT_DIAGNOSTIC_TEXT_DE,
  es: AGENT_DIAGNOSTIC_TEXT_ES,
  fr: AGENT_DIAGNOSTIC_TEXT_FR,
  ja: AGENT_DIAGNOSTIC_TEXT_JA,
  "zh-Hans": AGENT_DIAGNOSTIC_TEXT_ZH_HANS
};

/**
 * Codes a phone reads in their short form, without the subject: it is a path or
 * a command line of this computer, or the way out exists only there.
 */
export const PHONE_SHORT_CODES: ReadonlySet<string> = new Set([
  "needs_trust",
  "folder_missing",
  "folder_unreadable",
  "script_not_granted"
]);

export const DIAGNOSTIC_CODES = Object.keys(
  AGENT_DIAGNOSTIC_TEXT_EN.problems
) as AgentDiagnosticCode[];

/** An absolute location, POSIX, home, drive or UNC, wherever it stands in the text. */
export const ABSOLUTE_PATH_START = /(?<![\w.])(?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/)(?=[^\s/])/u;

export const namesAbsolutePath = (text: string): boolean => ABSOLUTE_PATH_START.test(text);

/** A subject a phone reads: not one of the codes that stay home, and no location (a model file). */
export function phoneKeepsSubject(code: string, subject = ""): boolean {
  return !PHONE_SHORT_CODES.has(code) && !namesAbsolutePath(subject);
}

/** `;` before a known code ends a part: a folder's own `;` belongs to its subject. */
const REASON_PART = new RegExp(`;\\s*(?=(?:${DIAGNOSTIC_CODES.join("|")})(?::|;|\\s*$))`, "u");

/** `missed` / `missed:<cause>`: a slot that was neither made up nor run. */
const MISSED = "missed";
/** The key of a run whose answer could not be written, kept where the error itself is not sent. */
const DELIVERY_FAILED = "delivery_failed";

const isCode = (code: string): code is AgentDiagnosticCode =>
  Object.hasOwn(AGENT_DIAGNOSTIC_TEXT_EN.problems, code);

function fill(template: string, name: string, value: string): string {
  return template.replace(`{${name}}`, () => value);
}

/** What a phone calls this computer (the `host` of `/health`). */
const computerName = (): string => (process.platform === "darwin" ? "Mac" : "PC");

function sentence(code: string, subject: string, words: AgentDiagnosticWords): string {
  if (!isCode(code)) return words.unknown;
  const { text, short } = words.problems[code];
  return !subject && short !== undefined
    ? fill(short, "host", computerName())
    : fill(text, "subject", subject);
}

export interface DiagnosticSentences {
  text: string;
  /** The phone's form: no path or command, and no step the phone cannot take itself. */
  textShort: string;
}

export function diagnosticText(
  code: string,
  subject: string | undefined,
  locale?: unknown
): DiagnosticSentences {
  const words = TEXT[resolveDisplayLocale(locale)];
  const text = sentence(code, subject ?? "", words);
  return {
    text,
    textShort: phoneKeepsSubject(code, subject) ? text : sentence(code, "", words)
  };
}

export function statusLabel(status: AgentRowStatus, locale?: unknown): string {
  return TEXT[resolveDisplayLocale(locale)].status[status];
}

/** A ledger reason (`code:subject; code:subject`, or a bare code) as facts; undefined for other text. */
function reasonFacts(reason: string): Array<{ code: string; subject: string }> | undefined {
  const facts = reason.split(REASON_PART).map((part) => {
    const colon = part.indexOf(":");
    const code = (colon < 0 ? part : part.slice(0, colon)).trim();
    return { code, subject: colon < 0 ? "" : part.slice(colon + 1).trim() };
  });
  return facts.every((fact) => isCode(fact.code)) ? facts : undefined;
}

/** A `code:subject` list without the subjects a phone does not read. */
export function pathFreeReason(reason: string): string {
  if (reason.startsWith(`${MISSED}:`)) {
    return `${MISSED}:${pathFreeReason(reason.slice(MISSED.length + 1))}`;
  }
  return reason
    .split(REASON_PART)
    .map((part) => {
      const [code = "", ...subject] = part.split(":");
      return phoneKeepsSubject(code.trim(), subject.join(":")) ? part.trim() : code.trim();
    })
    .join("; ");
}

function joined(parts: readonly DiagnosticSentences[]): DiagnosticSentences {
  return {
    text: parts.map((part) => part.text).join(" "),
    textShort: parts.map((part) => part.textShort).join(" ")
  };
}

/** A bare machine code this build does not name: it is never shown raw. */
const MACHINE_CODE = /^[a-z0-9]+(?:_[a-z0-9]+)+(?::\S*)?$/u;

/**
 * A reason as sentences: known codes are worded, an unknown code reads
 * generically, any other text (a tool's own error) is kept and has no short form.
 */
export function reasonText(reason: string, locale?: unknown): Partial<DiagnosticSentences> {
  const facts = reasonFacts(reason);
  if (facts) return joined(facts.map((f) => diagnosticText(f.code, f.subject, locale)));
  return MACHINE_CODE.test(reason.trim()) ? diagnosticText(reason, "", locale) : { text: reason };
}

function skippedText(reason: string, locale: unknown): Partial<DiagnosticSentences> | undefined {
  const words = TEXT[resolveDisplayLocale(locale)];
  const same = (text: string) => ({ text, textShort: text });
  if (reason === MISSED) return same(words.skippedMissed);
  if (reason === "agent_busy") return same(words.skippedBusy);
  if (!reason.startsWith(`${MISSED}:`)) return undefined;
  const cause = reasonText(reason.slice(MISSED.length + 1), locale);
  const wrap = (text: string) => fill(words.missedBecause, "cause", text);
  return {
    ...(cause.text !== undefined ? { text: wrap(cause.text) } : {}),
    ...(cause.textShort !== undefined ? { textShort: wrap(cause.textShort) } : {})
  };
}

/** What a run row says about why it did not go well. */
export interface RunReasonFacts {
  problems?: ReadonlyArray<{ code: string; subject?: string }> | undefined;
  /** The ledger's `error` / the inbox's `reason`. */
  reason?: string | undefined;
  /** What a companion run keeps in place of its reason: codes without paths, never free text. */
  reasonKey?: string | undefined;
  deliveryError?: string | undefined;
}

/** The path-free form of a run's reason a later rewording can start from; undefined for free text. */
export function runReasonKey(run: RunReasonFacts): string | undefined {
  if (run.deliveryError !== undefined) return DELIVERY_FAILED;
  if (run.reason === undefined) return run.reasonKey;
  const cause = run.reason.startsWith(`${MISSED}:`)
    ? run.reason.slice(MISSED.length + 1)
    : run.reason;
  return run.reason === MISSED || reasonFacts(cause) ? pathFreeReason(run.reason) : undefined;
}

/** The sentence(s) of a run's problem; undefined when it has nothing to say. */
export function runReasonText(
  run: RunReasonFacts,
  locale?: unknown
): Partial<DiagnosticSentences> | undefined {
  if (run.problems && run.problems.length > 0) {
    return joined(run.problems.map((p) => diagnosticText(p.code, p.subject, locale)));
  }
  const words = TEXT[resolveDisplayLocale(locale)];
  if (run.deliveryError !== undefined) {
    return {
      text: fill(words.deliveryFailed, "detail", run.deliveryError),
      textShort: words.deliveryFailedShort
    };
  }
  const reason = run.reason ?? run.reasonKey;
  if (!reason || reason === SKIP_REASON_PAUSED) return undefined;
  if (reason === DELIVERY_FAILED) {
    return { text: words.deliveryFailedShort, textShort: words.deliveryFailedShort };
  }
  return skippedText(reason, locale) ?? reasonText(reason, locale);
}
