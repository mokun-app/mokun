/**
 * The marker every design system stylesheet declares: `--design-system` with an empty value.
 * A template page declares it as `initial` (guaranteed-invalid) in its defaults layer, so
 * `--ink: var(--design-system) var(--muted)` is valid only when a system is linked and
 * `var(--ink, <plain value>)` reads one value with a system and another without. The design-pack
 * stager compiles `system(<with>, <without>)` of a template's `roles.json` into that pattern
 * (`scripts/design-pack-switch.mjs`). The stager loads this file as plain Node: keep it free of
 * imports and of syntax that type stripping cannot erase.
 */

export const DESIGN_SYSTEM_MARKER = "--design-system";

/** The switch tokens the stager generates (`--sw-` and eight hex digits): plumbing, not design tokens. */
export const isSystemSwitchToken = (name: string): boolean =>
  name === DESIGN_SYSTEM_MARKER || /^--sw-[0-9a-f]{8}$/.test(name);

const MARKER = `${DESIGN_SYSTEM_MARKER}:;`;
const DECLARES_ROLE = /(?<![\w-])--(?:bg|fg|accent|surface|muted|font-body|font-display)\s*:/;
const COMMENT = /\/\*[\s\S]*?\*\//y;
const STATEMENT = /@(?:charset|import|layer)\b[^;{}]*;/y;

/** Index after the comments and `@charset` / `@import` / `@layer a, b;` statements that open a sheet. */
function afterPreamble(css: string): number {
  let at = 0;
  for (;;) {
    const space = /\s*/y;
    space.lastIndex = at;
    space.test(css);
    const start = space.lastIndex;
    COMMENT.lastIndex = start;
    STATEMENT.lastIndex = start;
    const hit = COMMENT.exec(css) ?? STATEMENT.exec(css);
    if (!hit) return start;
    at = start + hit[0].length;
  }
}

/** Index just after the `{` of the first top-level `:root` / `html` rule of the sheet, or -1. */
function rootBlockBody(css: string): number {
  const masked = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  let depth = 0;
  let selectorFrom = 0;
  for (let i = 0; i < masked.length; i++) {
    const c = masked.charAt(i);
    if (c === "{") {
      if (depth === 0 && /^(?::root|html)$/i.test(masked.slice(selectorFrom, i).trim()))
        return i + 1;
      depth++;
    } else if (c === "}" || (c === ";" && depth === 0)) {
      if (c === "}") depth = Math.max(0, depth - 1);
      if (depth === 0) selectorFrom = i + 1;
    }
  }
  return -1;
}

/**
 * A system stylesheet with the marker declared: in its first top-level `:root` rule, else in a
 * `:root` rule added after the preamble. Only a sheet that defines a role of the token schema
 * (`--bg`, `--fg`, `--accent` …) is a system, and one that has the marker already comes back
 * unchanged.
 */
export function withSystemMarker(css: string): string {
  if (!DECLARES_ROLE.test(css) || css.includes(DESIGN_SYSTEM_MARKER)) return css;
  const body = rootBlockBody(css);
  if (body >= 0) {
    const indent = /^[ \t]*\n([ \t]*)/.exec(css.slice(body))?.[1];
    const declaration = indent === undefined ? MARKER : `\n${indent}${MARKER}`;
    return `${css.slice(0, body)}${declaration}${css.slice(body)}`;
  }
  const at = afterPreamble(css);
  const lead = css.slice(0, at);
  return `${lead}${lead && !lead.endsWith("\n") ? "\n" : ""}:root{${MARKER}}\n${css.slice(at)}`;
}

/** The files of a design system with the marker added to every stylesheet that defines roles. */
export function withSystemMarkerInFiles(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const [rel, bytes] of files) {
    const css = /\.css$/i.test(rel) ? new TextDecoder().decode(bytes) : null;
    const marked = css === null ? null : withSystemMarker(css);
    out.set(rel, marked === null || marked === css ? bytes : new TextEncoder().encode(marked));
  }
  return out;
}
