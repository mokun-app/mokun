/** The pieces of the talk screen that hold their own state or a block of markup: the being, the notes, the announcements. */

import type { CSSProperties, JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { TalkBeingPhase } from "../../domain/talk-being.js";
import { talkNoticeText } from "../../application/speech/speech-copy.js";
import type { TalkModeState } from "../../application/speech/talk-types.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { TalkBeing } from "./TalkBeing.js";
import { TalkNote } from "./TalkNote.js";
import { BEING_SIZE } from "./talk-screen-model.js";

/** The being's frame as a multiple of the orb: its apricot glow reaches about half an orb below it. @provenance design */
const BEING_ROOM = 1.5;

/** What a screen reader hears: each phase, and what was said on the hand-over to the answer. */
export function usePhaseAnnouncement(
  phase: TalkBeingPhase,
  phaseText: string,
  words: string
): string {
  const [text, setText] = useState(phaseText);
  const previous = useRef(phase);
  useEffect(() => {
    const handedOver = previous.current === "listening" && phase === "thinking" && words !== "";
    previous.current = phase;
    setText(handedOver ? `${uiText("talk.screen.youSaid", { words })} ${phaseText}` : phaseText);
  }, [phase, phaseText, words]);
  return text;
}

/** The being, redrawn with the answer's loudness while it speaks. */
function LiveBeing({ phase, level }: { phase: TalkBeingPhase; level: () => number }): JSX.Element {
  const [loudness, setLoudness] = useState(0);
  const read = useRef(level);
  read.current = level;
  useEffect(() => {
    if (phase !== "speaking") return;
    let frame = 0;
    const tick = (): void => {
      const next = Math.round(read.current() * 100) / 100;
      setLoudness((previous) => (previous === next ? previous : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase]);
  return <TalkBeing phase={phase} level={loudness} size={BEING_SIZE} />;
}

/** The being in its frame; while the answer is spoken it is a button that cuts the answer off. */
export function TalkBeingFrame({
  phase,
  size,
  level,
  onInterrupt
}: {
  phase: TalkBeingPhase;
  size: number;
  level: () => number;
  onInterrupt: () => void;
}): JSX.Element {
  const fit = { "--tk-fit": size / BEING_SIZE } as CSSProperties;
  return (
    <div
      className="cx-talk-being-frame"
      style={{ width: size * BEING_ROOM, height: size * BEING_ROOM }}
    >
      {phase === "speaking" ? (
        <button
          type="button"
          className="cx-talk-being-fit"
          aria-label={uiText("talk.screen.interrupt")}
          title={uiText("talk.screen.interrupt")}
          style={fit}
          onClick={onInterrupt}
        >
          <LiveBeing phase={phase} level={level} />
        </button>
      ) : (
        <div className="cx-talk-being-fit" style={fit}>
          <LiveBeing phase={phase} level={level} />
        </div>
      )}
    </div>
  );
}

/** Standing facts of the session as quiet captions; only a text that did not go through is a warning. */
export function TalkNotes({
  mode,
  state,
  speaking
}: {
  mode: ThemeMode;
  state: TalkModeState;
  speaking: boolean;
}): JSX.Element {
  return (
    <>
      {state.caption.answerQueued ? (
        <TalkNote mode={mode} glyph="clock" text={uiText("talk.screen.queued")} />
      ) : null}
      {state.notice ? (
        <TalkNote
          mode={mode}
          glyph={state.notice.kind === "submit-failed" ? "warning" : "info"}
          text={talkNoticeText(state.notice)}
          warning={state.notice.kind === "submit-failed"}
        />
      ) : null}
      {speaking && state.halfDuplex ? (
        <TalkNote mode={mode} glyph="cursor-click" text={uiText("talk.screen.interrupt")} />
      ) : null}
    </>
  );
}
