/**
 * The value functions of a `roles.json` mapping (`on`, `system`, `fade`), expanded wherever they
 * stand in a value, and the system switch they compile to (see "The system switch" in
 * `packages/runtime/design-pack/README.md`).
 *
 * A design system declares `--design-system` with an empty value, a template page declares it as
 * `initial` (guaranteed-invalid). `--sw-<hash>: var(--design-system) <with>` is therefore valid only
 * with a system, and `var(--sw-<hash>, <without>)` reads <with> then, <without> otherwise. The token
 * is declared next to the rule (or style attribute) that reads it, so it resolves against the roles
 * of that element, section themes included.
 */

import { createHash } from "node:crypto";

import { findColorLiterals, withAlpha } from "./design-pack-color.mjs";
import { COLOR_ROLES } from "./design-pack-template-schema.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { contrastOn } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-on-roles.ts")
);
const { DESIGN_SYSTEM_MARKER } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-system-marker.ts")
);
const { findTop, splitTopLevel } = await loadRuntimeSource(
  () => import("../packages/runtime/src/utils/css-rules.ts")
);

/** The custom property a generated switch token carries: `--sw-` and eight hex digits of its pair. */
export const SWITCH_TOKEN = /--sw-[0-9a-f]{8}(?![\w-])/;

/** Properties whose mapping value is a number, not a color (`"opacity": "system(1, .6)"`). */
export const NUMERIC_PROPERTIES = new Set(["opacity"]);

/**
 * The share of the primary ink a fade keeps from which on it reads as the system's secondary
 * text (`--fg-2`) instead of its caption tier (`--muted`): halfway between the two tiers' own
 * equivalent alpha on the page ground (OKLab lightness of the role between `--bg` and `--fg`),
 * medians over the 74 pack systems.
 * @provenance measured
 */
export const SECONDARY_TIER_ALPHA = 0.7;

