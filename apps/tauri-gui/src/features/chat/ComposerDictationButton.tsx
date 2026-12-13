/**
 * The composer's dictation control. Idle it is the microphone icon button; while recording it is
 * an accent pill — a stop square and the elapsed time — that stops on press; while the runtime
 * transcribes it is a spinner. Recording is not an error, so nothing here is red. Where dictation
 * cannot start the icon stays, dimmed, with the reason as its tooltip. Swift
 * `ComposerDictationControl`.
 */

import { useEffect, useState, type JSX } from "react";
import type { DictationStage } from "../../application/speech/dictation-types.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { ComposerBarButton } from "./ComposerBarButton.js";

/** Side of the filled stop square. @provenance design — a deliberate mark size, not tuned. */
const STOP_SQUARE = 8;

/** "m:ss", minutes unpadded; negative input reads as zero. */
export function dictationElapsedText(elapsedMs: number): string {
  const whole = Math.max(0, Math.floor(elapsedMs / 1000));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function useElapsedMs(startedAt: number | null): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (startedAt === null) return;
    setNow(performance.now());
    const timer = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(timer);
  }, [startedAt]);
  return startedAt === null ? 0 : now - startedAt;
}

export interface ComposerDictationButtonProps {
  mode: ThemeMode;
  stage: DictationStage;
  startedAt: number | null;
  /** Why dictation cannot start; null when it can. */
  unavailableReason: string | null;
  onToggle: () => void;
}

export function ComposerDictationButton({
  mode,
  stage,
  startedAt,
  unavailableReason,
  onToggle
}: ComposerDictationButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const elapsed = useElapsedMs(stage === "recording" ? startedAt : null);
  if (stage === "recording") {
    const stop = uiText("speech.dictation.stop");
    return (
      <button
        type="button"
        className="cx-composer-ctl cx-bar-pill cx-dictation-pill cx-press"
        aria-label={stop}
        title={stop}
        onClick={onToggle}
        style={{
          flex: "0 0 auto",
          border: `1px solid ${palette.accentSoft}`,
          background: palette.accentSoft,
          color: palette.accent,
          ...sizeStyle("label", "medium")
        }}
      >
        <span
          aria-hidden
          style={{
            width: STOP_SQUARE,
            height: STOP_SQUARE,
            borderRadius: radii.glyph,
            background: palette.accent
          }}
        />
        <span style={{ fontVariantNumeric: "tabular-nums" }}>{dictationElapsedText(elapsed)}</span>
      </button>
    );
  }
  if (stage === "starting" || stage === "transcribing") {
    const label =
      stage === "transcribing"
        ? uiText("speech.dictation.transcribing")
        : uiText("chat.dictation.dictate");
    return (
      <button
        type="button"
        className="cx-composer-ctl cx-bar-btn"
        aria-label={label}
        title={label}
        // Starting can be given up (the terms dialog may be waiting); the runtime's answer cannot.
        disabled={stage === "transcribing"}
        onClick={onToggle}
        style={{ border: "none", background: "transparent" }}
      >
        <Spinner size="small" tone="muted" />
      </button>
    );
  }
  return (
    <ComposerBarButton
      mode={mode}
      glyph="microphone"
      label={uiText("chat.dictation.dictate")}
      help={unavailableReason ?? uiText("chat.dictation.dictate")}
      disabled={unavailableReason !== null}
      onClick={onToggle}
    />
  );
}
