/**
 * Where a color literal means something else than its `colors` entry: the ink on a card painted
 * with a role. `roles.json` gives one literal one role, but the same ink sits on paper and on an
 * accent or status card, and only the card's own on-role (`--warn-on`) is readable on it in every
 * design system. Two ways to say so:
 *
 * - `contexts` (`readContexts` in `design-pack-roles-file.mjs`): mappings for the rules whose
 *   selector is the key, ahead of `colors`;
 * - the structural default: a rule that paints its background with a ground role (accent,
 *   status) and its text with a color literal or a template token that holds one takes the
 *   ground's on-role for the text; the on-role's default is that literal, so the page without a
 *   system looks as before.
 *
 * A context key is also matched against the page's markup: it applies to the `style=""` and SVG
 * presentation attributes of every element it selects (`attributeContexts`), which have no rule of
 * their own. `.pill[style*="background:var(--ink)"]` picks the pills painted with that token.
 *
 * Only a plain role counts as a ground: an expression such as a tint of the accent has no
 * on-role (its lightness is the template's), `contexts` maps that ink with `on(<expression>)`.
 */

import { paintedColors } from "./design-pack-color.mjs";
import { isDefaultsLayer, isPageRule, parseCss, styleRules } from "./design-pack-css.mjs";
import { styleAttributes } from "./design-pack-page-scan.mjs";
import { ROLE_NAMES } from "./design-pack-template-schema.mjs";
import { elementsByStart, matchesSelector, selectorKey } from "./design-pack-selector-match.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { contrastOn, ON_ROLE_OF_GROUND } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-on-roles.ts")
);

const VAR_ONLY = /^var\(\s*(--[\w-]+)\s*\)$/;

/** The single opaque color literal a value is, as its base text; null for anything else. */
function literalBase(value) {
  const found = paintedColors("color", value);
  const [lit] = found;
  return found.length === 1 &&
    lit.text === value.trim() &&
    lit.color.alpha === 1 &&
    !lit.color.alphaVar
    ? lit.color.base
    : null;
}

/**
 * The color literal each template token of the root rules holds, by name (`--ink` → `#0a0a0a`), read
 * through `var()` aliases. Tokens that hold anything else (an expression, several values) are absent.
 */
export function privateColorTable(sources, page) {
  const direct = new Map();
  const aliases = new Map();
  for (const source of sources.filter((s) => !s.chrome)) {
    styleRules(parseCss(source.text), (block, ancestors) => {
      if (ancestors.length > 0 || !isPageRule(block, ancestors, page)) return;
      for (const item of block.items) {
        if (item.kind !== "declaration" || !item.name.startsWith("--")) continue;
        const value = source.text.slice(item.valueStart, item.valueEnd);
        const alias = VAR_ONLY.exec(value.trim())?.[1];
        const base = alias ? null : literalBase(value);
        if (alias) aliases.set(item.name, alias);
        else if (base) direct.set(item.name, base);
        else direct.delete(item.name);
      }
    });
  }
  const table = new Map(direct);
  for (const name of aliases.keys()) {
    let target = name;
    for (let hops = 0; aliases.has(target) && hops < 8; hops++) target = aliases.get(target);
    if (direct.has(target)) table.set(name, direct.get(target));
  }
  return table;
}

/** The literal a text value stands for: itself, or the color a template token holds. */
export function inkBase(value, state) {
  const alias = VAR_ONLY.exec(value.trim())?.[1];
  return alias ? (state.privateColors.get(alias) ?? null) : literalBase(value);
}

/** The context of a rule (`{ colors, vars, decls }`) with the key it was found by, or null. */
export function ruleContext(state, block) {
  const key = selectorKey(block.prelude);
  const entry = state.roles.contexts.get(key);
  if (!entry) return null;
  state.contextsUsed.add(key);
  return { key, entry };
}

/** One context from the contexts that select an element: the first key to map a `from` (or declare a property) wins, each mapping remembers its key. */
function mergeContexts(hits) {
  const entry = {
    colors: new Map(),
    vars: new Map(),
    decls: new Map(),
    styleDecls: new Map()
  };
  for (const [key, source] of hits) {
    for (const table of ["colors", "vars", "decls", "styleDecls"]) {
      for (const [from, value] of source[table]) {
        if (!entry[table].has(from)) entry[table].set(from, { ...value, owner: key });
      }
    }
  }
  return { key: hits[0][0], entry };
}

/**
 * The context of each tag that carries style attributes and is selected by a context key:
 * `{ byTag: Map<tag.start, context>, keys: Set<key> }` (keys that selected such an element).
 */
export function attributeContexts(html, tags, contexts) {
  const byTag = new Map();
  const keys = new Set();
  if (contexts.size === 0) return { byTag, keys };
  const elements = elementsByStart(html);
  for (const tag of tags) {
    const element = elements.get(tag.start);
    if (tag.chrome || !element || styleAttributes(tag).length === 0) continue;
    const hits = [...contexts].filter(([, entry]) => matchesSelector(element, entry.selector));
    if (hits.length === 0) continue;
    for (const [key] of hits) keys.add(key);
    byTag.set(tag.start, mergeContexts(hits));
  }
  return { byTag, keys };
}

/** The `colors` lookup of a rule with a context: the context's mappings first, each hit noted. */
export function contextualColors(state, context) {
  return {
    get(key) {
      const hit = context.entry.colors.get(key);
      if (hit) state.contextsUsed.add(`${hit.owner ?? context.key}\0${key}`);
      return hit ?? state.roles.colors.get(key);
    }
  };
}

/** An on-role used for a token that holds no literal defaults to the contrast pick of its ground. */
export function pickDefault(state, role) {
  if (Object.values(ON_ROLE_OF_GROUND).includes(role)) state.pickDefaults.add(role);
}

