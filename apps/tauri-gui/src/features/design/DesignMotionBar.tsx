/**
 * The transport of a motion page in the Design preview: play / pause, a
 * scrubber over the film with a mark per scene (named on hover, a click goes
 * there) and the time against the film's length. It only draws what the page
 * agent reports and says what the reader asked for (`use-design-frame.ts`):
 * while a drag is on, the thumb follows the pointer, every other moment it
 * follows the film. The range input is the native one, so the keyboard and
 * the screen reader get a slider for free.
 */

import { useState, type JSX } from "react";
import type { DesignPreviewMotionCommand } from "@mokun/runtime/design-preview-agent";
import {
  formatMotionTime,
  motionMarkLeft,
  motionSceneAt,
  type DesignFilmMark,
  type DesignMotionState
} from "../../domain/design-motion.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  opacity,
  paletteFor,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/**
 * A native range thumb's width in the webviews the app runs on (Chromium and
 * WebKit draw 16 px by default): the marks sit between half a thumb from each end.
 * @provenance external
 */
const RANGE_THUMB_PX = 16;

/**
 * The scrubber's step in seconds: the tenth the time is shown in, so a key press moves one visible
 * step and a pin's time is one the reader saw.
 * @provenance design
 */
const MOTION_SCRUB_STEP = 0.1;

export interface DesignMotionBarProps {
  mode: ThemeMode;
  motion: DesignMotionState;
  onGo: (command: DesignPreviewMotionCommand) => void;
  /** Open comments with a moment: numbered marks under the scenes, a click seeks there. */
  marks?: readonly DesignFilmMark[] | undefined;
  onMark?: ((mark: DesignFilmMark) => void) | undefined;
}

export function DesignMotionBar(props: DesignMotionBarProps): JSX.Element {
  const { mode, motion, onGo } = props;
  const palette = paletteFor(mode);
  // The thumb while the reader drags (or steps with the keyboard); null: it follows the film.
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = Math.min(motion.duration, scrub ?? motion.time);
  const scene = motionSceneAt(motion, shown);
  const time = formatMotionTime(shown);
  const duration = formatMotionTime(motion.duration);
  const endScrub = (): void => setScrub(null);
  const timeStyle = {
    ...sizeStyle("caption"),
    color: palette.inkSecondary,
    fontVariantNumeric: "tabular-nums",
    minWidth: "7ch",
    flexShrink: 0
  } as const;
  return (
    <div
      role="group"
      aria-label={uiText("designMotion.label")}
      data-design-motion-bar=""
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        flexShrink: 0,
        borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
      }}
    >
      <ToolbarButton
        mode={mode}
        label={motion.playing ? uiText("designMotion.pause") : uiText("designMotion.play")}
        glyph={motion.playing ? "pause" : "play"}
        onClick={() => onGo({ command: motion.playing ? "pause" : "play" })}
      />
      <span style={{ ...timeStyle, textAlign: "right" }}>{time}</span>
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <input
          type="range"
          aria-label={uiText("designMotion.position")}
          aria-valuetext={
            scene
              ? uiText("designMotion.positionScene", { time, duration, scene })
              : uiText("designMotion.positionValue", { time, duration })
          }
          min={0}
          max={motion.duration}
          step={MOTION_SCRUB_STEP}
          value={shown}
          style={{ width: "100%", margin: 0, accentColor: palette.accentFill }}
          onChange={(event) => {
            const next = Number(event.target.value);
            setScrub(next);
            onGo({ command: "seek", time: next });
          }}
          onPointerUp={endScrub}
          onPointerCancel={endScrub}
          onKeyUp={endScrub}
          onBlur={endScrub}
        />
        {motion.scenes.length > 0 ? (
          <div style={{ position: "relative", height: 8 }}>
            {motion.scenes.map((mark) => (
              <button
                key={`${mark.id}@${mark.at}`}
                type="button"
                title={`${mark.id} · ${formatMotionTime(mark.at)}`}
                aria-label={uiText("designMotion.scene", {
                  scene: mark.id,
                  time: formatMotionTime(mark.at)
                })}
                onClick={() => onGo({ command: "seek", time: mark.at })}
                style={{
                  position: "absolute",
                  top: 0,
                  left: motionMarkLeft(mark.at, motion.duration, RANGE_THUMB_PX),
                  width: 8,
                  height: 8,
                  marginLeft: -4,
                  padding: 0,
                  border: 0,
                  background: "transparent",
                  cursor: "default",
                  display: "flex",
                  justifyContent: "center"
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 2,
                    height: 8,
                    background: scene === mark.id ? palette.accentFill : palette.inkMuted
                  }}
                />
              </button>
            ))}
          </div>
        ) : null}
        {props.marks && props.marks.length > 0 ? (
          <FilmMarks
            mode={mode}
            marks={props.marks}
            duration={motion.duration}
            onPick={(mark) => {
              onGo({ command: "seek", time: mark.at });
              props.onMark?.(mark);
            }}
          />
        ) : null}
      </div>
      <span style={timeStyle}>{duration}</span>
    </div>
  );
}

/**
 * Side of a comment mark on the scrubber.
 * @provenance design
 */
const MARK_SIZE = 16;

/**
 * The comments' marks in a row of their own below the scenes: never over the range input, so the
 * thumb is never covered, and the row itself takes no pointer, so only a mark does.
 */
function FilmMarks(props: {
  mode: ThemeMode;
  marks: readonly DesignFilmMark[];
  duration: number;
  onPick: (mark: DesignFilmMark) => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div style={{ position: "relative", height: MARK_SIZE, pointerEvents: "none" }}>
      {props.marks.map((mark) => (
        <button
          key={mark.id}
          type="button"
          title={uiText("designMotion.comment", {
            number: mark.n,
            time: formatMotionTime(mark.at)
          })}
          aria-label={uiText("designMotion.comment", {
            number: mark.n,
            time: formatMotionTime(mark.at)
          })}
          onClick={() => props.onPick(mark)}
          style={{
            position: "absolute",
            top: 0,
            left: motionMarkLeft(mark.at, props.duration, RANGE_THUMB_PX),
            width: MARK_SIZE,
            height: MARK_SIZE,
            marginLeft: -MARK_SIZE / 2,
            padding: 0,
            border: `1px solid ${withAlpha(palette.accentFill, opacity.faint)}`,
            borderRadius: "50%",
            // Swift `markerBadge`: the accent tint laid over the panel, not a solid fill.
            background: `linear-gradient(${withAlpha(palette.accent, opacity.tint)}, ${withAlpha(palette.accent, opacity.tint)}), ${palette.panelBackground}`,
            color: palette.accent,
            fontVariantNumeric: "tabular-nums",
            ...sizeStyle("badge", "semibold"),
            cursor: "default",
            pointerEvents: "auto"
          }}
        >
          {mark.n}
        </button>
      ))}
    </div>
  );
}
