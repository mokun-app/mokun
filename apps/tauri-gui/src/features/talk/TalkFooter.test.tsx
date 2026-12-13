// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { STATUS } from "../../application/speech/speech-test-kit.js";
import { TalkFooter } from "./TalkFooter.js";
import { fakeTalkApi, RUNNING } from "./talk-test-kit.js";

const kit = vi.hoisted(() => ({ api: null as unknown }));

vi.mock("../../application/speech/use-talk-mode.js", () => ({
  useTalkMode: () => kit.api
}));

const VOICES = [
  { id: "supertonic:F1", engine: "supertonic", name: "Anna", gender: "f", languages: ["en"] },
  { id: "supertonic:M1", engine: "supertonic", name: "Ben", gender: "m", languages: ["en"] }
];

beforeEach(() => {
  kit.api = fakeTalkApi();
});
afterEach(cleanup);

describe("TalkFooter", () => {
  it("mutes, types instead and ends", () => {
    const api = fakeTalkApi();
    kit.api = api;
    render(<TalkFooter mode="light" />);
    fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
    expect(api.toggleMute).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    expect(api.stop).toHaveBeenCalledOnce();
    expect(screen.getByText("Synthetic voice")).toBeTruthy();
  });

  it("names the unmute action while the microphone is muted", () => {
    kit.api = fakeTalkApi({ state: { muted: true } });
    render(<TalkFooter mode="light" />);
    expect(screen.getByRole("button", { name: "Unmute microphone" })).toBeTruthy();
  });

  it("sends a typed turn into the running conversation and keeps the field for the next", async () => {
    const api = fakeTalkApi();
    kit.api = api;
    render(<TalkFooter mode="light" />);
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
    const field = screen.getByRole("textbox", { name: "Type instead" });
    fireEvent.change(field, { target: { value: "  Open the list  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.submitText).toHaveBeenCalledWith("  Open the list  "));
    await waitFor(() => expect((field as HTMLInputElement).value).toBe(""));
  });

  it("closes the typing field on Escape and leaves the conversation running", () => {
    const api = fakeTalkApi();
    kit.api = api;
    render(<TalkFooter mode="light" />);
    fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(api.stop).not.toHaveBeenCalled();
  });

  it("offers the voice pill only where there is a choice, and the speed pill always", () => {
    render(<TalkFooter mode="light" />);
    expect(screen.queryByRole("button", { name: /Voice for answers/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Speaking speed: 1×" })).toBeTruthy();
    cleanup();

    const api = fakeTalkApi({
      state: { speech: { ...STATUS, voices: VOICES }, locale: "en-US" }
    });
    kit.api = api;
    render(<TalkFooter mode="light" />);
    fireEvent.click(screen.getByRole("button", { name: "Voice for answers: Automatic" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Ben/ }));
    expect(api.selectVoice).toHaveBeenCalledWith("supertonic:M1");
  });

  it("hosts a waiting approval above the controls", () => {
    kit.api = fakeTalkApi({ state: RUNNING });
    render(
      <TalkFooter
        mode="light"
        prompts={{ permission: <div>Allow the command?</div>, userInput: null }}
      />
    );
    expect(screen.getByText("Allow the command?")).toBeTruthy();
  });
});
