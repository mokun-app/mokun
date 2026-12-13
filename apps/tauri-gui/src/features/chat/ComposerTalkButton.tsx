/**
 * The composer's "Speak" control: a neutral button (waveform and word) between dictation and
 * send that starts talk mode. Where speech cannot start it stays, dimmed with a lock and the
 * reason as its tooltip, so the feature is findable. The word folds away in the narrow tiers (`composer.css`), the waveform stays. Swift
 * `ComposerTalkButton`.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useTalkComposer } from "./use-talk-composer.js";

export function ComposerTalkButton({
  mode,
  onStart,
  unavailableReason = null
}: {
  mode: ThemeMode;
  onStart: () => void;
  /** Why speech cannot start; null when it can. */
  unavailableReason?: string | null;
}): JSX.Element {
  const disabled = unavailableReason !== null;
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      className="cx-composer-ctl cx-bar-pill cx-talk-btn cx-press"
      aria-label={uiText("talk.button.label")}
      title={unavailableReason ?? uiText("talk.button.help")}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onStart}
      style={{
        flex: "0 0 auto",
        border: "none",
        color: palette.ink,
        background: palette.panelMuted,
        opacity: disabled ? opacity.dimmed : 1,
        cursor: disabled ? "default" : undefined,
        ...sizeStyle("label", "medium")
      }}
    >
      <PhosphorGlyph id={disabled ? "lock" : "waveform"} size={iconSizes.toolbar} />
      <span className="cx-chip-label">{uiText("talk.button.label")}</span>
    </button>
  );
}

/** The button: live where speech can start in this chat, otherwise disabled with the reason. */
export function ComposerTalk({
  mode,
  ready,
  sessionId
}: {
  mode: ThemeMode;
  ready: boolean;
  sessionId: string | null;
}): JSX.Element | null {
  const talk = useTalkComposer({ ready, sessionId });
  return talk.visible ? (
    <ComposerTalkButton mode={mode} onStart={talk.start} unavailableReason={talk.reason} />
  ) : null;
}
