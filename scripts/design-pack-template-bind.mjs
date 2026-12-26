/**
 * The rewrite behind `bindTemplateRoles`: every color literal and font family that `roles.json`
 * names becomes a role reference, the custom properties of the root rules move into
 * `@layer defaults` (ordinary declarations stay where they are), and the defaults the literals
 * stand for are written beside them.
 */

import { paintedColors, withAlpha } from "./design-pack-color.mjs";
import {
  applyEdits,
  familyKey,
  familyListSpan,
  isDefaultsLayer,
  isPageRule,
  isRootRule,
  parseCss,
  splitTopLevel,
  styleRules,
  variableReferences
} from "./design-pack-css.mjs";
import { PORT_ATTRIBUTE, styleAttributes } from "./design-pack-page-scan.mjs";
import {
  contextualColors,
  pickDefault,
  pickDefaults,
  ruleContext,
  structuralInk
} from "./design-pack-template-contexts.mjs";
import { matchesSelector } from "./design-pack-selector-match.mjs";
import { NUMERIC_PROPERTIES } from "./design-pack-switch.mjs";
import { defaultStack, isPageSelector, noteFont } from "./design-pack-template-fonts.mjs";
import { COLOR_ROLES, fontProperty, rootSnapshot } from "./design-pack-template-schema.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { DESIGN_SYSTEM_MARKER } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-system-marker.ts")
);

const alphaKey = (color) => (color.alpha < 1 ? `${color.base}@${color.alpha}` : color.base);
const isColorRole = (name) => name.startsWith("--") && COLOR_ROLES.includes(name.slice(2));

function remember(map, role, text) {
  if (!map.has(role)) map.set(role, new Map());
  const texts = map.get(role);
  if (!texts.has(text)) texts.set(text, texts.size);
}

/**
 * The reference a literal becomes, or null (unmapped). Outside the root rules a role that some
 * section re-declares is read through its root snapshot: a literal means the page's color, not the
 * color of the section it happens to sit in.
 */
export function colorReference(lit, scope, collect) {
  const { roles } = scope.state;
  const table = scope.colors ?? roles.colors;
  const exact = lit.color.alpha < 1 ? table.get(alphaKey(lit.color)) : undefined;
  const entry = exact ?? table.get(lit.color.base);
  if (!entry) return null;
  if (entry.defaultRole) remember(collect, entry.defaultRole, lit.color.base);
  let expr = entryExpression(entry, scope);
  if (lit.color.alphaVar) {
    return withAlpha(expr, lit.color.alphaVar);
  }
  if (!exact && lit.color.alpha < 1) {
    expr = withAlpha(expr, Math.round(lit.color.alpha * 1000) / 1000);
  }
  return expr;
}

/**
 * The expression of a `roles.json` entry at a place: section rules read re-declared roles through
 * snapshots, and the switch tokens it reads are noted to be declared in the same rule or style
 * attribute (`scope.switches`; none where the expression is not written into a rule: scripts).
 */
function entryExpression(entry, scope) {
  const snapshot = (text) =>
    text.replace(/var\(\s*--([\w-]+)\s*\)/g, (whole, role) => {
      if (scope.root || !scope.state.sectionRoles.has(role)) return whole;
      scope.state.snapshots.add(role);
      return `var(${rootSnapshot(role)})`;
    });
  for (const { name, value } of entry.switches) {
    if (!scope.switches) {
      throw new Error(
        `${scope.state.name}: system() and fade() work in rules and attributes, not in script colors`
      );
    }
    scope.switches.set(name, snapshot(value));
    scope.state.usesSwitch = true;
  }
  return snapshot(entry.expr);
}

/**
 * A rule's context entry for a template token (`var(--ink)` in that rule, or the declaration
 * `--ink: …` it adds): the expression, with the literal the token holds noted as the default of
 * the entry's role (an on-role without one defaults to the contrast pick).
 */
