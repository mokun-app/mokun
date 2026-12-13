/**
 * The contract check of `templateRoleFindings`: every way a staged template page breaks rules 2-5
 * of the template token contract, one line each, `<rule>: <where> <what>`. A real pass over the
 * stylesheet tree and the tag attributes, not a text search.
 */

import { paintedColors } from "./design-pack-color.mjs";
import {
  atRuleName,
  familyListSpan,
  isDefaultsLayer,
  isKeyframesName,
  isPageRule,
  pageElements,
  namedFamilies,
  parseCss,
  variableReferences
} from "./design-pack-css.mjs";
import { scanPage, styleAttributes } from "./design-pack-page-scan.mjs";
import { scriptColorFindings, scriptSources } from "./design-pack-script-bind.mjs";
import { valueFindings } from "./design-pack-switch.mjs";
import { mentionedTokens, unsetReadFindings } from "./design-pack-token-reads.mjs";
import { COLOR_ROLES } from "./design-pack-template-schema.mjs";

const DESCRIPTOR_AT_RULES = new Set([
  "font-face",
  "property",
  "counter-style",
  "font-palette-values"
]);

const brief = (text) => (text.length > 90 ? `${text.slice(0, 87)}...` : text).replace(/\s+/g, " ");

/** Every declaration with its selector and the at-rules around it, descriptor rules excluded. */
function* declarationsOf(items, selector = "", ancestors = [], rule = null) {
  for (const item of items) {
    if (item.kind === "declaration") yield { item, selector, ancestors, rule };
    if (item.kind !== "block") continue;
    const at = atRuleName(item.prelude);
    if (at === null)
      yield* declarationsOf(
        item.items,
        selector ? `${selector} ${item.prelude}` : item.prelude,
        ancestors,
        item
      );
    else if (isKeyframesName(at)) yield* declarationsOf(item.items, item.prelude, ancestors, null);
    else if (!DESCRIPTOR_AT_RULES.has(at))
      yield* declarationsOf(item.items, selector, [...ancestors, item.prelude], rule);
  }
}

function fontVariables(sources) {
  const names = new Set();
  for (const { prop, value } of sources) {
    if (familyListSpan(prop, value))
      variableReferences(value).forEach((name) => names.add(`--${name}`));
  }
  return names;
}

function* attributeDeclarations(tag) {
  const label = (attr) =>
    `${tag.name}${tag.attrs.find((a) => a.name === "id") ? `#${tag.attrs.find((a) => a.name === "id").value}` : ""}[${attr}]`;
  for (const attr of styleAttributes(tag)) {
    if (attr.name === "style") {
      for (const item of parseCss(attr.value)) {
        if (item.kind === "declaration") {
          yield {
            selector: label("style"),
            prop: item.name,
            value: attr.value.slice(item.valueStart, item.valueEnd)
          };
        }
      }
    } else {
      yield { selector: label(attr.name), prop: attr.name, value: attr.value };
    }
  }
}

/** Rule 5: a rule that redeclares roles may not read one of them (the value would see itself). */
function sectionFindings(entries) {
  const redeclared = new Set(
    entries
      .filter((e) => COLOR_ROLES.includes(e.item.name.slice(2)) && e.item.name.startsWith("--"))
      .map((e) => e.item.name.slice(2))
  );
  return entries.flatMap((e) => {
    if (!redeclared.has(e.item.name.slice(2)) || !e.item.name.startsWith("--")) return [];
    const cyclic = variableReferences(e.value).filter((role) => redeclared.has(role));
    const refs = cyclic.map((role) => `var(--${role})`).join(", ");
    return cyclic.length > 0
      ? [`5: ${e.selector} ${e.item.name}: ${refs} (read the --root- snapshot)`]
      : [];
  });
}

