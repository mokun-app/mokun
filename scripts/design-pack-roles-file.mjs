/**
 * Reading a template's `roles.json` (see the template token contract in
 * `packages/runtime/design-pack/README.md`): which color literal is which role, which font family
 * is which font role, and the per-rule `contexts` that map the same literal differently where it
 * sits on a role-colored ground.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { parseColor } from "./design-pack-color.mjs";
import { numberKey } from "./design-pack-script-bind.mjs";
import { selectorKey } from "./design-pack-selector-match.mjs";
import { NUMERIC_PROPERTIES, compile } from "./design-pack-switch.mjs";
import { FONT_ROLES, ROLE_NAMES, isPrivateFont } from "./design-pack-template-schema.mjs";

/**
 * A roles.json color key: any color literal, or `<color>@<alpha>` (`#4af626@0`, `#4af626@40%`) for
 * the variant of a color at that alpha. Null when it is neither.
 */
function colorKey(literal) {
  const at = /^(.+?)@(\d*\.?\d+)(%?)$/.exec(literal.trim());
  const color = parseColor(at ? at[1] : literal);
  if (!color || !at) return color;
  const alpha = Number.parseFloat(at[2]) / (at[3] ? 100 : 1);
  return alpha >= 0 && alpha <= 1 ? { ...color, alpha } : null;
}

/**
 * The key of a `roles.json` script number: `0xRRGGBB`, or a GLSL `vec3(r, g, b)` (channels in
 * 0..1); null for anything else.
 */
function scriptNumberKey(literal) {
  const text = literal.trim().toLowerCase();
  if (/^0x[0-9a-f]{6}$/.test(text)) return text;
  const vec = /^vec3\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(text);
  return vec ? numberKey({ kind: "vec3", vec: vec.slice(1).map(Number) }) : null;
}

const alphaKey = (color) => (color.alpha < 1 ? `${color.base}@${color.alpha}` : color.base);

/**
 * A roles.json colors value: a role name, an expression over roles, or one with value functions in
 * it (`on()`, `system()`, `fade()`; `compile` in `design-pack-switch.mjs`).
 */
const colorExpression = (value, where) => compile(value, "color", where);

/**
 * Validate a template's `roles.json` (text or parsed): `colors` maps a color literal to a role
 * name or an expression over `var(--<role>)`; `fonts` maps a family name to display | body | mono.
 *
 * `displaySelectors` lists selectors (headings, the logo) that use the display font where the example
 * has one family for everything: their `font-family` becomes `var(--font-display)`, which defaults to
 * the body font, so the page looks the same until a system defines a display font.
 *
 * `contexts` maps a selector as written in the page to the mappings that win over `colors` inside
 * the rules with that selector (see `readContexts`).
 *
 * @returns {{ colors: Map<string, {expr: string, role: string|null}>, numbers: Map<string, {expr: string}>, fonts: Map<string, string>, displaySelectors: string[], contexts: Map<string, {colors: Map, vars: Map, decls: Map}> }}
 */
