/**
 * Talk mode's controls, where the composer sits: the round buttons on top, one quiet line of
 * pills below (voice, pace and the chat's model pick) and the disclosure that the voice is
 * synthetic. An approval or a question that waits stays reachable above them. Swift `TalkDock`.
 */

import type { JSX, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, sizeStyle, typeScale, type ThemeMode } from "../../ui/theme/tokens.js";
import { useTalkMode } from "../../application/speech/use-talk-mode.js";
import {
  orderedVoices,
  speedOptions,
  speedSelection,
  voiceLabel,
  voicesSpeaking
} from "../../application/speech/speech-voices.js";
import { uiText } from "../../i18n/ui-text.js";
import { ComposerDock, type DockSections } from "../chat/ComposerDock.js";
import type { ComposerPrompts } from "../interactions/ComposerPromptCards.js";
import { TalkMenuPill } from "./TalkMenuPill.js";
import { TalkRoundButton } from "./TalkRoundButton.js";
import { TalkTypeField } from "./TalkTypeField.js";
import "./talk-screen.css";

export interface TalkFooterProps {
  mode: ThemeMode;
  /** The chat's pending approval or question, hosted above the controls. */
  prompts?: ComposerPrompts | undefined;
  /** The composer's Model · Thinking chip, so the model can change mid-conversation. */
  modelPick?: ReactNode;
}

function promptSections(prompts: ComposerPrompts | undefined): DockSections {
  const sections: DockSections = {};
  if (prompts?.permission) {
    sections.permission = {
      tab: { glyph: "lock", label: uiText("composer.dockPermission") },
      body: prompts.permission
    };
  }
  if (prompts?.userInput) {
    sections.input = {
      tab: { glyph: "chat-text", label: uiText("composer.dockQuestion") },
      body: prompts.userInput
    };
  }
  return sections;
}

export function TalkFooter({ mode, prompts, modelPick }: TalkFooterProps): JSX.Element {
  const talk = useTalkMode();
  const { state } = talk;
  const palette = paletteFor(mode);
  const [typing, setTyping] = useState(false);
  const footer = useRef<HTMLDivElement | null>(null);
  // The composer is hidden while talk runs: keyboard focus lands on End, so Space / Enter ends it.
  useEffect(() => footer.current?.querySelector<HTMLElement>("[data-talk-end]")?.focus(), []);
  const speech = state.speech;
  const voices = speech ? voicesSpeaking(speech.voices, state.locale) : [];
  return (
    <div ref={footer} style={{ padding: "8px 24px 12px" }} data-talk-footer="">
      <div style={windowAxisColumnStyle(typeScale.composerMaxWidth)}>
        <div className="cx-talk-prompts">
          <ComposerDock mode={mode} sections={promptSections(prompts)} />
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            padding: "8px 0"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <TalkRoundButton
              mode={mode}
              glyph={state.muted ? "microphone-slash" : "microphone"}
              label={uiText(state.muted ? "talk.dock.unmute" : "talk.dock.mute")}
              pressed={state.muted}
              onClick={talk.toggleMute}
            />
            <TalkRoundButton
              mode={mode}
              glyph="keyboard"
              label={uiText("talk.dock.typeInstead")}
              pressed={typing}
              onClick={() => setTyping((open) => !open)}
            />
            <Button mode={mode} variant="primary" size="hero" data-talk-end="" onClick={talk.stop}>
              {uiText("talk.dock.end")}
            </Button>
          </div>
          {typing ? (
            <TalkTypeField
              mode={mode}
              onSubmit={talk.submitText}
              onClose={() => setTyping(false)}
            />
          ) : null}
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {voices.length > 1 ? (
              <TalkMenuPill
                mode={mode}
                label={uiText("talk.dock.voice")}
                glyph="waveform"
                value={speech?.settings.voiceId ?? ""}
                options={[
                  { value: "", label: uiText("talk.dock.automatic") },
                  ...orderedVoices(voices).map((voice) => ({
                    value: voice.id,
                    label: voiceLabel(voice)
                  }))
                ]}
                onSelect={(value) => void talk.selectVoice(value === "" ? null : value)}
              />
            ) : null}
            {speech ? (
              <TalkMenuPill
                mode={mode}
                label={uiText("talk.dock.speed")}
                glyph="gauge"
                value={String(speedSelection(speech.settings.speed))}
                options={speedOptions(speech.settings.speed).map((option) => ({
                  value: String(option.value),
                  label: option.label
                }))}
                onSelect={(value) => void talk.selectSpeed(Number(value))}
              />
            ) : null}
            {modelPick}
          </div>
          <span style={{ ...sizeStyle("sectionLabel"), color: palette.inkMuted }}>
            {uiText("talk.dock.synthetic")}
          </span>
        </div>
      </div>
    </div>
  );
}
