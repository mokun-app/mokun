/**
 * One pin of the comment sidebar: its marker badge, where it sits, a status
 * chip, its text and the actions that fit its state. The chip comes from
 * `design-comment-status.ts`; the actions are the sidebar's own callbacks.
 */

import type { JSX } from "react";
import type { DesignPin } from "../../domain/design-catalog.js";
import { motionMomentText } from "../../domain/design-motion.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip, type ChipTone } from "../../ui/primitives/Chip.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { PinStatus } from "./design-comment-status.js";

export interface DesignCommentCardProps {
  mode: ThemeMode;
  pin: DesignPin;
  /** The marker the page shows; null: the pin's element is no longer on the page. */
  number: number | null;
  status: PinStatus;
  sending: boolean;
  onResolve: () => void;
  onReopen: () => void;
  onRemove: () => void;
  /** Absent: the pin cannot be sent on its own. */
  onSend?: (() => void) | undefined;
}

/**
 * Side of a card's small icon buttons.
 * @provenance design
 */
const SMALL_BUTTON = 24;

function statusText(status: PinStatus): string {
  switch (status) {
    case "note":
      return uiText("design.comments.statusNote");
    case "sent":
      return uiText("design.comments.statusSent");
    case "working":
      return uiText("design.comments.statusWorking");
    case "queued":
      return uiText("design.comments.statusQueued");
    case "resolved":
      return uiText("design.comments.statusResolved");
  }
}

/** The teardrop badge: a circle with one sharp corner, numbered like the page's marker. */
function PinBadge(props: {
  mode: ThemeMode;
  number: number | null;
  resolved: boolean;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const tone = props.resolved ? palette.success : palette.accent;
  return (
    <span
      aria-label={
        props.number !== null ? uiText("design.comments.pin", { number: props.number }) : undefined
      }
      style={{
        flexShrink: 0,
        width: 24,
        height: 24,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "50% 50% 50% 0",
        border: `1.5px solid ${tone}`,
        background: withAlpha(tone, 0.12),
        color: tone,
        ...sizeStyle("badge", "bold")
      }}
    >
      {props.resolved ? <PhosphorGlyph id="check" size={iconSizes.tiny} /> : (props.number ?? "")}
    </span>
  );
}

const STATUS_TONE: Record<PinStatus, ChipTone> = {
  note: "neutral",
  sent: "neutral",
  working: "accent",
  queued: "neutral",
  resolved: "success"
};

export function DesignCommentCard(props: DesignCommentCardProps): JSX.Element {
  const { mode, pin, status } = props;
  const sendAgain = uiAction("design.sendAgain");
  const palette = paletteFor(mode);
  const moment = motionMomentText(pin);
  const where = [
    moment,
    pin.anchor.label,
    props.number === null && !pin.resolved ? uiText("design.comments.detached") : ""
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article
      style={{
        display: "grid",
        gap: 6,
        padding: "10px 12px",
        borderRadius: radii.card,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        background: withAlpha(palette.panelMuted, 0.5)
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <PinBadge mode={mode} number={props.number} resolved={pin.resolved} />
        <span
          title={where}
          style={{
            flex: 1,
            minWidth: 0,
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {where}
        </span>
        <Chip mode={mode} size="compact" tone={STATUS_TONE[status]}>
          {statusText(status)}
        </Chip>
      </div>
      <span style={{ ...sizeStyle("body"), color: palette.ink, overflowWrap: "anywhere" }}>
        {pin.text}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
        {status === "note" && props.onSend ? (
          <Button
            mode={mode}
            size="compact"
            variant="secondary"
            disabled={props.sending}
            onClick={props.onSend}
          >
            {uiText("design.comments.askMokun")}
          </Button>
        ) : null}
        <span style={{ flex: 1 }} />
        {status === "sent" && props.onSend ? (
          <ToolbarButton
            mode={mode}
            label={sendAgain.label}
            glyph={sendAgain.glyph}
            size={SMALL_BUTTON}
            glyphSize={iconSizes.caption}
            disabled={props.sending}
            onClick={props.onSend}
          />
        ) : null}
        {pin.resolved ? (
          <ToolbarButton
            mode={mode}
            label={uiText("design.comments.reopen")}
            glyph="arrow-u-up-left"
            size={SMALL_BUTTON}
            glyphSize={iconSizes.caption}
            onClick={props.onReopen}
          />
        ) : (
          <ToolbarButton
            mode={mode}
            label={uiText("design.comments.resolve")}
            glyph="check"
            size={SMALL_BUTTON}
            glyphSize={iconSizes.caption}
            onClick={props.onResolve}
          />
        )}
        <ToolbarButton
          mode={mode}
          label={uiText("design.comments.remove")}
          glyph="trash"
          size={SMALL_BUTTON}
          glyphSize={iconSizes.caption}
          onClick={props.onRemove}
        />
      </div>
    </article>
  );
}
