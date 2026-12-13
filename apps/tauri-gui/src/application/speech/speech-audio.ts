/** Brings the speech plane's audio up from a user's click: the shared context, on the output device they picked. */

import { setOutputDevice, sharedAudioContext } from "./audio-context.js";
import { OUTPUT_DEVICE_KEY, readDevicePreference } from "./speech-devices.js";

/** Call synchronously from the click that starts read-aloud or talk mode (autoplay policy). */
export function prepareSpeechAudio(): void {
  sharedAudioContext();
  const saved = readDevicePreference(OUTPUT_DEVICE_KEY);
  if (saved) void setOutputDevice(saved);
}
