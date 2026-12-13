// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { DictationApi } from "../../application/speech/use-dictation.js";
import type { DictationState } from "../../application/speech/dictation-types.js";
import { resolveClientCapabilities } from "../../domain/capabilities.js";
import { EMPTY_TOOL_DIAGNOSTICS } from "../../domain/composer-tool-surface.js";
import { Composer, type ComposerProps } from "./Composer.js";
import { ComposerDictationButton, dictationElapsedText } from "./ComposerDictationButton.js";

const kit = vi.hoisted(() => ({ api: null as unknown }));

vi.mock("../../application/speech/use-dictation.js", () => ({
  useDictation: () => kit.api
}));

function fakeDictation(patch: Partial<DictationState> = {}) {
  const delivered: Array<(text: string) => void> = [];
  const api: DictationApi = {
    state: {
      stage: "idle",
      failure: null,
      availability: { kind: "available" },
      startedAt: null,
      ...patch
    },
    refreshAvailability: vi.fn(async () => {}),
    toggle: vi.fn(async (deliver) => {
      delivered.push(deliver);
    }),
    cancel: vi.fn(),
    dismissFailure: vi.fn()
  };
  return { api, delivered };
}

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    mode: "light",
    ready: true,
    generating: false,
    sessionId: "chat-1",
    onSend: async () => ({ ok: true, queued: false }),
    onCancel: async () => {},
    onPatchPins: () => {},
    onLoadSkills: async () => [],
    onLoadMcpServers: async () => [],
    toolDiagnostics: EMPTY_TOOL_DIAGNOSTICS,
    capabilities: resolveClientCapabilities("linux"),
    ...overrides
  };
}

beforeEach(() => {
  kit.api = fakeDictation().api;
});
afterEach(cleanup);

describe("dictation in the composer", () => {
  it("inserts the text where the caret is by the time it arrives, and keeps typing intact", async () => {
    const dictation = fakeDictation();
    kit.api = dictation.api;
    render(<Composer {...props()} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Please the report" } });
    fireEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(dictation.api.toggle).toHaveBeenCalledOnce();
    // The user kept working while the recording ran.
    fireEvent.change(box, { target: { value: "Please the report today" } });
    box.setSelectionRange(6, 6);
    await act(async () => dictation.delivered[0]?.("send me"));
    expect(box.value).toBe("Please send me the report today");
  });

  it("appends at the end when the field never had a caret placed", async () => {
    const dictation = fakeDictation();
    kit.api = dictation.api;
    render(<Composer {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Dictate" }));
    await act(async () => dictation.delivered[0]?.("first words"));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("first words");
  });

  it("dims the button with the reason while the runtime cannot transcribe", () => {
    kit.api = fakeDictation({
      availability: { kind: "unavailable", reason: "no-recognition" }
    }).api;
    render(<Composer {...props()} />);
    const button = screen.getByRole("button", { name: "Dictate" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Speech recognition is not installed in this build.");
  });

  it("draws no dictation control where the platform has none", () => {
    const { capabilities: _none, ...withoutCapabilities } = props();
    render(<Composer {...withoutCapabilities} />);
    expect(screen.queryByRole("button", { name: "Dictate" })).toBeNull();
  });

  it("explains in the dock why the last dictation gave no text, until dismissed", () => {
    const dictation = fakeDictation({ failure: { kind: "no-speech" } });
    kit.api = dictation.api;
    render(<Composer {...props()} />);
    expect(screen.getAllByText("No speech was heard.").length).toBeGreaterThan(0);
  });
});

describe("ComposerDictationButton", () => {
  it("shows the stop square with the elapsed time while recording, and stops on press", () => {
    const onToggle = vi.fn();
    render(
      <ComposerDictationButton
        mode="light"
        stage="recording"
        startedAt={performance.now() - 65_000}
        unavailableReason={null}
        onToggle={onToggle}
      />
    );
    const button = screen.getByRole("button", { name: "Stop dictation" });
    expect(button.textContent).toBe("1:05");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("is a spinner that cannot be pressed while the runtime transcribes", () => {
    render(
      <ComposerDictationButton
        mode="light"
        stage="transcribing"
        startedAt={null}
        unavailableReason={null}
        onToggle={() => {}}
      />
    );
    const button = screen.getByRole("button", { name: "Transcribing…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("formats the elapsed time as m:ss", () => {
    expect(dictationElapsedText(0)).toBe("0:00");
    expect(dictationElapsedText(59_999)).toBe("0:59");
    expect(dictationElapsedText(600_000)).toBe("10:00");
    expect(dictationElapsedText(-5)).toBe("0:00");
  });
});
