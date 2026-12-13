/**
 * What the transcript and the composer show of an `@agent` start.
 *
 * `AgentStartedRow` is the runtime's persisted "Started agent …" notice
 * (`agent_started`, display-only, saved with the chat it was started from) with
 * a link to the run chat; its text arrives in the UI language. `AgentStartedCard`
 * is only the transient "Starting…" above the composer between the send and
 * that notice reaching the transcript.
 */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";

export interface AgentStartedCardProps {
  mode: ThemeMode;
  title: string;
}

export function AgentStartedCard({ mode, title }: AgentStartedCardProps): JSX.Element {
  return (
    <NoticeCard mode={mode} tone="info" role="status" glyph="lightning" margin="0 0 8px">
      {uiText("agents.mention.starting", { agent: title })}
    </NoticeCard>
  );
}

export function AgentStartedRow({
  mode,
  text,
  onOpen
}: {
  mode: ThemeMode;
  /** The runtime's notice text. */
  text: string;
  /** Opens the run chat; resolves to an error message, null on success. */
  onOpen: () => Promise<string | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [error, setError] = useState<string | null>(null);
  return (
    <div
      data-role="agent-started"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "4px 0",
        ...sizeStyle("caption"),
        color: error === null ? palette.inkMuted : palette.danger
      }}
    >
      <PhosphorGlyph id="lightning" size={iconSizes.caption} />
      <span role={error === null ? undefined : "alert"}>{error ?? text}</span>
      <Button
        mode={mode}
        size="compact"
        variant="ghost"
        onClick={() => void onOpen().then(setError)}
      >
        {uiText("agents.mention.open")}
        <PhosphorGlyph id="arrow-right" size={iconSizes.caption} />
      </Button>
    </div>
  );
}