/**
 * Findings of the template token contract in a page (`[]` when it conforms): custom properties of
 * the root rules outside `@layer defaults` (2), color literals outside role defaults (3), named
 * font families outside role defaults (4), section themes that read the roles they redeclare (5),
 * values the rewrite left invalid: a mapping function, unbalanced parentheses, a switch token read
 * where it is not declared (8), a role or token the page reads that has no value without a
 * design system (9).
 * Blocks marked `data-mokun-chrome` are not read; `sheets` are the CSS texts of the local
 * stylesheets the page links, read like its own `<style>` blocks; `scripts` (src → code) are
 * the local scripts it loads, read like its inline scripts (color literals in scripts, 3).
 */
export function templateRoleFindings(html, sheets = [], scripts = new Map()) {
  const { styles, tags, scripts: inline } = scanPage(html);
  const page = pageElements(tags);
  const findings = [];
  const sources = [];
  const rules = [];
  for (const style of [...styles.filter((s) => !s.chrome), ...sheets.map((text) => ({ text }))]) {
    const items = parseCss(style.text);
    for (const entry of declarationsOf(items)) {
      const { item } = entry;
      entry.value = style.text.slice(item.valueStart, item.valueEnd);
      rules.push(entry);
      sources.push({ prop: item.name, value: entry.value });
    }
  }
  const attributes = tags
    .filter((t) => !t.chrome)
    .flatMap((tag) => [...attributeDeclarations(tag)]);
  sources.push(...attributes);
  const fontVars = fontVariables(sources);

  const checkValue = (selector, prop, value, { colorOk = false, fontOk = false } = {}) => {
    const where = `${selector} ${prop}`;
    if (!colorOk) {
      const colors = paintedColors(prop, value);
      if (colors.length > 0) findings.push(`3: ${where}: ${brief(value)}`);
    }
    const span = familyListSpan(prop, value);
    const stack = span ? value.slice(span.start, span.end) : fontVars.has(prop) ? value : null;
    if (stack !== null && !fontOk && namedFamilies(stack).length > 0) {
      findings.push(`4: ${where}: ${brief(value)}`);
    }
  };

  for (const { item, selector, ancestors, rule, value } of rules) {
    const layered = ancestors.some(isDefaultsLayer);
    const outer = ancestors.filter((prelude) => !isDefaultsLayer(prelude));
    const root = rule !== null && isPageRule(rule, outer, page);
    const custom = item.name.startsWith("--");
    if (custom && root && !layered) findings.push(`2: ${selector} ${item.name}: ${brief(value)}`);
    const rootDefault = custom && root && layered;
    checkValue(selector, item.name, value, {
      colorOk: rootDefault && COLOR_ROLES.includes(item.name.slice(2)),
      fontOk: rootDefault
    });
  }
  const byRule = Map.groupBy(
    rules.filter(
      (e) =>
        e.rule !== null &&
        !isPageRule(
          e.rule,
          e.ancestors.filter((p) => !isDefaultsLayer(p)),
          page
        )
    ),
    (e) => e.rule
  );
  for (const entries of byRule.values()) findings.push(...sectionFindings(entries));
  for (const { selector, prop, value } of attributes) checkValue(selector, prop, value);
  const declarations = [
    ...rules.map(({ item, selector, ancestors, rule, value }) => ({
      selector,
      prop: item.name,
      value,
      group: rule ?? item,
      root:
        rule !== null &&
        isPageRule(
          rule,
          ancestors.filter((prelude) => !isDefaultsLayer(prelude)),
          page
        )
    })),
    ...attributes.map((a) => ({ ...a, group: a.selector, root: false }))
  ];
  const scriptTexts = scriptSources(html, inline, tags, scripts).map((s) => s.text);
  const atProperty = [
    ...styles.filter((s) => !s.chrome),
    ...sheets.map((text) => ({ text }))
  ].flatMap((s) => [...s.text.matchAll(/@property\s+(--[\w-]+)/g)].map((m) => m[1]));
  findings.push(
    ...valueFindings(declarations),
    ...unsetReadFindings(declarations, mentionedTokens([...scriptTexts, ...atProperty]))
  );
  findings.push(...scriptColorFindings(scriptSources(html, inline, tags, scripts)));
  return findings;
}
