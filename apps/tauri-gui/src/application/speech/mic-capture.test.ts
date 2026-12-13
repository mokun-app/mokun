import { afterEach, describe, expect, it, vi } from "vitest";
import { setAudioContextFactoryForTests } from "./audio-context.js";
import { FakeAudioContext } from "./fake-audio-context.js";
import { microphoneConstraints, microphoneFailureOf, startMicrophone } from "./mic-capture.js";

describe("microphoneConstraints", () => {
  it("keeps echo cancellation, leaves the speech otherwise raw, asks an ideal mono channel", () => {
    const { audio } = microphoneConstraints();
    expect(audio).toMatchObject({
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 }
    });
    expect(audio).not.toHaveProperty("deviceId");
  });

  it("prefers the remembered device without failing when it is gone", () => {
    expect(microphoneConstraints("dev-7").audio).toMatchObject({ deviceId: { ideal: "dev-7" } });
  });
});

describe("microphoneFailureOf", () => {
  it.each([
    ["NotAllowedError", "permission-denied"],
    ["SecurityError", "permission-denied"],
    ["NotFoundError", "no-microphone"],
    ["OverconstrainedError", "no-microphone"],
    ["NotReadableError", "not-readable"],
    ["AbortError", "not-readable"],
    ["TypeError", "start-failed"]
  ])("maps %s to %s", (name, failure) => {
    expect(microphoneFailureOf(Object.assign(new Error("x"), { name }))).toBe(failure);
  });

  it("maps anything that is not an error object to a generic start failure", () => {
    expect(microphoneFailureOf("nope")).toBe("start-failed");
    expect(microphoneFailureOf(null)).toBe("start-failed");
  });
});

/** The shell's capture as a fake: records what it was asked and lets the test feed samples. */
function fakeShellMicrophone() {
  const calls: Array<string | undefined> = [];
  let feed: (samples: Float32Array) => void = () => {};
  let end: () => void = () => {};
  let stops = 0;
  const open = vi.fn(
    async (
      deviceId: string | undefined,
      onSamples: (s: Float32Array) => void,
      onEnded: () => void
    ) => {
      calls.push(deviceId);
      feed = onSamples;
      end = onEnded;
      return { stop: () => void stops++ };
    }
  );
  return {
    open,
    calls,
    feed: (samples: Float32Array) => feed(samples),
    end: () => end(),
    stops: () => stops
  };
}

describe("startMicrophone with the shell's capture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setAudioContextFactoryForTests(undefined);
  });

  it("records through the shell, never the webview, and uploads 16 kHz batches", async () => {
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    const shell = fakeShellMicrophone();
    const batches: Uint8Array[] = [];
    const ended = vi.fn();
    const capture = await startMicrophone({
      deviceId: "alsa_input.usb-headset",
      openNative: shell.open,
      onPcm: (pcm) => batches.push(pcm),
      onEnded: ended
    });
    expect(shell.calls).toEqual(["alsa_input.usb-headset"]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(capture.echoCancelling).toBe(false);
    // 0.25 s of a loud tone at 16 kHz: one 0.2 s batch of s16le leaves.
    shell.feed(new Float32Array(4000).map((_, i) => (i % 2 ? 0.5 : -0.5)));
    expect(batches).toHaveLength(1);
    expect(batches[0]!.byteLength).toBe(3200 * 2);
    expect(capture.level()).toBeGreaterThan(0);
    shell.end();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("reports no device end after its own stop", async () => {
    const shell = fakeShellMicrophone();
    const ended = vi.fn();
    const capture = await startMicrophone({
      openNative: shell.open,
      onPcm: () => {},
      onEnded: ended
    });
    capture.stop();
    shell.end();
    expect(shell.stops()).toBe(1);
    expect(ended).not.toHaveBeenCalled();
  });

  it("falls back to the webview where the shell does not capture", async () => {
    const opened: Array<string | undefined> = [];
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
          opened.push((constraints.audio as { deviceId?: { ideal: string } }).deviceId?.ideal);
          const track = { getSettings: () => ({}), stop: () => {} };
          return { getAudioTracks: () => [track], getTracks: () => [track] };
        })
      }
    });
    setAudioContextFactoryForTests(() => new FakeAudioContext() as unknown as AudioContext);
    // The fake context has no media-stream source, so the webview path stops at the tap.
    await expect(
      startMicrophone(
        { deviceId: "dev-7", openNative: async () => null, onPcm: () => {}, onEnded: () => {} },
        "worklet.js"
      )
    ).rejects.toMatchObject({ failure: "start-failed" });
    expect(opened).toEqual(["dev-7"]);
  });
});
