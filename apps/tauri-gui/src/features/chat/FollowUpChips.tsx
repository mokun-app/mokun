/**
 * Follow-up chips for a `suggest_followups` row (runtime
 * `agent/presentation/follow-ups.ts`): wrapping capsules under the newest
 * turn. A click sends the chip's text through the composer's own send path
 * (`FollowUpsActions.send` is wired to the same `onSend`); the row renders
 * nothing once the port is absent (a run is in progress or the transport is
 * down) or a newer turn exists (`MessageRows`). GUI-Design-Rules P5, V1.
 */

import { useState, type JSX } from "react";
import type { FollowUpsView } from "../../domain/follow-ups.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, withAlpha, type ThemeMode, radii, sizeStyle } from "../../ui/theme/tokens.js";
import type { ComposerSendResult } from "./composer-types.js";

export interface FollowUpsActions {
  /** Sends the text as a new user message — the composer's send path. */
  send: (text: string) => Promise<ComposerSendResult>;
}

export interface FollowUpChipsProps {
  mode: ThemeMode;
  followUps: FollowUpsView;
  actions: FollowUpsActions;
}

export function FollowUpChips({ mode, followUps, actions }: FollowUpChipsProps): JSX.Element {
  const palette = paletteFor(mode);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = (text: string): void => {
    if (sending) return;
    setSending(true);
    setError(null);
    void actions
      .send(text)
      .then((result) => {
        if (!result.ok) setError(result.reason ?? uiText("chat.followUps.sendFailed"));
      })
      .catch((cause: unknown) =>
        setError(unknownErrorMessage(cause, uiText("chat.followUps.sendFailed")))
      )
      .finally(() => setSending(false));
  };

  return (
    <div
      data-follow-ups=""
      role="group"
      aria-label={uiText("chat.followUps.label")}
      className="cx-fade-in"
      style={{ margin: "8px 0" }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {followUps.suggestions.map((text) => (
          <button
            key={text}
            type="button"
            className="cx-chip"
            disabled={sending}
            onClick={() => send(text)}
            style={{
              maxWidth: "100%",
              padding: "6px 12px",
              borderRadius: radii.pill,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
              background: withAlpha(palette.panelBackground, 0.6),
              color: palette.ink,
              fontFamily: "inherit",
              ...sizeStyle("bodySmall"),
              lineHeight: 1.35,
              textAlign: "start"
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {error ? (
        <div role="alert" style={{ paddingTop: 6, ...sizeStyle("caption"), color: palette.danger }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}
