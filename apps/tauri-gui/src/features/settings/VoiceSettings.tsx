/**
 * Voice pane — Swift `voiceSection`: how Mokun sounds (the runtime's voice, speed, a sample,
 * the output device, the terms of the bundled models) and which microphone talk mode listens
 * to. The runtime owns the voices and the pick (`speechStatus`); the devices are the webview's.
 * An output picker appears only where the webview can route audio (`setSinkId`); a card
 * shows only where read-aloud exists (`availableSettingsCategories`).
 */

import type { JSX } from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import type { CapabilityState } from "../../domain/capabilities.js";
import { setOutputDevice, supportsOutputDevice } from "../../application/speech/audio-context.js";
import {
  INPUT_DEVICE_KEY,
  OUTPUT_DEVICE_KEY,
  readDevicePreference,
  writeDevicePreference
} from "../../application/speech/speech-devices.js";
import {
  orderedVoices,
  speedOptions,
  speedSelection,
  voiceLabel
} from "../../application/speech/speech-voices.js";
import { useTalkMode } from "../../application/speech/use-talk-mode.js";
import {
  getSpeakingMessageId,
  subscribeSpeakingMessageId,
  toggleReadAloud
} from "../chat/read-aloud.js";
import { uiText } from "../../i18n/ui-text.js";
import { SettingsButton, SettingsMenuRow, SettingsRow } from "./settings-controls.js";
import { SpeechTermsDialog } from "./speech-terms-dialog.js";
import { deviceOptions, useAudioDevices } from "./use-audio-devices.js";

export interface VoiceSettingsProps {
  mode: ThemeMode;
  readAloud: CapabilityState;
}

/** The id the sample plays under, so its button can read Stop while it speaks. */
const PREVIEW_ID = "speech-preview";

function usePreviewing(): boolean {
  return (
    useSyncExternalStore(subscribeSpeakingMessageId, getSpeakingMessageId, () => null) ===
    PREVIEW_ID
  );
}

/** A device pick kept on this machine; "" is the system default. */
function useDevicePick(key: string): [string, (id: string) => void] {
  const [picked, setPicked] = useState(() => readDevicePreference(key) ?? "");
  return [
    picked,
    (id) => {
      writeDevicePreference(key, id === "" ? null : id);
      setPicked(id);
    }
  ];
}

export function VoiceSettings({ mode, readAloud }: VoiceSettingsProps): JSX.Element | null {
  const talk = useTalkMode();
  const palette = paletteFor(mode);
  const previewing = usePreviewing();
  const [showTerms, setShowTerms] = useState(false);
  const [deviceRead, setDeviceRead] = useState(0);
  const inputs = useAudioDevices("audioinput", deviceRead);
  const outputs = useAudioDevices("audiooutput", deviceRead);
  const [input, pickInput] = useDevicePick(INPUT_DEVICE_KEY);
  const [output, pickOutput] = useDevicePick(OUTPUT_DEVICE_KEY);
  const { refreshAvailability } = talk;
  useEffect(() => {
    void refreshAvailability();
    // Once per visit: the runtime's answer is cached on the controller.
  }, []);
  if (!readAloud.available) return null;

  const speech = talk.state.speech;
  const loadFailed = speech === null && talk.state.availability.kind === "unavailable";
  const voices = speech ? orderedVoices(speech.voices) : [];
  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("settings.voice.talkMode")}>
        <SettingsMenuRow
          mode={mode}
          label={uiText("settings.voice.microphone")}
          value={input}
          options={deviceOptions(inputs, uiText("settings.voice.microphone"))}
          onChange={(id) => {
            pickInput(id);
            void talk.setInputDevice(id === "" ? null : id);
          }}
        />
      </SettingsPaneCard>
      <SettingsPaneCard mode={mode} title={uiText("settings.voice.speechOutput")}>
        {voices.length > 0 && speech ? (
          <SettingsMenuRow
            mode={mode}
            label={uiText("settings.voice.voice")}
            value={speech.settings.voiceId ?? ""}
            options={[
              { value: "", label: uiText("talk.dock.automatic") },
              ...voices.map((voice) => ({ value: voice.id, label: voiceLabel(voice) }))
            ]}
            onChange={(value) => void talk.selectVoice(value === "" ? null : value)}
          />
        ) : (
          <SettingsRow
            mode={mode}
            title={uiText("settings.voice.voice")}
            detail={loadFailed ? uiText("settings.voice.voicesFailed") : undefined}
          >
            {speech ? (
              <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
                {uiText("settings.voice.notInstalled")}
              </span>
            ) : null}
          </SettingsRow>
        )}
        {speech ? (
          <SettingsRow mode={mode} title={uiText("settings.voice.speed")}>
            <SegmentedControl
              mode={mode}
              scale="settings"
              label={uiText("settings.voice.speed")}
              value={String(speedSelection(speech.settings.speed))}
              segments={speedOptions(speech.settings.speed).map((option) => ({
                value: String(option.value),
                label: option.label,
                title: option.label
              }))}
              onChange={(value) => void talk.selectSpeed(Number(value))}
            />
          </SettingsRow>
        ) : null}
        <SettingsRow mode={mode} title={uiText("settings.voice.preview")}>
          <SettingsButton
            mode={mode}
            disabled={voices.length === 0}
            onClick={() => toggleReadAloud(PREVIEW_ID, uiText("settings.voice.sample"))}
          >
            {uiText(previewing ? "chat.send.stop" : "settings.voice.playSample")}
          </SettingsButton>
        </SettingsRow>
        {supportsOutputDevice() ? (
          <SettingsMenuRow
            mode={mode}
            label={uiText("settings.voice.output")}
            value={output}
            options={deviceOptions(outputs, uiText("settings.voice.output"))}
            onChange={(id) => {
              pickOutput(id);
              void setOutputDevice(id);
            }}
          />
        ) : null}
        <SettingsRow mode={mode} title={uiText("settings.voice.audioDevices")}>
          <SettingsButton mode={mode} onClick={() => setDeviceRead((read) => read + 1)}>
            {uiText("settings.voice.refresh")}
          </SettingsButton>
        </SettingsRow>
        <SettingsRow mode={mode} title={uiText("settings.voice.terms")}>
          <SettingsButton mode={mode} disabled={speech === null} onClick={() => setShowTerms(true)}>
            {uiText("settings.voice.read")}
          </SettingsButton>
        </SettingsRow>
      </SettingsPaneCard>
      {showTerms && speech ? (
        <SpeechTermsDialog
          mode={mode}
          title={speech.terms.title || uiText("settings.voice.terms")}
          text={speech.terms.text}
          onClose={() => setShowTerms(false)}
        />
      ) : null}
    </>
  );
}
