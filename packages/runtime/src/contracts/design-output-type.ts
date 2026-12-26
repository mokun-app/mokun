/**
 * Design projects: a chat project whose
 * user declared what it designs. The fact is a user declaration made in the
 * client — never inferred from chat text — and lives on the chat project
 * record (`packages/runtime/src/chat/chat-project-index.ts`).
 */

/**
 * Output types of the Design tab, in the order clients show them (the start
 * page's template grid). Mirrors `OUTPUT_TYPE_SKILLS` in
 * `scripts/stage-design-pack.mjs`.
 */
export const DESIGN_OUTPUT_TYPES = [
  "auto",
  "deck",
  "app_mockup",
  "website",
  "document",
  "dashboard",
  "research",
  "wireframe",
  "animation",
  "object_3d",
  "resume",
  "html_email",
  "color_type",
  "design_system",
  "blank"
] as const;

export type DesignOutputType = (typeof DESIGN_OUTPUT_TYPES)[number];

export function isDesignOutputType(value: unknown): value is DesignOutputType {
  return typeof value === "string" && (DESIGN_OUTPUT_TYPES as readonly string[]).includes(value);
}
