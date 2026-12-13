/**
 * Control-audience injection plane (OpenCode-style).
 *
 * Harness steering is wrapped so the model can treat it as non-user input;
 * a per-submit canary tripwires remanifest into the answer channel. Remanifest
 * defense lives in steering-echo-policy — this module only tags injections.
 */

import { randomBytes } from "node:crypto";

export const SYSTEM_REMINDER_TAG = "system-reminder";
export const SYSTEM_REMINDER_OPEN = `<${SYSTEM_REMINDER_TAG}>`;
export const SYSTEM_REMINDER_CLOSE = `</${SYSTEM_REMINDER_TAG}>`;

const CANARY_PREFIX = "<!--mokun-cx:";
const CANARY_SUFFIX = "-->";

export function createControlCanary(): string {
  return `cx-${randomBytes(8).toString("hex")}`;
}

export function isControlInjectionWrapped(body: string): boolean {
  const trimmed = body.trim();
  return trimmed.startsWith(SYSTEM_REMINDER_OPEN) && trimmed.endsWith(SYSTEM_REMINDER_CLOSE);
}

/** Wrap harness steering for the model. Idempotent. */
export function wrapControlInjection(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return body;
  if (isControlInjectionWrapped(trimmed)) return trimmed;
  return `${SYSTEM_REMINDER_OPEN}\n${trimmed}\n${SYSTEM_REMINDER_CLOSE}`;
}

export function controlCanaryMarker(canary: string): string {
  return `${CANARY_PREFIX}${canary}${CANARY_SUFFIX}`;
}

/** Embed a submit-scoped canary inside a (possibly already wrapped) control block. */
export function plantControlCanary(body: string, canary: string): string {
  const marker = controlCanaryMarker(canary);
  if (!canary || body.includes(marker)) return body;
  if (body.includes(SYSTEM_REMINDER_OPEN)) {
    return body.replace(SYSTEM_REMINDER_OPEN, `${SYSTEM_REMINDER_OPEN}\n${marker}`);
  }
  return `${marker}\n${body}`;
}

// Built from the constants above, which hold no regex metacharacters.
const CONTROL_MARKUP_RE = new RegExp(
  `${SYSTEM_REMINDER_OPEN}|${SYSTEM_REMINDER_CLOSE}|${CANARY_PREFIX}[^>]*${CANARY_SUFFIX}`,
  "g"
);

/**
 * The control texts inside prepared injections, one per piece, without the
 * wrapper tags and canary markers {@link prepareControlInjection} adds around
 * them. Text outside any wrapper is a piece of its own.
 */
export function controlInjectionBodies(corpus: string): string[] {
  return corpus
    .split(CONTROL_MARKUP_RE)
    .map((piece) => piece.trim())
    .filter(Boolean);
}

export function textContainsControlCanary(
  text: string,
  canary: string | null | undefined
): boolean {
  if (!canary || !text) return false;
  if (text.includes(controlCanaryMarker(canary))) return true;
  // Models often strip HTML comments when remanifesting <system-reminder>
  // blocks; the bare canary id must still trip the wire.
  if (text.includes(`mokun-cx:${canary}`)) return true;
  return text.includes(canary);
}

export interface PrepareControlInjectionOptions {
  /**
   * Per-submit canary for ephemeral / run-control blocks. Omit for durable
   * history notices so byte-stable dedup and KV prefix stay intact.
   */
  canary?: string | null;
}

/** Wrap (+ optional canary) in one place — the only prepare path for control text. */
export function prepareControlInjection(
  body: string,
  options?: PrepareControlInjectionOptions
): string {
  let prepared = wrapControlInjection(body);
  const canary = options?.canary;
  if (canary) prepared = plantControlCanary(prepared, canary);
  return prepared;
}
