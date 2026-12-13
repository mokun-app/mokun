/** The microphones (the shell's where it captures) or speakers, kept current while a settings page is open. */

import { useEffect, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  listAudioDevices,
  watchAudioDevices,
  type AudioDevice
} from "../../application/speech/mic-capture.js";
import { listInputDevices } from "../../application/speech/speech-defaults.js";

/** `refresh` is any value that changes when the list should be read again. */
export function useAudioDevices(
  kind: "audioinput" | "audiooutput",
  refresh: number = 0
): AudioDevice[] {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  useEffect(() => {
    let alive = true;
    const load = (): void => {
      void (kind === "audioinput" ? listInputDevices() : listAudioDevices(kind)).then((list) => {
        if (alive) setDevices(list);
      });
    };
    load();
    const unwatch = watchAudioDevices(load);
    return () => {
      alive = false;
      unwatch();
    };
  }, [kind, refresh]);
  return devices;
}

/** Devices as picker options after the system default; a device without a label (not granted yet) is numbered. */
export function deviceOptions(
  devices: readonly AudioDevice[],
  fallbackName: string
): Array<{ value: string; label: string }> {
  const named = devices
    .filter((device) => device.id !== "default" && device.id !== "")
    .map((device, index) => ({
      value: device.id,
      label: device.label !== "" ? device.label : `${fallbackName} ${index + 1}`
    }));
  return [{ value: "", label: uiText("settings.voice.systemDefault") }, ...named];
}
