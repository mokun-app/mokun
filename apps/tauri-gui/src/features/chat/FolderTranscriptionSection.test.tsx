// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { FolderTranscriptionPlanView } from "../../domain/folder-transcription.js";
import { FolderTranscriptionSection } from "./FolderTranscriptionSection.js";

function plan(overrides: Partial<FolderTranscriptionPlanView> = {}): FolderTranscriptionPlanView {
  return {
    folder: "/home/x/Interviews",
    enabled: false,
    available: true,
    engine: "whisper",
    reason: null,
    files: 2,
    sizeBytes: 1_000,
    durationSeconds: 600,
    durationExact: true,
    estimatedSeconds: 90,
    examples: ["a.m4a"],
    truncated: false,
    ...overrides
  };
}

afterEach(cleanup);

describe("FolderTranscriptionSection", () => {
  it("turns transcription on only after the confirmation that states the cost", async () => {
    const setEnabled = vi.fn().mockResolvedValue(true);
    const load = vi
      .fn()
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(plan({ enabled: true }));
    render(<FolderTranscriptionSection mode="light" port={{ load, setEnabled }} />);

    expect(await screen.findByText("2 recordings · 10 min")).toBeDefined();
    fireEvent.click(screen.getByText("Make searchable…"));
    expect(screen.getByRole("alertdialog").textContent).toContain("about 2 min");
    fireEvent.click(screen.getByText("Cancel"));
    expect(setEnabled).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Make searchable…"));
    fireEvent.click(screen.getByText("Transcribe"));
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith(true));
    expect(await screen.findByText("Stop transcribing")).toBeDefined();
  });

  it("shows nothing for a folder without recordings and no button without a speech engine", async () => {
    const { container } = render(
      <FolderTranscriptionSection
        mode="light"
        port={{ load: vi.fn().mockResolvedValue(plan({ files: 0 })), setEnabled: vi.fn() }}
      />
    );
    await waitFor(() => expect(container.textContent).toBe(""));
    cleanup();
    render(
      <FolderTranscriptionSection
        mode="light"
        port={{
          load: vi.fn().mockResolvedValue(plan({ available: false, reason: "no speech engine" })),
          setEnabled: vi.fn()
        }}
      />
    );
    expect(await screen.findByText(/no speech engine/)).toBeDefined();
    expect(screen.queryByText("Make searchable…")).toBeNull();
  });
});
