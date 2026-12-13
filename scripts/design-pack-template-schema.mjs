/**
 * The roles a design system defines, without the leading `--`: every pack system declares all of
 * them but `focus`, which the runtime theme also reads (`DESIGN_THEME_COLOR_ROLES` in
 * `packages/runtime/src/design/design-system-theme.ts`; a test ties the two lists). The `-on`
 * roles of the status colors are derived at staging (`design-on-roles.ts`), not authored.
 */
export const COLOR_ROLES = [
  "bg",
  "surface",
  "surface-warm",
  "fg",
  "fg-2",
  "muted",
  "meta",
  "border",
  "border-soft",
  "accent",
  "accent-on",
  "accent-hover",
  "accent-active",
  "success",
  "success-on",
  "warn",
  "warn-on",
  "danger",
  "danger-on",
  "focus"
];

/** `roles.json` font roles; the custom property is `--font-<role>`. */
export const FONT_ROLES = ["display", "body", "mono"];

export const RADIUS_ROLES = ["radius-sm", "radius-md", "radius-lg", "radius-pill"];

export const ROLE_NAMES = [...COLOR_ROLES, ...FONT_ROLES.map((r) => `font-${r}`), ...RADIUS_ROLES];

/** Name of the document-root snapshot of a role (`--root-bg`), see the contract's section themes. */
export const rootSnapshot = (role) => `--root-${role}`;

/**
 * The custom property of a `roles.json` font value: `display | body | mono` are the roles
 * (`--font-display`), `--font-script` is a template-private token (kept as written).
 */
export const fontProperty = (role) => (role.startsWith("--") ? role : `--font-${role}`);

/** Whether a `roles.json` font value names a private font token (a custom property, no role). */
export const isPrivateFont = (value) =>
  /^--[A-Za-z][\w-]*$/.test(value) && !ROLE_NAMES.includes(value.slice(2));
