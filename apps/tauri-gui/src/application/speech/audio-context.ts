/**
 * The one persistent `AudioContext` of the speech plane: read-aloud, talk playback and the
 * microphone worklet all run in it, so the output device the user picks is one setting and
 * the context is only ever created from the user's click (a context created later may be
 * suspended by the autoplay policy).
 */

export type AudioContextFactory = () => AudioContext;

const defaultFactory: AudioContextFactory = () => new AudioContext({ latencyHint: "interactive" });

let factory: AudioContextFactory = defaultFactory;
let shared: AudioContext | null = null;

/** The shared context, created on first use and resumed when the engine suspended it. */
export function sharedAudioContext(): AudioContext {
  if (shared === null || shared.state === "closed") shared = factory();
  if (shared.state === "suspended") void shared.resume().catch(() => {});
  return shared;
}

/** True when this webview can play and capture audio at all. */
export function audioContextAvailable(): boolean {
  return typeof AudioContext === "function";
}

/** Tests bring their own context; `undefined` restores the real one. */
export function setAudioContextFactoryForTests(next: AudioContextFactory | undefined): void {
  factory = next ?? defaultFactory;
  shared = null;
}

export interface AudioOutputTarget {
  setSinkId?: (sinkId: string | { type: "none" }) => Promise<void>;
}

/**
 * Whether audio can be pointed at an output device (`AudioContext.setSinkId`, Chromium). Asked
 * without a context it looks at the engine, so a settings page can ask without creating one.
 */
export function supportsOutputDevice(context?: AudioContext): boolean {
  const target: object | undefined =
    context ?? (typeof AudioContext === "function" ? AudioContext.prototype : undefined);
  return typeof (target as AudioOutputTarget | undefined)?.setSinkId === "function";
}

/** Points the shared context at output device `deviceId` ("" = the default); false when unsupported or refused. */
export async function setOutputDevice(deviceId: string): Promise<boolean> {
  const context = sharedAudioContext() as AudioContext & AudioOutputTarget;
  if (typeof context.setSinkId !== "function") return false;
  try {
    await context.setSinkId(deviceId);
    return true;
  } catch {
    return false;
  }
}