const CALL = /(?<![\w-])(on|system|fade)\(/g;
const NUMBER = /^(?:\d*\.?\d+)$/;
const STAND_IN = "var(--bg)";
const ROLE_REFERENCE = /^var\(\s*--([\w-]+)\s*\)$/;

/** The role a text names, `fg` or `var(--fg)`; null for anything else. */
const roleOf = (text) => {
  const name = COLOR_ROLES.includes(text) ? text : ROLE_REFERENCE.exec(text)?.[1];
  return name && COLOR_ROLES.includes(name) ? name : null;
};

/** `58%` or `.58` or `0.58` as a share in 0..1; null for anything else. */
function parseAlpha(text) {
  const m = /^(\d*\.?\d+)(%?)$/.exec(text.trim());
  if (!m) return null;
  const alpha = Number.parseFloat(m[1]) / (m[2] ? 100 : 1);
  return alpha >= 0 && alpha <= 1 ? alpha : null;
}

/** What a fade of `x` reads with a system: the secondary text tier of the ground, or the ink itself. */
function tierOf(x, ink, alpha) {
  const role = roleOf(ink);
  const pick =
    role === "fg"
      ? alpha >= SECONDARY_TIER_ALPHA
        ? "fg-2"
        : "muted"
      : role === "fg-2" || role === "meta"
        ? "muted"
        : role;
  return { ...x, expr: pick ? `var(--${pick})` : x.expr, switches: x.switches };
}

/** The pair compiled to the toggle pattern: `var(--sw-<hash>, <without>)` and the token to declare. */
function toggle(withSystem, without) {
  const hash = createHash("sha1").update(`${withSystem.expr}\0${without.expr}`).digest("hex");
  const name = `--sw-${hash.slice(0, 8)}`;
  return {
    expr: `var(${name}, ${without.expr})`,
    plain: without.plain ?? without.expr,
    role: null,
    defaultRole: without.defaultRole ?? null,
    reads: [...withSystem.reads, ...without.reads],
    switches: [
      ...withSystem.switches,
      ...without.switches,
      { name, value: `var(${DESIGN_SYSTEM_MARKER}) ${withSystem.expr}` }
    ]
  };
}

function evaluate(name, args, kind, where) {
  const call = `${where}: ${name}()`;
  if (name === "system") {
    if (args.length !== 2) throw new Error(`${call} takes (<with a system>, <without>)`);
    return toggle(compile(args[0], kind, where), compile(args[1], kind, where));
  }
  if (kind !== "color") throw new Error(`${call} is a color function, this value is a number`);
  if (name === "on") {
    if (args.length !== 1) throw new Error(`${call} takes one color`);
    const x = compile(args[0], "color", where);
    return {
      expr: contrastOn(x.expr),
      plain: null,
      role: null,
      defaultRole: null,
      reads: x.reads,
      switches: x.switches
    };
  }
  const alpha = args[1] === undefined ? null : parseAlpha(args[1]);
  if (args.length < 2 || args.length > 3 || alpha === null || (args[2] && args[2] !== "opacity")) {
    throw new Error(`${call} takes (<color>, <alpha>[, opacity])`);
  }
  const x = compile(args[0], "color", where);
  const plain = args[2] ? x.expr : withAlpha(x.expr, Math.round(alpha * 1000) / 1000);
  return toggle(tierOf(x, args[0].trim(), alpha), { ...x, expr: plain });
}

/**
 * A mapping value that is neither a role nor a call: balanced, no literal colors, and every
 * `var()` it reads is a role or a template-private token. Returns the private tokens it reads (the
 * stager checks the page declares them: `assertTokensDeclared`).
 */
function assertExpression(text, where) {
  const refs = [...text.matchAll(/var\(\s*--([\w-]+)\s*[,)]/g)].map((m) => m[1]);
  const bad =
    /[;{}]/.test(text) || (text.match(/\(/g) ?? []).length !== (text.match(/\)/g) ?? []).length;
  if (refs.length === 0 || bad || findColorLiterals(text).length > 0) {
    throw new Error(`${where}: "${text}" is not a role or an expression over var(--role)`);
  }
  return [...new Set(refs.filter((ref) => !COLOR_ROLES.includes(ref)).map((ref) => `--${ref}`))];
}

/**
 * Compile a mapping value (`kind` "color" or "number") to `{ expr, plain, role, defaultRole, switches }`:
 * `expr` is the CSS to write, `plain` what it reads without a system when the value is exactly one
 * `system()` (or a number), `role` the role name when the value is exactly one, `defaultRole`
 * the role whose default is the literal this value replaces (a role, `fade(<role>, …)`,
 * `system(…, <role>)`), and `switches` the tokens (`{ name, value }`) the expression reads, to be
 * declared where it is used. Functions expand anywhere in the value, innermost first.
 */
export function compile(text, kind, where) {
  const src = String(text).trim();
  const role = kind === "color" && COLOR_ROLES.includes(src) ? src : null;
  const base = { where, reads: [], switches: [] };
  if (role) return { ...base, expr: `var(--${role})`, plain: null, role, defaultRole: role };
  const reference = kind === "color" ? roleOf(src) : null;
  if (reference) {
    return { ...base, expr: src, plain: null, role: null, defaultRole: reference };
  }
  if (kind === "number" && NUMBER.test(src)) {
    return { ...base, expr: src, plain: src, role: null, defaultRole: null };
  }
  const switches = [];
  const reads = [];
  let plain = "";
  let expr = "";
  let last = 0;
  let sole = null;
  const calls = new RegExp(CALL);
  for (let hit = calls.exec(src); hit; hit = calls.exec(src)) {
    const open = hit.index + hit[0].length - 1;
    const close = findTop(src, open + 1, src.length, ")");
    if (close >= src.length) throw new Error(`${where}: unbalanced ${hit[1]}( in "${src}"`);
    sole = evaluate(hit[1], splitTopLevel(src.slice(open + 1, close)), kind, where);
    switches.push(...sole.switches);
    reads.push(...sole.reads);
    plain += src.slice(last, hit.index) + STAND_IN;
    expr += src.slice(last, hit.index) + sole.expr;
    last = close + 1;
    calls.lastIndex = last;
  }
  plain += src.slice(last);
  expr += src.slice(last);
  const whole = sole !== null && plain.trim() === STAND_IN;
  if (kind === "number") {
    if (!whole) throw new Error(`${where}: "${src}" is not a number or system(<number>, <number>)`);
  } else {
    reads.push(...assertExpression(plain, where));
  }
  return {
    where,
    reads: [...new Set(reads)],
    expr,
    plain: whole ? sole.plain : null,
    role: null,
    defaultRole: whole ? sole.defaultRole : null,
    switches
  };
}

/** The mapping functions still standing in a CSS value (outside strings, `url()` and comments). */
export function leftoverFunctions(value) {
  const found = [];
  const bare = value
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/url\([^)]*\)/gi, "url()");
  for (const hit of bare.matchAll(CALL)) found.push(`${hit[1]}()`);
  return found;
}

const brief = (text) => (text.length > 70 ? `${text.slice(0, 67)}...` : text).replace(/\s+/g, " ");

function parenDepth(value) {
  const bare = value
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  let depth = 0;
  for (const c of bare) {
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (depth < 0) return depth;
  }
  return depth;
}

/**
 * Contract findings (`8: <where> <what>`) for what the rewrite must leave valid. `entries` are
 * `{ selector, prop, value, group, root }` for every declaration of the page's rules and style
 * attributes: `group` is the rule or attribute a declaration belongs to, `root` whether it sits in
 * a rule of the page itself (a switch token declared there reaches every element). A value may not
 * keep a mapping function (`on(`, `system(`, `fade(`) or unbalanced parentheses, and a switch
 * token it reads has to be declared in the same rule or attribute, or at the root.
 */
export function valueFindings(entries) {
  const declared = new Map();
  const rootDeclared = new Set();
  for (const { prop, group, root } of entries) {
    if (!prop.startsWith("--")) continue;
    if (!declared.has(group)) declared.set(group, new Set());
    declared.get(group).add(prop);
    if (root) rootDeclared.add(prop);
  }
  const findings = [];
  for (const { selector, prop, value, group } of entries) {
    const where = `${selector} ${prop}: ${brief(value)}`;
    for (const fn of leftoverFunctions(value))
      findings.push(`8: ${where} (${fn} was not expanded)`);
    if (parenDepth(value) !== 0) findings.push(`8: ${where} (unbalanced parentheses)`);
    for (const read of value.matchAll(/var\(\s*(--sw-[0-9a-f]{8})(?![\w-])/g)) {
      if (!declared.get(group)?.has(read[1]) && !rootDeclared.has(read[1])) {
        findings.push(`8: ${where} (${read[1]} is not declared in this rule)`);
      }
    }
  }
  return findings;
}
