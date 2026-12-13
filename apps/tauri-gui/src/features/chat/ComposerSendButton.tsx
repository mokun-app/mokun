/**
 * The bar's trailing slot (`composer-send-state.ts` decides which control):
 * a muted arrow while there is nothing to send, the apricot send circle when
 * ready, and while a run generates a Stop circle — a raised well with a filled
 * ink square, never red — beside a labeled "Queue ⏎" pill once there is text
 * to queue. A stop in flight is a spinner.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  accentSurface,
  fontStacks,
  paletteFor,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { sendControl } from "./composer-send-state.js";
import { CrossFade } from "./CrossFade.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerSendButtonProps {
  mode: ThemeMode;
  generating: boolean;
  stopping: boolean;
  sendable: boolean;
  connected: boolean;
  /** Why the arrow is dim, when the field cannot say (the start view without a folder). */
  disabledTitle?: string | undefined;
  onSend: () => void;
  onStop: () => void;
}

/**
 * Side of the filled stop square, just under the send arrow's visual height.
 * @provenance design — a deliberate mark size, not tuned.
 */
const STOP_SQUARE = 7.5;

export function ComposerSendButton(props: ComposerSendButtonProps): JSX.Element {
  const control = sendControl(props);
  // The trailing slot swaps in place: the send arrow and the stop control cross-fade; stopping and
  // queueing change the stop control itself, so it stays the same button.
  return (
    <span className="cx-send-slot">
      <CrossFade
        id={control === "disabled" || control === "ready" ? "send" : "stop"}
        ghostStyle={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end" }}
      >
        <SendControls {...props} />
      </CrossFade>
    </span>
  );
}

function SendControls({
  mode,
  generating,
  stopping,
  sendable,
  connected,
  disabledTitle,
  onSend,
  onStop
}: ComposerSendButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const control = sendControl({ generating, stopping, sendable });

  if (control === "disabled" || control === "ready") {
    const ready = control === "ready";
    return (
      <button
        type="button"
        aria-label={uiText("chat.send.send")}
        title={
          !ready && disabledTitle
            ? disabledTitle
            : connected
              ? uiText("chat.send.send")
              : uiText("chat.send.disconnected")
        }
        disabled={!ready}
        onClick={onSend}
        className="cx-composer-ctl cx-spring cx-send"
        style={{
          border: "none",
          ...(ready
            ? { color: palette.onAccent, ...accentSurface(palette) }
            : { color: palette.inkMuted, background: palette.panelMuted })
        }}
      >
        <PhosphorGlyph id="arrow-up" size={iconSizes.toolbar} />
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label={uiText("chat.send.stop")}
        title={stopping ? uiText("chat.send.stopping") : uiText("chat.send.stop")}
        disabled={stopping}
        onClick={onStop}
        className="cx-composer-ctl cx-spring cx-send-stop"
        style={{
          color: palette.onAccent,
          border: "none",
          ...accentSurface(palette),
          // The stop control is never dimmed like a disabled plain button.
          opacity: 1
        }}
      >
        {control === "stopping" ? (
          <Spinner size="mini" tone="inherit" />
        ) : (
          <span
            aria-hidden="true"
            style={{
              width: STOP_SQUARE,
              height: STOP_SQUARE,
              borderRadius: radii.tick,
              background: "currentColor"
            }}
          />
        )}
      </button>
      {control === "stop-queue" ? (
        <button
          type="button"
          aria-label={uiText("chat.send.queue")}
          title={uiText("chat.send.queueHint")}
          onClick={onSend}
          className="cx-composer-ctl cx-pop-in cx-queue-pill"
          style={{
            border: "none",
            color: palette.onAccent,
            fontFamily: fontStacks.chrome,
            ...sizeStyle("caption", "bold"),
            ...accentSurface(palette)
          }}
        >
          <PhosphorGlyph id="clock" size={iconSizes.control} />
          {uiText("composer.queue")}
          <kbd
            aria-hidden="true"
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("micro"),
              padding: "2px 4px",
              borderRadius: radii.badge,
              border: `1px solid ${palette.onAccent}`,
              opacity: 0.7
            }}
          >
            ⏎
          </kbd>
        </button>
      ) : null}
    </>
  );
}
