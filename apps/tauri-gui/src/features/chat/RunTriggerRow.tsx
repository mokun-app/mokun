/**
 * The first row of an agent's run chat: in place of the user
 * message, a TRIGGER label over a bubble that says what started the run —
 * the schedule (and a catch-up), the new files or the `@` text — with a link
 * to the agent's instructions. The run's prompt is the agent's own, so the
 * message's edit / fork actions do not apply to it.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { chatGutter } from "./chat-gutter.js";

/**
 * Leading spacer of the bubble column, as the user bubble's.
 * @provenance design Matches `Spacer(minLength: 80)` of the user row.
 */
const LEADING_SPACER = 80;

/** What the transcript needs to draw the trigger bubble in place of message `messageId`. */
export interface RunTriggerPort {
  messageId: string;
  /** The agent's handle. */
  agent: string;
  glyph: string;
  summary: string;
  detail: string | null;
  /** Opens the agent's editor. */
  onOpenAgent: () => void;
}

export function RunTriggerRow({
  mode,
  trigger
}: {
  mode: ThemeMode;
  trigger: RunTriggerPort;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      data-role="run-trigger"
      style={{
        display: "flex",
        justifyContent: "flex-end",
        padding: `14px ${chatGutter.rowHorizontal}px 16px ${chatGutter.rowHorizontal + LEADING_SPACER}px`
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 6,
          minWidth: 0,
          maxWidth: "100%",
          fontFamily: fontStacks.chrome
        }}
      >
        <Eyebrow mode={mode} style={{ paddingInlineEnd: 4 }}>
          {uiText("agents.run.label")}
        </Eyebrow>
        <div
          dir="auto"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            maxWidth: "100%",
            padding: "10px 14px",
            borderRadius: radii.card,
            background: palette.panelBackground,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.95)}`,
            color: palette.ink,
            ...sizeStyle("body"),
            overflowWrap: "anywhere"
          }}
        >
          <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
            <PhosphorGlyph id={trigger.glyph} size={iconSizes.toolbar} />
          </span>
          <span>
            {trigger.summary}
            {trigger.detail ? (
              <>
                {" · "}
                <strong style={{ fontWeight: weights.semibold }}>{trigger.detail}</strong>
              </>
            ) : null}
          </span>
        </div>
        <button
          type="button"
          onClick={trigger.onOpenAgent}
          style={{ marginInlineEnd: 4, ...sizeStyle("caption", "medium"), color: palette.accent }}
        >
          {uiText("agents.run.link", { agent: trigger.agent })}
        </button>
        <span
          style={{
            maxWidth: 420,
            marginInlineEnd: 4,
            textAlign: "end",
            ...sizeStyle("caption"),
            color: palette.inkMuted
          }}
        >
          {uiText("agents.run.caption")}
        </span>
      </div>
    </div>
  );
}