function tokenReference(name, entry, scope, collect) {
  const base = scope.state.privateColors.get(name) ?? null;
  if (entry.defaultRole && base) remember(collect, entry.defaultRole, base);
  else if (entry.defaultRole) pickDefault(scope.state, entry.defaultRole);
  return entryExpression(entry, scope);
}

/** A value with the `var(--token)` references the rule's context maps replaced. */
function contextVars(value, scope, collect) {
  const { context } = scope;
  if (!context || context.entry.vars.size === 0) return value;
  return value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (whole, name) => {
    const entry = context.entry.vars.get(name);
    if (!entry) return whole;
    scope.state.contextsUsed.add(`${entry.owner ?? context.key}\0${name}`);
    return tokenReference(name, entry, scope, collect);
  });
}

/** A value with its mapped family list replaced by the font role; unchanged without a match. */
function fontReference(name, value, scope, collect) {
  const custom = name.startsWith("--");
  const span = custom ? { start: 0, end: value.length } : familyListSpan(name, value);
  if (!span) return null;
  const list = value.slice(span.start, span.end);
  const entries = splitTopLevel(list);
  const hit = entries.find((entry) => scope.state.roles.fonts.has(familyKey(entry)));
  if (!hit) {
    const used = !custom && !scope.port && /^var\(\s*(--[\w-]+)\s*[,)]/.exec(entries[0] ?? "")?.[1];
    if (used) scope.state.roleUses.set(used, (scope.state.roleUses.get(used) ?? 0) + 1);
    return null;
  }
  const role = scope.state.roles.fonts.get(familyKey(hit));
  noteFont(collect, role, familyKey(hit), list.trim(), scope);
  const property = fontProperty(role);
  if (custom && name === property) return value;
  return `${value.slice(0, span.start)}var(${property})${value.slice(span.end)}`;
}

/** The new value of one declaration (property or presentation attribute). */
function rewriteValue(name, mapped, scope) {
  const prop = name.startsWith("--") ? name : name.toLowerCase();
  const custom = prop.startsWith("--");
  const value = contextVars(
    mapped,
    scope,
    scope.root && custom ? scope.cands : scope.state.orphans
  );
  const asFont = fontReference(
    prop,
    value,
    scope,
    scope.root && custom ? scope.fontCands : scope.state.fontOrphans
  );
  if (asFont !== null) return asFont;
  const collect = scope.root && custom ? scope.cands : scope.state.orphans;
  const edits = [];
  for (const lit of paintedColors(prop, value)) {
    if (
      scope.root &&
      isColorRole(prop) &&
      value.trim() === lit.text &&
      lit.color.alpha === 1 &&
      !lit.color.alphaVar
    ) {
      const entry = scope.state.roles.colors.get(lit.color.base);
      if (entry?.role === prop.slice(2)) {
        remember(collect, entry.role, lit.color.base);
        continue;
      }
    }
    const text = colorReference(lit, scope, collect);
    if (text !== null) edits.push({ start: lit.start, end: lit.end, text });
  }
  return applyEdits(value, edits);
}