/** The ground role a rule paints its background with, or null. */
function groundOf(declarations, state) {
  for (const { name, value } of declarations) {
    if (!/^background(?:-color)?$/i.test(name)) continue;
    const base = inkBase(value, state);
    const role = base && state.roles.colors.get(base)?.role;
    if (role && role in ON_ROLE_OF_GROUND) return role;
  }
  return null;
}

/**
 * The text of a rule that sits on a ground role: `{ declaration, role, base }` where `role` is the
 * ground's on-role and `base` the literal the text had; null when the rule has no such pair or
 * its context already says what the text is.
 */
export function structuralInk(declarations, state, context) {
  const ground = groundOf(declarations, state);
  const text = declarations.find((x) => x.name.toLowerCase() === "color" && !x.done);
  if (!ground || !text) return null;
  const base = inkBase(text.value, state);
  const key = VAR_ONLY.exec(text.value.trim())?.[1];
  if (!base || (key && context?.entry.vars.has(key)) || context?.entry.colors.has(base)) {
    return null;
  }
  return { declaration: text, role: ON_ROLE_OF_GROUND[ground], base };
}

/** The `@layer defaults` declarations of the on-roles whose default is the contrast pick. */
export function pickDefaults(state) {
  return [...state.pickDefaults]
    .filter((role) => !state.base.has(role) && !state.orphans.has(role))
    .sort()
    .map((role) => `--${role}: ${contrastOn(`var(--${role.replace(/-on$/, "")})`)}`);
}

/** Throws when a context names a selector or a key no rule of the page has. */
export function assertContextsUsed(state, sources, page) {
  const known = new Set(state.attributeKeys);
  for (const source of sources.filter((s) => !s.chrome)) {
    styleRules(parseCss(source.text), (block, ancestors) => {
      if (!ancestors.some(isDefaultsLayer) && !isPageRule(block, ancestors, page)) {
        known.add(selectorKey(block.prelude));
      }
    });
  }
  const missing = [];
  for (const [key, entry] of state.roles.contexts) {
    if (!known.has(key)) {
      missing.push(
        `contexts["${key}"]: no rule with that selector, and no element with style attributes matches it (a page rule takes colors)`
      );
      continue;
    }
    for (const from of entry.colors.keys()) {
      if (!state.contextsUsed.has(`${key}\0${from}`))
        missing.push(`contexts["${key}"]["${from}"]: not in that rule or its elements`);
    }
    for (const from of entry.vars.keys()) {
      if (!state.contextsUsed.has(`${key}\0${from}`)) {
        const hint = ROLE_NAMES.includes(from.slice(2))
          ? ` (${from} is a role: a key matches the reads the page's source has, so key the literal or the template token that becomes the role)`
          : "";
        missing.push(
          `contexts["${key}"]["var(${from})"]: not read in that rule or its elements${hint}`
        );
      }
    }
    for (const prop of entry.decls.keys()) {
      if (!state.contextsUsed.has(`${key}\0${prop}`))
        missing.push(
          `contexts["${key}"]["${prop}"]: no rule with that selector takes it (an element's style attribute is "style:${prop}")`
        );
    }
    for (const prop of entry.styleDecls.keys()) {
      if (!state.contextsUsed.has(`${key}\0style:${prop}`))
        missing.push(
          `contexts["${key}"]["style:${prop}"]: no element it selects has a style attribute to take it`
        );
    }
  }
  if (missing.length > 0) throw new Error(`${state.name}: ${missing.join("; ")}`);
}

/** The selectors of the page's rules that declare `prop` (not the root's: those only inherit). */
export function rulesSetting(sources, page, prop) {
  const found = [];
  for (const source of sources.filter((s) => !s.chrome)) {
    styleRules(parseCss(source.text), (block, ancestors) => {
      if (ancestors.some(isDefaultsLayer) || isPageRule(block, ancestors, page)) return;
      if (
        block.items.some((item) => item.kind === "declaration" && item.name.toLowerCase() === prop)
      ) {
        found.push(block.prelude);
      }
    });
  }
  return found;
}

/** The custom properties the page declares in its rules and style attributes. */
function declaredTokens(sources, tags) {
  const names = new Set();
  for (const source of sources.filter((s) => !s.chrome)) {
    styleRules(parseCss(source.text), (block) => {
      for (const item of block.items) {
        if (item.kind === "declaration" && item.name.startsWith("--")) names.add(item.name);
      }
    });
  }
  for (const tag of tags.filter((t) => !t.chrome)) {
    for (const attr of tag.attrs.filter((a) => a.name === "style")) {
      for (const item of parseCss(attr.value)) {
        if (item.kind === "declaration" && item.name.startsWith("--")) names.add(item.name);
      }
    }
  }
  return names;
}

/**
 * Throws when a `roles.json` value reads a template-private token (`on(var(--card-bg))`) the page
 * does not declare: a name that exists nowhere is a typo, not a token.
 */
export function assertTokensDeclared(roles, sources, tags, name) {
  const entries = [
    ...roles.colors.values(),
    ...roles.numbers.values(),
    ...[...roles.contexts.values()].flatMap((context) =>
      ["colors", "vars", "decls", "styleDecls"].flatMap((table) => [...context[table].values()])
    )
  ].filter((entry) => entry.reads.length > 0);
  if (entries.length === 0) return;
  const declared = declaredTokens(sources, tags);
  for (const entry of entries) {
    const missing = entry.reads.find((read) => !declared.has(read));
    if (missing) {
      throw new Error(
        `${name}: ${entry.where}: "${entry.expr}" reads ${missing}, which is neither a role nor declared by the page`
      );
    }
  }
}
