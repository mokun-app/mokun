// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SpeechConsentDialog } from "./SpeechConsentDialog.js";

const kit = vi.hoisted(() => ({
  request: null as unknown,
  accept: null as unknown,
  decline: null as unknown
}));

vi.mock("../../application/speech/use-talk-mode.js", () => ({
  useSpeechConsent: () => ({ request: kit.request, accept: kit.accept, decline: kit.decline })
}));

beforeEach(() => {
  kit.request = {
    terms: { version: 2, accepted: false, locale: "en", title: "Voice terms", text: "No cloning." }
  };
  kit.accept = vi.fn(async () => true);
  kit.decline = vi.fn();
});
afterEach(cleanup);

describe("SpeechConsentDialog", () => {
  it("is closed while nothing is asked", () => {
    kit.request = null;
    render(<SpeechConsentDialog mode="light" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("states the synthetic voice, keeps the terms behind a button and records the acceptance", async () => {
    render(<SpeechConsentDialog mode="light" />);
    expect(screen.getByRole("dialog", { name: "Voice terms" })).toBeTruthy();
    expect(screen.getByText(/The voice is synthetic/)).toBeTruthy();
    expect(screen.queryByText("No cloning.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read terms" }));
    expect(screen.getByText("No cloning.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Understood" }));
    expect(kit.accept).toHaveBeenCalledOnce();
  });

  it("declines on Cancel", () => {
    render(<SpeechConsentDialog mode="light" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(kit.decline).toHaveBeenCalledOnce();
  });
});
