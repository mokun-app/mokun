/**
 * Contract rule 9: a role or template token the staged CSS reads must have a value without a
 * design system. `var(--success)` with no `--success` in the defaults layer (and no fallback) is
 * guaranteed-invalid in the plain page: `color-mix(in oklab, var(--success), …)` computes to black.
 */

import { ROLE_NAMES } from "./design-pack-template-schema.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { DESIGN_SYSTEM_MARKER } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-system-marker.ts")
);

/** A switch token (and any value that reads the marker) is guaranteed-invalid without a system by design; rule 8 checks where it is declared. */
const SWITCH_TOKEN = /^--sw-[0-9a-f]{8}$/;

/** Tailwind's utility variables are guaranteed-invalid until a utility sets them (`--tw-shadow-color`). */
const TAILWIND_TOKEN = /^--tw-/;

/** `var(--x)` reads without a fallback, as property names. */
function bareReads(value) {
  const reads = [];
  for (const hit of value.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)) {
    if (hit[2] === ")") reads.push(hit[1]);
  }
  return reads;
}

/** Custom property names a script or an `@property` rule mentions: set by other means than a rule. */
export function mentionedTokens(texts) {
  const names = new Set();
  for (const text of texts) {
    for (const hit of text.matchAll(/(?<![\w-])--[A-Za-z_][\w-]*/g)) names.add(hit[0]);
  }
  return names;
}

/**
 * Findings (`9: <where> var(--x) ...`) for reads with no value. `entries` are the declarations of
 * the page's rules and style attributes (`{ selector, prop, value, group, root }`, as for rule 8);
 * `mentioned` are names a script or an `@property` rule declares by other means. A role must be
 * declared by a page rule (the defaults layer included) or by the rule that reads it; a private
 * token by any rule or attribute of the page.
 */
export function unsetReadFindings(entries, mentioned = new Set()) {
  const declared = new Set(mentioned);
  const atRoot = new Set();
  const inGroup = new Map();
  for (const { prop, group, root } of entries) {
    if (!prop.startsWith("--")) continue;
    declared.add(prop);
    if (root) atRoot.add(prop);
    if (!inGroup.has(group)) inGroup.set(group, new Set());
    inGroup.get(group).add(prop);
  }
  const findings = [];
  for (const { selector, prop, value, group } of entries) {
    if (SWITCH_TOKEN.test(prop) || value.includes(`var(${DESIGN_SYSTEM_MARKER})`)) continue;
    for (const read of new Set(bareReads(value))) {
      if (read === DESIGN_SYSTEM_MARKER || SWITCH_TOKEN.test(read) || TAILWIND_TOKEN.test(read))
        continue;
      const isRole = ROLE_NAMES.includes(read.slice(2));
      const ok = isRole ? atRoot.has(read) || inGroup.get(group)?.has(read) : declared.has(read);
      if (!ok) {
        findings.push(
          `9: ${selector} ${prop}: var(${read}) has no value without a design system (${isRole ? "no default in the defaults layer" : "declared nowhere"}, no fallback)`
        );
      }
    }
  }
  return findings;
}
