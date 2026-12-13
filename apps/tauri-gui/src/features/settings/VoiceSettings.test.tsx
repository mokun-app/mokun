// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { STATUS } from "../../application/speech/speech-test-kit.js";
import { fakeTalkApi } from "../talk/talk-test-kit.js";
import { VoiceSettings } from "./VoiceSettings.js";

const kit = vi.hoisted(() => ({ api: null as unknown, toggle: null as unknown }));

vi.mock("../../application/speech/use-talk-mode.js", () => ({ useTalkMode: () => kit.api }));
vi.mock("../chat/read-aloud.js", () => ({
  getSpeakingMessageId: () => null,
  subscribeSpeakingMessageId: () => () => {},
  toggleReadAloud: (...args: unknown[]) => (kit.toggle as (...a: unknown[]) => boolean)(...args)
}));

const VOICES = [
  { id: "supertonic:F1", engine: "supertonic", name: "Anna", gender: "f", languages: ["en", "de"] },
  { id: "kokoro-zh:zf", engine: "kokoro-zh", name: "Mei", gender: "f", languages: ["zh"] }
];
const YES = { available: true } as const;

function show(speech: typeof STATUS | null, availability = { kind: "available" } as const) {
  kit.api = fakeTalkApi({ state: { stage: "off", speech, availability } });
  return render(<VoiceSettings mode="light" readAloud={YES} />);
}

beforeEach(() => {
  kit.toggle = vi.fn(() => true);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VoiceSettings", () => {
  it("asks the runtime what it can speak when the pane opens", () => {
    show(null);
    expect((kit.api as ReturnType<typeof fakeTalkApi>).refreshAvailability).toHaveBeenCalled();
  });

  it("picks a voice from the runtime's catalog and a speed", () => {
    show({ ...STATUS, voices: VOICES });
    const api = kit.api as ReturnType<typeof fakeTalkApi>;
    fireEvent.click(screen.getByRole("button", { name: "Voice for answers" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Mei/ }));
    expect(api.selectVoice).toHaveBeenCalledWith("kokoro-zh:zf");
    fireEvent.click(screen.getByRole("radio", { name: "1.5×" }));
    expect(api.selectSpeed).toHaveBeenCalledWith(1.5);
  });

  it("plays a sample, and offers none where no voice is installed", () => {
    show({ ...STATUS, voices: VOICES });
    fireEvent.click(screen.getByRole("button", { name: "Play sample" }));
    expect(kit.toggle).toHaveBeenCalledWith("speech-preview", "This is how Mokun sounds.");
    cleanup();

    show({ ...STATUS, voices: [] });
    expect(screen.getByText("Not installed")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Play sample" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("says when the voices could not be loaded", () => {
    show(null, { kind: "unavailable", reason: "status-failed" } as never);
    expect(screen.getByText("The voices could not be loaded.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Read" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("reads the terms of the bundled models in the runtime's words", () => {
    show({
      ...STATUS,
      voices: VOICES,
      terms: { ...STATUS.terms, title: "Voice terms", text: "Be kind." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(screen.getByRole("dialog", { name: "Voice terms" })).toBeTruthy();
    expect(screen.getByText("Be kind.")).toBeTruthy();
  });

  it("offers an output device only where the webview can route audio", () => {
    show({ ...STATUS, voices: VOICES });
    expect(screen.queryByRole("button", { name: "Output" })).toBeNull();
    cleanup();

    vi.stubGlobal(
      "AudioContext",
      class {
        setSinkId(): Promise<void> {
          return Promise.resolve();
        }
      }
    );
    show({ ...STATUS, voices: VOICES });
    expect(screen.getByRole("button", { name: "Output" })).toBeTruthy();
  });

  it("chooses the microphone talk mode listens to", () => {
    show({ ...STATUS, voices: VOICES });
    expect(screen.getByRole("button", { name: "Microphone" })).toBeTruthy();
    expect(screen.getByText("Talk mode")).toBeTruthy();
  });

  it("renders nothing without read-aloud", () => {
    kit.api = fakeTalkApi({ state: { stage: "off" } });
    const { container } = render(
      <VoiceSettings mode="light" readAloud={{ available: false, reason: "not-implemented" }} />
    );
    expect(container.textContent).toBe("");
  });
});
