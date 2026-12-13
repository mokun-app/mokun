/**
 * "Did not run at 08:00 — the model cannot be reached": the latest occurrence the runtime
 * reports as not run (`didNotRun`), with the way to the editor's readiness check. The runtime
 * decides what did not run and why; the words are `agent-inbox.ts`.
 */

import type { JSX } from "react";
import { didNotRunText } from "../../domain/agent-inbox.js";
import type { AgentDidNotRunView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

export function AgentDidNotRunNote({
  mode,
  didNotRun,
  now,
  onCheck
}: {
  mode: ThemeMode;
  didNotRun: AgentDidNotRunView | undefined;
  now?: Date | undefined;
  /** Opens the readiness check of this agent. */
  onCheck?: (() => void) | undefined;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (!didNotRun) return null;
  return (
    <span
      role="status"
      style={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
        ...sizeStyle("caption"),
        color: palette.warning
      }}
    >
      <PhosphorGlyph id="warning" size={iconSizes.caption} />
      {didNotRunText(didNotRun, now)}
      {onCheck ? (
        <Button mode={mode} size="compact" variant="ghost" onClick={onCheck}>
          {uiText("agents.check.now")}
        </Button>
      ) : null}
    </span>
  );
}