function findCycle(declarations) {
  const refs = new Map(
    declarations.map(({ name, value }) => [name, variableReferences(value).map((r) => `--${r}`)])
  );
  const visiting = new Set();
  const done = new Set();
  const visit = (name, trail) => {
    if (done.has(name) || !refs.has(name)) return null;
    if (visiting.has(name)) return [...trail.slice(trail.indexOf(name)), name];
    visiting.add(name);
    for (const next of refs.get(name)) {
      const cycle = visit(next, [...trail, name]);
      if (cycle) return cycle;
    }
    visiting.delete(name);
    done.add(name);
    return null;
  };
  for (const name of refs.keys()) {
    const cycle = visit(name, []);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * `--bg: var(--paper); --paper: #f4efe6` with `#f4efe6` mapped to `bg`: the literal belongs to
 * the role, the private name becomes the alias (else both would point at each other).
 */
function flipAliases(declarations, scope) {
  const byName = new Map(declarations.map((d) => [d.name, d]));
  for (const role of declarations.filter((d) => isColorRole(d.name))) {
    const target = /^var\(\s*(--[\w-]+)\s*\)$/.exec(role.value)?.[1];
    const alias = target && byName.get(target);
    const [lit] = alias ? paintedColors(alias.name, alias.value) : [];
    if (!lit || lit.text !== alias.value.trim() || lit.color.alpha !== 1) continue;
    if (scope.state.roles.colors.get(lit.color.base)?.role !== role.name.slice(2)) continue;
    remember(scope.cands, role.name.slice(2), lit.color.base);
    role.value = lit.text;
    alias.value = `var(${role.name})`;
    role.done = alias.done = true;
  }
}

/**
 * A page rule's custom properties lie over the root defaults (same `:root`, later wins). One that
 * would close a loop with them (`--font-display: var(--font-sans-display)` once
 * `--font-sans-display` became `var(--font-display)`) only restates what the default already is.
 */
function overRootDefaults(layered, rootDecls) {
  const merged = new Map(rootDecls);
  return layered.filter((x) => {
    const next = new Map(merged).set(x.name, x.value);
    const cycle = findCycle([...next].map(([name, value]) => ({ name, value })));
    if (cycle?.includes(x.name)) return false;
    merged.set(x.name, x.value);
    return true;
  });
}

/** A font role declared as a bare `var()` alias names no family. */
const FONT_ALIAS = /^var\(\s*--[\w-]+\s*\)$/;

/** A rule that applies on every load: plain root rules and page rules, not `[data-theme]` variants. */
const unconditionalRoot = (block, ancestors) =>
  ancestors.length === 0 &&
  (!isRootRule(block, ancestors) ||
    splitTopLevel(block.prelude).every((s) => /^(?:html|:root)$/i.test(s)));

/**
 * The structural default (`design-pack-template-contexts.mjs`): the text of a rule that paints a
 * ground role reads the ground's on-role, whose default is the literal the text had.
 */
function inkOnGround(declarations, state, context, scope) {
  const ink = structuralInk(declarations, state, context);
  if (!ink) return;
  ink.declaration.value = `var(--${ink.role})`;
  ink.declaration.done = true;
  remember(state.orphans, ink.role, ink.base);
}

/** The declarations a context adds to its rule (`--ink: var(--warn-on)`), as text; null when none. */
function contextDeclarations(context, scope) {
  if (!context || context.entry.decls.size === 0) return null;
  return [...context.entry.decls]
    .map(([name, entry]) => {
      scope.state.contextsUsed.add(`${context.key}\0${name}`);
      return `${name}: ${tokenReference(name, entry, scope, scope.state.orphans)};`;
    })
    .join("");
}

/** The switch tokens a rule or style attribute reads, declared beside the reads. */
const switchDeclarations = (scope) =>
  [...scope.switches].map(([name, value]) => `${name}: ${value};`).join("");

function bindRule(block, ancestors, css, offset, state, port) {
  const declarations = block.items
    .filter((item) => item.kind === "declaration")
    .map((d) => ({ d, name: d.name, value: css.slice(d.valueStart, d.valueEnd), done: false }));
  if (declarations.length === 0 || ancestors.some(isDefaultsLayer)) return [];
  const root = isPageRule(block, ancestors, state.page);
  const page = root || isPageSelector(block.prelude);
  const context = root ? null : ruleContext(state, block);
  const scope = {
    state,
    root,
    cands: new Map(),
    fontCands: new Map(),
    switches: new Map(),
    port,
    page,
    context
  };
  if (context) scope.colors = contextualColors(state, context);
  if (root) flipAliases(declarations, scope);
  else inkOnGround(declarations, state, context, scope);
  for (const x of declarations) if (!x.done) x.value = rewriteValue(x.name, x.value, scope);

  const edit = (x) =>
    `${css.slice(x.d.start, x.d.valueStart)}${x.value}${css.slice(x.d.valueEnd, x.d.end)}`;
  const custom = declarations.filter((x) => x.name.startsWith("--"));
  if (!root || (custom.length === 0 && scope.switches.size === 0)) {
    const edits = declarations
      .filter((x) => x.value !== css.slice(x.d.valueStart, x.d.valueEnd))
      .map((x) => ({ start: offset + x.d.valueStart, end: offset + x.d.valueEnd, text: x.value }));
    const added = (contextDeclarations(context, scope) ?? "") + switchDeclarations(scope);
    if (added) {
      const semicolon = /;\s*$/.test(css.slice(block.bodyStart, block.bodyEnd)) ? "" : ";";
      edits.push({
        start: offset + block.bodyEnd,
        end: offset + block.bodyEnd,
        text: semicolon + added
      });
    }
    return edits;
  }
  let layered = [
    ...custom.map((x) => ({ name: x.name, value: x.value, text: edit(x) })),
    ...[...scope.switches].map(([name, value]) => ({ name, value, text: `${name}: ${value}` }))
  ];
  for (const [role, bases] of scope.cands) {
    if (bases.size > 1) {
      throw new Error(
        `${state.name}: role ${role} has two defaults in ${block.prelude}: ${[...bases.keys()].join(", ")}`
      );
    }
    if (!layered.some((x) => x.name === `--${role}`)) {
      const value = [...bases.keys()][0];
      layered.push({ name: `--${role}`, value, text: `--${role}: ${value}` });
    }
  }
  for (const [role, families] of scope.fontCands) {
    const property = fontProperty(role);
    if (!layered.some((x) => x.name === property)) {
      const stack = defaultStack(families);
      layered.push({ name: property, value: stack, text: `${property}: ${stack}` });
    }
  }
  const cycle = findCycle(layered);
  if (cycle)
    throw new Error(
      `${state.name}: ${block.prelude} declares ${cycle.join(" -> ")} after binding; map the literal to another role or expression`
    );
  if (unconditionalRoot(block, ancestors)) {
    if (!isRootRule(block, ancestors)) layered = overRootDefaults(layered, state.rootDecls);
    for (const x of layered) {
      state.base.add(x.name.slice(2));
      state.rootDecls.set(x.name, x.value);
    }
  }
  const rest = block.items
    .filter((item) => !(item.kind === "declaration" && item.name.startsWith("--")))
    .map((item) => {
      if (item.kind === "block") return css.slice(item.start, item.end);
      const x = declarations.find((y) => y.d === item);
      return `${x ? edit(x) : css.slice(item.start, item.end)};`;
    });
  const target = isRootRule(block, ancestors) ? block.prelude : ":root";
  const layer =
    layered.length > 0
      ? `@layer defaults{${target}{${layered.map((x) => x.text).join(";")};}}`
      : "";
  const text = rest.length > 0 ? `${layer}\n${block.prelude}{${rest.join("")}}` : layer;
  return [{ start: offset + block.start, end: offset + block.end, text }];
}

/** The roles some non-root rule of the page re-declares: its section themes. */
export function sectionRoles(styles, page) {
  const roles = new Set();
  for (const style of styles.filter((s) => !s.chrome)) {
    styleRules(parseCss(style.text), (block, ancestors) => {
      if (ancestors.some(isDefaultsLayer) || isPageRule(block, ancestors, page)) return;
      for (const item of block.items) {
        if (item.kind === "declaration" && isColorRole(item.name)) roles.add(item.name.slice(2));
      }
    });
  }
  return roles;
}

/** Edits for one `<style>` block: `{ start, end, text }` in page offsets. */
export function bindStyleBlocks(style, state) {
  const edits = [];
  const port = style.tag.attrs.some((attr) => attr.name === PORT_ATTRIBUTE);
  styleRules(parseCss(style.text), (block, ancestors) => {
    edits.push(...bindRule(block, ancestors, style.text, style.start, state, port));
  });
  return edits;
}

/** The edits of one declaration list; `own` (property → context entry) replaces the declarations it names, `found` collects those. */
function bindDeclarations(css, scope, own = new Map(), found = new Set()) {
  const edits = [];
  for (const item of parseCss(css)) {
    if (item.kind !== "declaration") continue;
    const value = css.slice(item.valueStart, item.valueEnd);
    const mine = own.get(item.name.toLowerCase());
    const next = mine
      ? ownValue(item.name, value, mine, scope)
      : rewriteValue(item.name, value, scope);
    if (mine) found.add(item.name.toLowerCase());
    if (next !== value) edits.push({ start: item.valueStart, end: item.valueEnd, text: next });
  }
  return edits;
}

/**
 * The value a context gives a property of a style attribute. A number (`opacity`) already in the
 * attribute has to be the value the key reads without a system: the plain page stays as it was.
 */
function ownValue(name, current, entry, scope) {
  const plain = entry.plain;
  if (plain !== null && NUMERIC_PROPERTIES.has(name.toLowerCase())) {
    if (Number.parseFloat(current) !== Number.parseFloat(plain)) {
      throw new Error(
        `${scope.state.name}: contexts["${entry.owner}"]["style:${name}"] reads ${plain} without a system, the style attribute says ${current}`
      );
    }
  }
  scope.state.contextsUsed.add(`${entry.owner}\0style:${name}`);
  return tokenReference(name, entry, scope, scope.state.orphans);
}

/** A page rule that sets `prop` on an element the property is moved onto: `style` would beat it. */
function assertNoShadowingRule(tag, attr, state) {
  const element = state.elementAt(tag.start);
  const rule = element && state.rulesSetting(attr.name).find((r) => matchesSelector(element, r));
  if (rule) {
    throw new Error(
      `${state.name}: <${tag.name} ${attr.name}="${attr.value}"> needs system() or fade(), but ${rule} also sets ${attr.name}: the style attribute it moves into would beat that rule`
    );
  }
}

/** The properties a context declares for a tag, by lower-case name (`opacity`, `color`, `--ink`). */
const contextProperties = (context) =>
  new Map(
    [...(context?.entry.styleDecls ?? [])].map(([name, entry]) => [
      name.toLowerCase(),
      { ...entry, owner: entry.owner ?? context.key, name }
    ])
  );

/**
 * Edits for the `style=""` and SVG presentation attributes of one tag. The contexts whose selector
 * matches the element (`attributeContexts`) rule over `colors` here as they do in a rule: their
 * literal and `var(--token)` mappings, and their properties, which replace the declaration the
 * style attribute has or are added to it (a number such as `opacity` is only replaced: an element
 * without one keeps what its rules give it). A presentation attribute whose mapping needs a switch
 * token moves into the style attribute as the property of the same name, the only place that can
 * declare the token.
 */
export function bindStyleAttributes(tag, state) {
  const edits = [];
  const context = state.attributeContexts.get(tag.start) ?? null;
  const own = contextProperties(context);
  const written = new Set();
  const front = [];
  const style = tag.attrs.find((attr) => attr.name === "style");
  const moved = [];
  for (const attr of styleAttributes(tag)) {
    const scope = {
      state,
      root: false,
      cands: new Map(),
      fontCands: new Map(),
      switches: new Map(),
      port: false
    };
    if (context) Object.assign(scope, { context, colors: contextualColors(state, context) });
    const isStyle = attr.name === "style";
    const text = isStyle ? attr.value : `${attr.name}:${attr.value}`;
    const local = bindDeclarations(text, scope, isStyle ? own : new Map(), written);
    if (!isStyle && scope.switches.size > 0) {
      assertNoShadowingRule(tag, attr, state);
      const bound = applyEdits(text, local).slice(attr.name.length + 1);
      front.push(`${switchDeclarations(scope)}${attr.name}: ${bound};`);
      moved.push(attr);
      continue;
    }
    const shift = isStyle ? 0 : attr.name.length + 1;
    for (const e of local) {
      edits.push({
        start: attr.valueStart + e.start - shift,
        end: attr.valueStart + e.end - shift,
        text: e.text
      });
    }
    if (isStyle && scope.switches.size > 0) front.unshift(switchDeclarations(scope));
  }
  const adding = {
    state,
    root: false,
    cands: new Map(),
    fontCands: new Map(),
    switches: new Map(),
    port: false
  };
  if (context) Object.assign(adding, { context, colors: contextualColors(state, context) });
  for (const [prop, entry] of own) {
    if (written.has(prop) || NUMERIC_PROPERTIES.has(prop)) continue;
    state.contextsUsed.add(`${entry.owner}\0style:${entry.name}`);
    front.push(`${entry.name}: ${tokenReference(entry.name, entry, adding, state.orphans)};`);
  }
  if (adding.switches.size > 0) front.unshift(switchDeclarations(adding));
  if (front.length === 0) return edits;
  const text = front.join("");
  const [first, ...rest] = moved;
  for (const attr of style ? moved : rest)
    edits.push({ start: attr.start, end: attr.end, text: "" });
  if (style) edits.push({ start: style.valueStart, end: style.valueStart, text });
  else if (first) edits.push({ start: first.start, end: first.end, text: `style="${text}"` });
  else {
    const at = tag.start + 1 + tag.name.length;
    edits.push({ start: at, end: at, text: ` style="${text}"` });
  }
  return edits;
}

/**
 * `@layer defaults` for the font roles the root declares as a bare alias (`--font-display:
 * var(--font-sans)`) while more rules style text with a family mapped to the role than read the
 * role itself: the face most rules paint with is the role's, so its stack goes after every root
 * default.
 */
export function usedFontDefaults(state) {
  const declarations = [];
  for (const [role, families] of state.fontOrphans) {
    const painted = [...families.values()].reduce((sum, record) => sum + record.uses, 0);
    const aliased = FONT_ALIAS.test(state.rootDecls.get(fontProperty(role)) ?? "");
    if (aliased && painted > (state.roleUses.get(fontProperty(role)) ?? 0)) {
      declarations.push(`${fontProperty(role)}: ${defaultStack(families)}`);
    }
  }
  return declarations.length > 0 ? `@layer defaults{:root{${declarations.join(";")};}}` : null;
}

/** The `@layer defaults` block for what no root rule of the page defaults: orphans and snapshots. */
export function defaultsBlock(state) {
  const declarations = state.usesSwitch ? [`${DESIGN_SYSTEM_MARKER}: initial`] : [];
  for (const [role, bases] of state.orphans) {
    if (state.base.has(role)) continue;
    if (bases.size > 1) {
      throw new Error(
        `${state.name}: role ${role} has no default in a :root rule and maps ${[...bases.keys()].join(", ")}; ${
          role.endsWith("-on")
            ? 'give the ink of all but one rule a context ("<selector>": { "var(--token)": "on(<ground>)" }, or a role)'
            : "map one of them to an expression"
        }`
      );
    }
    declarations.push(`--${role}: ${[...bases.keys()][0]}`);
  }
  for (const [role, families] of state.fontOrphans) {
    if (!state.base.has(fontProperty(role).slice(2)))
      declarations.push(`${fontProperty(role)}: ${defaultStack(families)}`);
  }
  if (
    state.roles.displaySelectors.length > 0 &&
    !state.base.has("font-display") &&
    !state.fontOrphans.has("display")
  ) {
    declarations.push("--font-display: var(--font-body)");
  }
  declarations.push(...pickDefaults(state));
  for (const role of [...state.snapshots].sort())
    declarations.push(`${rootSnapshot(role)}: var(--${role})`);
  return declarations.length > 0 ? `@layer defaults{:root{${declarations.join(";")};}}` : null;
}
