import type { SettingsOption } from "./settings-schema.js";

/** `[value, label, glyph?]` tuples → schema options (shared by both pane schemas). */
export const opts = (...pairs: Array<[string, string, string?]>): SettingsOption[] =>
  pairs.map(([value, label, glyph]) => (glyph ? { value, label, glyph } : { value, label }));
