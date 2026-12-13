/**
 * Tool-result preview under a tool row: the structured diff (runtime
 * `presentation.diff`) and the fidelity note. Everything else a person reads
 * is `presentation.detail`, drawn by `StepDetailBody`; the tool message text is
 * never parsed here.
 */

import type { JSX } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { ToolDiffView } from "./ToolDiffView.js";
import { marginBox } from "../../ui/theme/logical-box.js";

export interface ToolResultPreviewProps {
  mode: ThemeMode;
  message: ChatMessage;
}

export function ToolResultPreview({ mode, message }: ToolResultPreviewProps): JSX.Element | null {
  const presentation = message.presentation;
  const diff = presentation?.diff;
  const fidelity = message.toolOutcome?.fidelity;
  if (!diff && !fidelity) return null;

  return (
    <div style={{ minWidth: 0 }}>
      {fidelity && fidelity.dropped.length > 0 ? (
        <div
          style={{ ...sizeStyle("caption"), color: paletteFor(mode).accent, marginInlineStart: 20 }}
        >
          {fidelity.dropped.map((entry) => `${entry.what}: ${entry.why}`).join(" · ")}
        </div>
      ) : null}
      {diff ? (
        <div style={{ ...marginBox("4px 0", "20px", "0") }}>
          <ToolDiffView mode={mode} diff={diff} />
        </div>
      ) : null}
    </div>
  );
}
