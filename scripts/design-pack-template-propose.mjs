/**
 * `propose`: what a migration author needs to write a template's `roles.json` - every color
 * literal and named font family of the staged example with how often and where it occurs, and a
 * suggested role for the literals whose use says it (page background, text, accent).
 */

import { paintedColors } from "./design-pack-color.mjs";
import {
  familyKey,
  GENERIC_FAMILIES,
  familyListSpan,
  splitTopLevel,
  parseCss,
  variableReferences
} from "./design-pack-css.mjs";
import { scanPage } from "./design-pack-page-scan.mjs";

const PAGE_SELECTOR = /^(?:html|body|:root|\.?(?:page|slide|app|deck)\b[^ ]*)$/i;

function suggestion(uses) {
  const has = (test) => uses.some((u) => test(u));
  const page = (u) => PAGE_SELECTOR.test(u.selector.split(",")[0].trim());
  if (has((u) => page(u) && /^background(?:-color)?$/.test(u.prop))) return "bg";
  if (has((u) => page(u) && u.prop === "color")) return "fg";
  if (has((u) => /^(?:--)?(?:accent|brand|primary)/i.test(u.prop.replace(/^--/, ""))))
    return "accent";
  if (has((u) => /^(?:border|outline)/.test(u.prop) || /border|line|rule/i.test(u.prop)))
    return "border";
  if (has((u) => /^(?:--)?(?:muted|meta|caption)/i.test(u.prop.replace(/^--/, "")))) return "muted";
  if (has((u) => /^background/.test(u.prop))) return "surface";
  if (has((u) => u.prop === "color" || u.prop === "fill")) return "fg";
  return "?";
}

function collectUses(html, sheets) {
  const { styles, tags } = scanPage(html);
  const uses = [];
  const add = (selector, prop, value) => uses.push({ selector, prop, value });
  for (const style of [...styles.filter((s) => !s.chrome), ...sheets.map((text) => ({ text }))]) {
    const walk = (items, selector, ancestors) => {
      for (const item of items) {
        if (item.kind === "declaration")
          add(selector, item.name, style.text.slice(item.valueStart, item.valueEnd));
        else if (item.kind === "block") {
          const nested = /^@/.test(item.prelude);
          walk(
            item.items,
            nested ? selector : item.prelude,
            nested ? [...ancestors, item.prelude] : ancestors
          );
        }
      }
    };
    walk(parseCss(style.text), "", []);
  }
  for (const tag of tags.filter((t) => !t.chrome)) {
    for (const attr of tag.attrs) {
      if (attr.name === "style") {
        for (const item of parseCss(attr.value)) {
          if (item.kind === "declaration")
            add(`${tag.name}[style]`, item.name, attr.value.slice(item.valueStart, item.valueEnd));
        }
      } else if (
        [
          "fill",
          "stroke",
          "stop-color",
          "color",
          "flood-color",
          "lighting-color",
          "font-family"
        ].includes(attr.name)
      ) {
        add(`${tag.name}[${attr.name}]`, attr.name, attr.value);
      }
    }
  }
  return uses;
}

/** A report: colors by frequency, then font families, then a `roles.json` skeleton. */
export function proposeRoles(html, sheets = []) {
  const colors = new Map();
  const families = new Map();
  const all = collectUses(html, sheets);
  const fontVars = new Set(
    all
      .filter((u) => familyListSpan(u.prop, u.value))
      .flatMap((u) => variableReferences(u.value).map((n) => `--${n}`))
  );
  for (const use of all) {
    for (const lit of paintedColors(use.prop, use.value)) {
      const key = lit.color.base;
      if (!colors.has(key)) colors.set(key, { forms: new Set(), uses: [], alphas: new Set() });
      const entry = colors.get(key);
      entry.forms.add(lit.text);
      if (lit.color.alpha < 1) entry.alphas.add(lit.color.alpha);
      entry.uses.push(use);
    }
    const span = familyListSpan(use.prop, use.value);
    const list = span
      ? use.value.slice(span.start, span.end)
      : fontVars.has(use.prop)
        ? use.value
        : "";
    for (const family of splitTopLevel(list).filter((f) => !/^var\(/i.test(f))) {
      const key = familyKey(family);
      if (!families.has(key))
        families.set(key, { name: family.replace(/^["']|["']$/g, ""), uses: [] });
      families.get(key).uses.push(use);
    }
  }
  const lines = ["# colors (count, base, forms; where)"];
  const skeleton = { colors: {}, fonts: {}, displaySelectors: [] };
  for (const [base, entry] of [...colors].sort((a, b) => b[1].uses.length - a[1].uses.length)) {
    const where = [...new Set(entry.uses.map((u) => `${u.selector.slice(0, 40)} ${u.prop}`))]
      .slice(0, 6)
      .join("; ");
    const alpha = entry.alphas.size ? ` alpha ${[...entry.alphas].join("/")}` : "";
    const role = suggestion(entry.uses);
    lines.push(
      `${String(entry.uses.length).padStart(4)}  ${base}  ${[...entry.forms].slice(0, 3).join(" | ")}${alpha}  -> ${role}\n        ${where}`
    );
    skeleton.colors[base] = role;
  }
  lines.push("", "# font families (count; where)");
  for (const entry of [...families.values()].sort((a, b) => b.uses.length - a.uses.length)) {
    const where = [...new Set(entry.uses.map((u) => `${u.selector.slice(0, 40)} ${u.prop}`))]
      .slice(0, 4)
      .join("; ");
    const generic = GENERIC_FAMILIES.has(familyKey(entry.name));
    const role = /mono|code|courier/i.test(entry.name) ? "mono" : "?";
    lines.push(
      `${String(entry.uses.length).padStart(4)}  ${entry.name}${generic ? " (generic)" : ""} -> ${role}\n        ${where}`
    );
    skeleton.fonts[entry.name] = role;
  }
  lines.push("", "# roles.json skeleton ('?' = decide)", JSON.stringify(skeleton, null, 2));
  return lines.join("\n");
}
