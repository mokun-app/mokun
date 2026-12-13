/**
 * Talk mode's screen, over the chat column while a spoken conversation runs: the being, what it
 * is doing, the user's last words and the answer as it is spoken. The controls sit where the
 * composer does (`TalkFooter`). The runtime owns the phase; the conversation lands in the chat
 * as normal messages. Swift `TalkModeView`.
 */

import type { JSX } from "react";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { Icon } from "../../ui/icons/Icon.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import {
  paletteFor,
  roleStyle,
  sizeStyle,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { useEndTalkOnUnmount, useTalkMode } from "../../application/speech/use-talk-mode.js";
import { uiText } from "../../i18n/ui-text.js";
import { TalkLyrics } from "./TalkLyrics.js";
import { TalkBeingFrame, TalkNotes, usePhaseAnnouncement } from "./TalkStageParts.js";
import { talkCurrentSpan, talkParagraphs } from "./talk-lyrics.js";
import {
  talkAnswerSettled,
  talkAnswerText,
  talkBeingSize,
  talkEscapeAction,
  talkPhaseText
} from "./talk-screen-model.js";
import "./talk-screen.css";

/** The text column's width. @provenance design */
const TEXT_WIDTH = 640;
/** The phase line's fixed height, so a changing label never moves the stage. @provenance design */
const PHASE_LINE_HEIGHT = 24;

export interface TalkStageProps {
  mode: ThemeMode;
  /** The live text of the answer being written (`stream.streamingText`). */
  streamingText: string | null;
  /** The chat's messages (`stream.messages`): the answer of this session once it is done. */
  messages: ReadonlyArray<unknown>;
  /** An approval or a question waits in the dock: the run is not stuck, it waits for the user. */
  awaitsAnswer: boolean;
}

export function TalkStage({
  mode,
  streamingText,
  messages,
  awaitsAnswer
}: TalkStageProps): JSX.Element {
  const talk = useTalkMode();
  useEndTalkOnUnmount();
  const { state, runtime, phase } = talk;
  const palette = paletteFor(mode);
  const answer = talkAnswerText({ streamingText, messages, runtime, phase });
  const paragraphs = talkParagraphs(answer);
  const hasAnswer = paragraphs.length > 0;
  const settled = talkAnswerSettled(phase);
  const span = settled
    ? null
    : talkCurrentSpan(answer, state.caption.chunkBoundaries, state.caption.heardEnd);
  const size = talkBeingSize(answer);
  const phaseText = talkPhaseText({ stage: state.stage, phase, awaitsAnswer });
  const userWords = runtime?.lastUserText ?? "";
  const welcome = runtime !== null && userWords === "" && !hasAnswer;
  const speaking = phase === "speaking";

  // Escape stops the answer while it is spoken and ends the conversation otherwise; a menu
  // or field that is open takes the key first.
  useDismissable(null, {
    onEscape: () => (talkEscapeAction(phase) === "interrupt" ? talk.interrupt() : talk.stop())
  });

  const announcement = usePhaseAnnouncement(phase, phaseText, userWords);

  return (
    <div
      data-talk-stage=""
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        padding: "8px 24px 16px",
        boxSizing: "border-box"
      }}
    >
      <div
        style={{
          ...windowAxisColumnStyle(typeScale.composerMaxWidth),
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: hasAnswer ? "flex-start" : "center"
        }}
      >
        <TalkBeingFrame
          phase={phase}
          size={size}
          level={() => talk.levels().being}
          onInterrupt={talk.interrupt}
        />
        <div
          aria-hidden="true"
          style={{
            height: PHASE_LINE_HEIGHT,
            marginBottom: 20,
            display: "flex",
            alignItems: "center",
            ...sizeStyle("caption", "medium"),
            color:
              phase === "listening" || phase === "interrupted" ? palette.accent : palette.inkMuted
          }}
        >
          <span key={phaseText} className="cx-row-in">
            {phaseText}
          </span>
        </div>
        <div role="status" aria-live="polite" className="cx-talk-sr">
          {announcement}
        </div>
        <div
          style={{
            width: "100%",
            maxWidth: TEXT_WIDTH,
            flex: hasAnswer ? 1 : undefined,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            textAlign: "center"
          }}
        >
          {userWords !== "" ? (
            <div
              className="cx-row-in"
              style={{
                ...sizeStyle("sectionTitle"),
                color: palette.inkMuted,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden"
              }}
            >
              {userWords}
            </div>
          ) : null}
          {hasAnswer ? (
            <TalkLyrics mode={mode} paragraphs={paragraphs} span={span} settled={settled} />
          ) : welcome ? (
            <div
              className="cx-row-in"
              style={{ ...roleStyle("heading", "inherit"), color: palette.inkMuted }}
            >
              {uiText("talk.screen.welcome")}
            </div>
          ) : null}
          {runtime?.status ? (
            <Chip mode={mode} style={{ maxWidth: "100%" }}>
              <Icon id={runtime.statusIcon ?? "tool"} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{runtime.status}</span>
            </Chip>
          ) : null}
          <TalkNotes mode={mode} state={state} speaking={speaking} />
        </div>
      </div>
    </div>
  );
}