export function readTemplateRoles(json, name = "roles.json") {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  const known = new Set(["colors", "fonts", "displaySelectors", "contexts"]);
  const stray = Object.keys(data ?? {}).filter((key) => !known.has(key));
  if (!data || typeof data !== "object" || Array.isArray(data) || stray.length > 0) {
    throw new Error(`${name}: expected { colors?, fonts? }${stray.length ? `, got ${stray}` : ""}`);
  }
  const colors = new Map();
  const numbers = new Map();
  for (const [literal, value] of Object.entries(data.colors ?? {})) {
    const scriptKey = scriptNumberKey(literal);
    if (scriptKey) {
      const entry = colorExpression(value, `${name}: colors["${literal}"]`);
      if (entry.switches.length > 0) {
        throw new Error(
          `${name}: colors["${literal}"]: system() and fade() cannot paint from script`
        );
      }
      numbers.set(scriptKey, entry);
      continue;
    }
    const color = colorKey(literal);
    if (!color) throw new Error(`${name}: color key "${literal}" is not a color literal`);
    const key = alphaKey(color);
    if (colors.has(key)) throw new Error(`${name}: color "${literal}" is listed twice`);
    const entry = colorExpression(value, `${name}: colors["${literal}"]`);
    if (color.alpha < 1 && entry.role) {
      throw new Error(`${name}: colors["${literal}"] has an alpha, map it to an expression`);
    }
    colors.set(key, entry);
  }
  const fonts = new Map();
  for (const [family, role] of Object.entries(data.fonts ?? {})) {
    if (!FONT_ROLES.includes(role) && !isPrivateFont(String(role))) {
      throw new Error(
        `${name}: fonts["${family}"] must be ${FONT_ROLES.join(" | ")} or a private token like --font-script, got "${role}"`
      );
    }
    fonts.set(family.replace(/^["']|["']$/g, "").toLowerCase(), role);
  }
  const displaySelectors = data.displaySelectors ?? [];
  if (
    !Array.isArray(displaySelectors) ||
    displaySelectors.some((s) => typeof s !== "string" || !s.trim() || /[{};]/.test(s))
  ) {
    throw new Error(`${name}: displaySelectors must be a list of plain selectors`);
  }
  return { colors, numbers, fonts, displaySelectors, contexts: readContexts(data.contexts, name) };
}

/**
 * The `contexts` of a `roles.json`: `{ "<selector>": { "<from>": "<role or expression>" } }`. Inside
 * the rules whose selector is the key, `<from>` is replaced by the value, ahead of `colors`:
 * a color literal (`"#1b1b1b"`, `"#1b1b1b@40%"`), a template token read by `var()`
 * (`"var(--ink)"`: the references in that rule), or a template token or property (`"--ink"`,
 * `"color"`: the rule declares it with the value, so the descendants that read or inherit it follow).
 */
function readContexts(raw, name) {
  const contexts = new Map();
  if (raw === undefined) return contexts;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${name}: contexts must map selectors to mappings`);
  }
  for (const [selector, table] of Object.entries(raw)) {
    const key = selectorKey(selector);
    const where = `${name}: contexts["${selector}"]`;
    if (!key || /[{};]/.test(key) || contexts.has(key)) {
      throw new Error(`${where} is not a plain selector, or is listed twice`);
    }
    if (!table || typeof table !== "object" || Array.isArray(table)) {
      throw new Error(`${where} must map literals to roles`);
    }
    const entry = {
      selector: selector.trim(),
      colors: new Map(),
      vars: new Map(),
      decls: new Map(),
      styleDecls: new Map()
    };
    for (const [from, value] of Object.entries(table)) {
      const at = `${where}["${from}"]`;
      const reference = /^var\(\s*(--[\w-]+)\s*\)$/.exec(from.trim());
      if (reference) {
        entry.vars.set(reference[1], colorExpression(value, at));
      } else if (colorKey(from)) {
        const color = colorKey(from);
        const expression = colorExpression(value, at);
        if (color.alpha < 1 && expression.role) {
          throw new Error(`${at} has an alpha, map it to an expression`);
        }
        entry.colors.set(alphaKey(color), expression);
      } else if (/^(?:style:)?(?:--[A-Za-z][\w-]*|[a-z][a-z-]*)$/.test(from.trim())) {
        const inStyle = from.trim().startsWith("style:");
        const target = from.trim().replace(/^style:/, "");
        if (target.startsWith("--") && ROLE_NAMES.includes(target.slice(2))) {
          throw new Error(`${at}: a rule does not redeclare a role, map the literal instead`);
        }
        const kind = NUMERIC_PROPERTIES.has(target) ? "number" : "color";
        (inStyle ? entry.styleDecls : entry.decls).set(target, compile(value, kind, at));
      } else {
        throw new Error(`${at}: not a color literal, var(--token), --token or a property`);
      }
    }
    contexts.set(key, entry);
  }
  return contexts;
}

/** Read a template's `roles.json` from the authored pack, or null when it has none. */
export function readAuthoredRoles(authored, skill, id) {
  const file = path.join(authored, "skills", skill, "templates", id, "roles.json");
  return existsSync(file)
    ? readTemplateRoles(readFileSync(file, "utf8"), `${skill}/${id}/roles.json`)
    : null;
}
