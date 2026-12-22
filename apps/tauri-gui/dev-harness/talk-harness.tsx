/**
 * Dev-only page for talk mode's screen, without a microphone or a runtime: vite dev serves
 * `/dev-harness/talk.html`; the production build only takes `index.html`. Query:
 * `theme=light|dark`, `phase=listening|thinking|speaking`, `said=<n>` (how many sentences of
 * the answer have been heard). Invented data.
 */

import { createRoot } from "react-dom/client";
import { EMPTY_CAPTION } from "../src/application/speech/talk-caption.js";
import type { TalkModeState } from "../src/application/speech/talk-types.js";
import { talkController } from "../src/application/speech/speech-defaults.js";
import {
  bindSpeechRuntime,
  type SpeechRuntimePort
} from "../src/application/speech/speech-runtime.js";
import { TALK_BEING_PHASES } from "../src/domain/talk-being.js";
import type { TalkState } from "../src/domain/talk-state.js";
import { TalkStage } from "../src/features/talk/TalkStage.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const phase = TALK_BEING_PHASES.find((name) => name === params.get("phase")) ?? "listening";
const said = Number(params.get("said") ?? 0);
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;height:100vh;display:flex;flex-direction:column;background:${paletteFor(mode).windowBackground}`;
document.getElementById("root")!.style.cssText = "flex:1;display:flex;flex-direction:column";

const SENTENCES = ["About an hour, somewhere warm. ", "It is ready when it has doubled in size."];
const ANSWER = SENTENCES.join("");
const chunkBoundaries = SENTENCES.map((_, i) => SENTENCES.slice(0, i + 1).join("").length);

const session: TalkModeState = {
  stage: "running",
  muted: false,
  failure: null,
  notice: null,
  availability: { kind: "available" },
  sessionId: "chat-1",
  streamId: "talk-1",
  locale: "en-US",
  halfDuplex: false,
  microphoneHold: "none",
  playing: phase === "speaking",
  caption: { ...EMPTY_CAPTION, chunkBoundaries, heardEnd: chunkBoundaries[said - 1] ?? 0 },
  speech: null
};
const talk: TalkState = {
  phase: phase === "idle" ? "listening" : phase,
  locale: "en-US",
  output: "audio",
  streamId: "talk-1",
  startedAt: 1000,
  lastUserText: phase === "listening" ? undefined : "How long does the pizza dough have to rest?",
  status: undefined,
  statusIcon: undefined,
  interruptedMessageId: undefined
};

const controller = talkController();
controller.getState = () => session;
controller.levels = () => ({ input: 0.5, output: phase === "speaking" ? 0.6 : 0 });
const port: Pick<SpeechRuntimePort, "talkState" | "subscribe"> = {
  talkState: () => talk,
  subscribe: () => () => {}
};
bindSpeechRuntime(port as SpeechRuntimePort);

createRoot(document.getElementById("root")!).render(
  <TalkStage
    mode={mode}
    streamingText={phase === "speaking" ? ANSWER : null}
    messages={[]}
    awaitsAnswer={false}
  />
);
