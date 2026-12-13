/**
 * The answer as flowing paragraphs on a centered axis. The stretch being spoken stands in ink
 * and semibold inside its paragraph, what was said before it is dimmed, what is still to come
 * is muted. The view follows the voice; scrolling by hand pauses that until the next stretch
 * or the jump button. Swift `TalkLyricsView`.
 */

import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  roleStyle,
  typeScale,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  paragraphContaining,
  splitTalkParagraph,
  type TalkParagraph,
  type TalkSpan
} from "./talk-lyrics.js";

/** The jump button's diameter. @provenance design */
const JUMP_SIZE = 36;

export interface TalkLyricsProps {
  mode: ThemeMode;
  paragraphs: readonly TalkParagraph[];
  span: TalkSpan | null;
  /** The turn is over: all of it has been said. */
  settled: boolean;
}

export function TalkLyrics({ mode, paragraphs, span, settled }: TalkLyricsProps): JSX.Element {
  const palette = paletteFor(mode);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [following, setFollowing] = useState(true);
  const current = span === null ? null : paragraphContaining(paragraphs, span.start);

  const follow = useCallback((): void => {
    const box = scroller.current;
    const target =
      current === null ? null : box?.querySelector<HTMLElement>(`[data-paragraph="${current}"]`);
    if (!box || !target) return;
    const top = target.offsetTop - (box.clientHeight - target.offsetHeight) / 2;
    if (typeof box.scrollTo === "function") {
      box.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    } else {
      box.scrollTop = top;
    }
  }, [current]);

  useEffect(() => {
    setFollowing(true);
    follow();
  }, [current, follow]);
  useEffect(() => {
    if (following) follow();
  }, [paragraphs.length, following, follow]);

  const run = (text: string, color: string, weight: "regular" | "semibold"): JSX.Element | null =>
    text === "" ? null : (
      <span
        style={{ color, fontWeight: weight === "semibold" ? weights.semibold : weights.regular }}
      >
        {text}
      </span>
    );
  const heard = settled ? palette.ink : withAlpha(palette.ink, opacity.faint);

  return (
    <div className="cx-talk-lyrics">
      <div
        ref={scroller}
        className="cx-talk-lyrics-scroll"
        onWheel={() => setFollowing(false)}
        onTouchMove={() => setFollowing(false)}
        style={{ padding: "32px 24px" }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {paragraphs.map((paragraph) => {
            const bounds = settled
              ? { start: paragraph.start, end: paragraph.end }
              : (span ?? { start: paragraph.end, end: paragraph.end });
            const parts = splitTalkParagraph(paragraph, bounds.start, bounds.end);
            return (
              <p
                key={paragraph.id}
                data-paragraph={paragraph.id}
                style={{
                  ...roleStyle("heading", "inherit"),
                  lineHeight: 1 + typeScale.answerLineSpacing
                }}
              >
                {run(parts.before, heard, "regular")}
                {run(parts.within, palette.ink, settled ? "regular" : "semibold")}
                {run(parts.after, palette.inkMuted, "regular")}
              </p>
            );
          })}
        </div>
      </div>
      {!following && span !== null ? (
        <div className="cx-talk-lyrics-jump cx-pop-in">
          <ToolbarButton
            mode={mode}
            label={uiText("talk.screen.jump")}
            glyph="arrow-line-down"
            glyphSize={iconSizes.toolbar}
            size={JUMP_SIZE}
            onClick={() => {
              setFollowing(true);
              follow();
            }}
            style={{ borderRadius: radii.pill, background: palette.panelMuted }}
          />
        </div>
      ) : null}
    </div>
  );
}
