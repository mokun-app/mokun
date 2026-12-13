import { describe, expect, it, vi } from "vitest";
import type { DictationResult } from "../../domain/speech-transport.js";
import { DictationController, type DictationDeps } from "./dictation-controller.js";
import { DICTATION_MAX_BYTES, DICTATION_MIN_BYTES } from "./dictation-support.js";
import { MicrophoneError } from "./mic-capture.js";
import { STATUS, fakeApi, fakeMicrophone, fakePort, fakeTransport } from "./speech-test-kit.js";

interface Options {
  api?: ReturnType<typeof fakeApi>;
  terms?: boolean;
  micError?: Error;
  talkActive?: boolean;
  shell?: boolean;
}

/** About one second of audio: enough to count as a recording. */
const SECOND = new Uint8Array(32_000).fill(1);

function setup(options: Options = {}) {
  const portKit = fakePort(options.api);
  const transportKit = fakeTransport(options.shell ?? true);
  const mics: Array<ReturnType<typeof fakeMicrophone>> = [];
  const ensureTerms = vi.fn(async () => options.terms ?? true);
  const deps: DictationDeps = {
    port: () => portKit.port,
    transport: () => transportKit.transport,
    startMicrophone: async (micOptions) => {
      if (options.micError) throw options.micError;
      const mic = fakeMicrophone(true);
      mic.options = micOptions;
      mics.push(mic);
      return mic.capture;
    },
    captureSupported: () => true,
    ensureTerms,
    talkActive: () => options.talkActive ?? false,
    stopReadAloud: vi.fn(),
    prepareAudio: vi.fn(),
    inputDevice: () => "usb-headset",
    now: () => 5_000
  };
  const controller = new DictationController(deps);
  const delivered: string[] = [];
  const press = () => controller.toggle((text) => delivered.push(text));
  return { controller, press, delivered, mics, ensureTerms, ...portKit, ...transportKit };
}

async function recording(options: Options = {}) {
  const kit = setup(options);
  await kit.press();
  expect(kit.controller.getState().stage).toBe("recording");
  return kit;
}

