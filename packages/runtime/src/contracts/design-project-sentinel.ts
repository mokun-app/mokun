import { isDesignOutputType, type DesignOutputType } from "./design-output-type.js";

/**
 * Structural marker of a Design tab project and its declared output type. The
 * chat tool surface reads it (`chat-tool-surface.ts`) — like the chat-mode and
 * project-history sentinels, a runtime-written fact, never user text.
 */
export function designProjectSentinel(outputType: DesignOutputType): string {
  return `[MOKUN_DESIGN_PROJECT output="${outputType}"]`;
}

/** The output type a chat summary declares, or null for a non-design chat. */
export function designOutputTypeFromSummary(summary: string): DesignOutputType | null {
  const match = /^\[MOKUN_DESIGN_PROJECT output="([a-z0-9_]+)"\]$/m.exec(summary);
  return match && isDesignOutputType(match[1]) ? match[1] : null;
}
