/**
 * The roles that hold readable text on a role-colored ground. A system defines `--accent-on`; the
 * status grounds (`--success`, `--warn`, `--danger`) get `--success-on` / `--warn-on` /
 * `--danger-on` derived from the ground itself, so the pairing stays readable in every system.
 * The design-pack stager (`scripts/design-pack-template-*.mjs`) loads this file as plain Node:
 * keep it free of imports and of syntax that type stripping cannot erase.
 */

/** Ground role → the role that holds text on it. */
export const ON_ROLE_OF_GROUND = {
  accent: "accent-on",
  "accent-hover": "accent-on",
  "accent-active": "accent-on",
  success: "success-on",
  warn: "warn-on",
  danger: "danger-on"
} as const;

/** The status grounds a system defines and the on-role each one derives. */
export const STATUS_ON_ROLES = {
  success: "success-on",
  warn: "warn-on",
  danger: "danger-on"
} as const;

/**
 * WCAG relative luminance of the ground at which black and white have the same contrast:
 * sqrt((1 + 0.05) * (0 + 0.05)) - 0.05. Both picks are at least 4.58:1 there, and any threshold
 * between 0.175 and 0.183 keeps both at 4.5:1 or more: the text is AA on every ground a text
 * color can reach AA on at all.
 * @provenance derived
 */
const CROSSOVER_LUMINANCE = 0.179;

/**
 * Steepness of the black / white switch around the crossover, per unit of luminance: only a
 * ground within 1e-5 of it lands on a gray.
 * @provenance design
 */
const SWITCH_SLOPE = 100000;

/**
 * A color expression for text on `ground` (a color expression): black or white, whichever has
 * more WCAG contrast, computed by the browser from the ground's relative luminance in linear
 * light (a lightness of Lab or OKLab drifts by hue and misses AA on saturated reds and blues) —
 * no script, and it follows the ground wherever a system or a theme block redefines it.
 */
export function contrastOn(ground: string): string {
  const luminance = "(0.2126 * r + 0.7152 * g + 0.0722 * b)";
  const channel = `clamp(0, (${CROSSOVER_LUMINANCE} - ${luminance}) * ${SWITCH_SLOPE}, 1)`;
  return `color(from ${ground} srgb-linear ${channel} ${channel} ${channel})`;
}

const BLOCK = /\{([^{}]*)\}/g;
const COMMENT = /\/\*[\s\S]*?\*\//g;

/**
 * A token stylesheet with the status on-roles added: in every rule block that declares
 * `--success`, `--warn` or `--danger`, the matching `-on` property (unless the block declares
 * it). The block, not the file, carries it: `var()` resolves where a property is declared, so a
 * theme block that changes the ground must derive the text color again. Generated and staged
 * stylesheets only (flat rule blocks); a stylesheet without status roles comes back unchanged.
 */
export function withStatusOnRoles(css: string): string {
  const masked = css.replace(COMMENT, (comment) => " ".repeat(comment.length));
  let out = "";
  let last = 0;
  for (const match of masked.matchAll(BLOCK)) {
    const body = match[1] ?? "";
    const declared = new Set([...body.matchAll(/(?:^|[;\s])(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const added = Object.entries(STATUS_ON_ROLES).flatMap(([ground, on]) =>
      declared.has(`--${ground}`) && !declared.has(`--${on}`)
        ? [`--${on}: ${contrastOn(`var(--${ground})`)};`]
        : []
    );
    if (added.length === 0) continue;
    const end = match.index + match[0].length - 1;
    const head = css.slice(0, end);
    const tail = head.slice(head.trimEnd().length);
    const at = end - tail.length;
    const multiline = tail.includes("\n") || body.includes("\n");
    const indent = /\n([ \t]*)\S/.exec(body)?.[1] ?? "";
    const semi = css.slice(0, at).endsWith(";") ? "" : ";";
    out += css.slice(last, at) + semi;
    out += added.map((line) => (multiline ? `\n${indent}${line}` : ` ${line}`)).join("");
    last = at;
  }
  return out + css.slice(last);
}

/**
 * The files of a design system with the status on-roles added to every stylesheet that lacks
 * them (`withStatusOnRoles`; other files and stylesheets that need nothing keep their bytes). A
 * system the user brings may define `--warn` without `--warn-on`, and a template's own ink would
 * then stay on the status color.
 */
export function withStatusOnRolesInFiles(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const [rel, bytes] of files) {
    const css = /\.css$/i.test(rel) ? new TextDecoder().decode(bytes) : null;
    const derived = css === null ? null : withStatusOnRoles(css);
    out.set(rel, derived === null || derived === css ? bytes : new TextEncoder().encode(derived));
  }
  return out;
}