describe("DictationController", () => {
  it("records from the chosen microphone, then sends the whole recording and delivers its text", async () => {
    const kit = await recording();
    expect(kit.mics[0]?.options?.deviceId).toBe("usb-headset");
    expect(kit.ensureTerms).toHaveBeenCalledWith(kit.api);
    expect(kit.controller.getState().startedAt).toBe(5_000);
    kit.mics[0]?.options?.onPcm(SECOND);
    kit.mics[0]?.options?.onPcm(SECOND);
    kit.dictations.push({ ok: true, text: "  Guten Morgen  ", locale: "de" });
    await kit.press();
    expect(kit.mics[0]?.stopped).toBe(true);
    expect(kit.dictated).toHaveLength(1);
    expect(kit.dictated[0]?.connectionId).toBe("conn-1");
    expect(kit.dictated[0]?.pcm.length).toBe(64_000);
    expect(kit.delivered).toEqual(["Guten Morgen"]);
    expect(kit.controller.getState()).toMatchObject({ stage: "idle", failure: null });
    expect(kit.api.talkStart).not.toHaveBeenCalled();
  });

  it("shows transcribing while the runtime works and ignores a press then", async () => {
    const kit = await recording();
    kit.mics[0]?.options?.onPcm(SECOND);
    let answer!: (result: DictationResult) => void;
    kit.transport.dictate = () => new Promise((resolve) => (answer = resolve));
    const finishing = kit.press();
    expect(kit.controller.getState().stage).toBe("transcribing");
    await kit.press();
    expect(kit.controller.getState().stage).toBe("transcribing");
    answer({ ok: true, text: "done" });
    await finishing;
    expect(kit.delivered).toEqual(["done"]);
  });

  it("drops a recording on cancel: nothing is sent or delivered", async () => {
    const kit = await recording();
    kit.mics[0]?.options?.onPcm(SECOND);
    kit.controller.cancel();
    expect(kit.mics[0]?.stopped).toBe(true);
    expect(kit.controller.getState()).toMatchObject({ stage: "idle", failure: null });
    expect(kit.dictated).toEqual([]);
    expect(kit.delivered).toEqual([]);
  });

  it("ignores the answer of a transcription cancelled meanwhile", async () => {
    const kit = await recording();
    kit.mics[0]?.options?.onPcm(SECOND);
    let answer!: (result: DictationResult) => void;
    kit.transport.dictate = () => new Promise((resolve) => (answer = resolve));
    const finishing = kit.press();
    kit.controller.cancel();
    answer({ ok: true, text: "late" });
    await finishing;
    expect(kit.delivered).toEqual([]);
    expect(kit.controller.getState().stage).toBe("idle");
  });

  it("says no speech for a silent answer and for a recording too short to hold a word", async () => {
    const silent = await recording();
    silent.mics[0]?.options?.onPcm(SECOND);
    silent.dictations.push({ ok: true, text: "  " });
    await silent.press();
    expect(silent.controller.getState().failure).toEqual({ kind: "no-speech" });
    expect(silent.delivered).toEqual([]);

    const brief = await recording();
    brief.mics[0]?.options?.onPcm(new Uint8Array(DICTATION_MIN_BYTES - 2));
    await brief.press();
    expect(brief.controller.getState().failure).toEqual({ kind: "no-speech" });
    expect(brief.dictated).toEqual([]);
  });

  it("stops by itself at the length the runtime takes and transcribes what it has", async () => {
    const kit = await recording();
    const block = new Uint8Array(DICTATION_MAX_BYTES / 2);
    kit.mics[0]?.options?.onPcm(block);
    kit.mics[0]?.options?.onPcm(block);
    kit.mics[0]?.options?.onPcm(SECOND);
    await vi.waitFor(() => expect(kit.delivered).toEqual(["hello"]));
    expect(kit.dictated[0]?.pcm.length).toBe(DICTATION_MAX_BYTES);
    expect(kit.mics[0]?.stopped).toBe(true);
  });

  it("transcribes what was captured when the microphone goes away", async () => {
    const kit = await recording();
    kit.mics[0]?.options?.onPcm(SECOND);
    kit.mics[0]?.options?.onEnded();
    await vi.waitFor(() => expect(kit.delivered).toEqual(["hello"]));
  });

  it("names why the microphone could not open and records nothing", async () => {
    const kit = setup({ micError: new MicrophoneError("permission-denied") });
    await kit.press();
    expect(kit.controller.getState()).toMatchObject({
      stage: "idle",
      failure: { kind: "microphone", reason: "permission-denied" }
    });
  });

  it("stays idle, without a failure, when the user declines the terms", async () => {
    const kit = setup({ terms: false });
    await kit.press();
    expect(kit.controller.getState()).toMatchObject({ stage: "idle", failure: null });
    expect(kit.mics).toEqual([]);
  });

  it("asks for the terms again when the runtime's moved on, then sends once more", async () => {
    const kit = await recording();
    kit.mics[0]?.options?.onPcm(SECOND);
    kit.dictations.push(
      {
        ok: false,
        failure: { kind: "status", status: 409, message: "terms_required (status 409)" }
      },
      { ok: true, text: "accepted now" }
    );
    await kit.press();
    expect(kit.ensureTerms).toHaveBeenLastCalledWith(kit.api, { force: true });
    expect(kit.dictated).toHaveLength(2);
    expect(kit.delivered).toEqual(["accepted now"]);
  });

  it("refuses without whisper and reports a runtime failure in its own words", async () => {
    const noWhisper = setup({
      api: fakeApi({
        status: vi.fn(async () => ({ ok: true, value: { ...STATUS, dictationAvailable: false } }))
      })
    });
    await noWhisper.press();
    expect(noWhisper.controller.getState().failure).toEqual({ kind: "unavailable" });
    expect(noWhisper.mics).toEqual([]);

    const failing = await recording();
    failing.mics[0]?.options?.onPcm(SECOND);
    failing.dictations.push({
      ok: false,
      failure: { kind: "status", status: 500, message: "transcription_failed (status 500)" }
    });
    await failing.press();
    expect(failing.controller.getState()).toMatchObject({
      stage: "idle",
      failure: { kind: "failed" }
    });
    expect(failing.delivered).toEqual([]);
  });

  it("leaves the microphone to talk mode while a session runs", async () => {
    const kit = setup({ talkActive: true });
    await kit.press();
    expect(kit.controller.getState().stage).toBe("idle");
    expect(kit.mics).toEqual([]);
  });

  it("reads the button's availability from the runtime's status", async () => {
    const kit = setup();
    await kit.controller.refreshAvailability();
    expect(kit.controller.getState().availability).toEqual({ kind: "available" });
    const none = setup({
      api: fakeApi({
        status: vi.fn(async () => ({ ok: true, value: { ...STATUS, dictationAvailable: false } }))
      })
    });
    await none.controller.refreshAvailability();
    expect(none.controller.getState().availability).toEqual({
      kind: "unavailable",
      reason: "no-recognition"
    });
    kit.disconnect();
    await kit.controller.refreshAvailability();
    expect(kit.controller.getState().availability).toEqual({
      kind: "unavailable",
      reason: "no-connection"
    });
  });
});
