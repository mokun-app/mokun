/**
 * Presentation vocabulary: the closed id sets of the runtime's presentation
 * contract and the tolerant guards every reader in `presentation*.ts` shares.
 */

export const PRESENTATION_PHASES = [
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled"
] as const;

export type PresentationPhase = (typeof PRESENTATION_PHASES)[number];

export const PRESENTATION_KINDS = ["thinking", "tool", "answer"] as const;

export type PresentationKind = (typeof PRESENTATION_KINDS)[number];

export const PRESENTATION_ICONS = [
  "read",
  "write",
  "terminal",
  "web",
  "search",
  "git",
  "document",
  "browser",
  "memory",
  "mcp",
  "image",
  "tool"
] as const;

export type PresentationIcon = (typeof PRESENTATION_ICONS)[number];

export function isPhase(value: unknown): value is PresentationPhase {
  return typeof value === "string" && (PRESENTATION_PHASES as readonly string[]).includes(value);
}

export function isKind(value: unknown): value is PresentationKind {
  return typeof value === "string" && (PRESENTATION_KINDS as readonly string[]).includes(value);
}

export function coerceIcon(value: unknown): PresentationIcon {
  return typeof value === "string" && (PRESENTATION_ICONS as readonly string[]).includes(value)
    ? (value as PresentationIcon)
    : "tool";
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
