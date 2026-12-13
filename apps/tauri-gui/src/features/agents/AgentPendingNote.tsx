/**
 * "Due since 08:00 · waiting for the model · next try 08:07": a trigger that
 * fired and has not started yet. The runtime keeps the occurrence and its
 * attempts (`agentsStatus.agents[].pending`); the words are `agent-inbox.ts`.
 */

import type { JSX } from "react";
import { pendingLineText } from "../../domain/agent-inbox.js";
import type { AgentPendingView } from "../../domain/agents.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export function AgentPendingNote({
  mode,
  pending,
  now
}: {
  mode: ThemeMode;
  pending: readonly AgentPendingView[];
  now?: Date | undefined;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const line = pendingLineText(pending, now);
  if (line === null) return null;
  return (
    <span
      role="status"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("caption"),
        color: palette.warning
      }}
    >
      <PhosphorGlyph id="clock" size={iconSizes.caption} />
      {line}
    </span>
  );
}
