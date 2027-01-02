// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { scrollTranscriptWith } from "./transcript-scroll-keys.js";

it("pages the transcript from the message field and leaves Home to a draft", () => {
  render(
    <section>
      <div data-timeline-stage>
        <div data-transcript data-testid="transcript" />
      </div>
      <textarea onKeyDown={(event) => void scrollTranscriptWith(event)} />
    </section>
  );
  const transcript = screen.getByTestId("transcript");
  Object.defineProperty(transcript, "clientHeight", { value: 500 });
  Object.defineProperty(transcript, "scrollHeight", { value: 3000 });
  const field = screen.getByRole<HTMLTextAreaElement>("textbox");
  const press = (key: string, modifiers = {}): number => {
    fireEvent.keyDown(field, { key, ...modifiers });
    return transcript.scrollTop;
  };
  transcript.scrollTop = 2500;

  expect(press("PageUp")).toBe(2050);
  expect(press("PageDown")).toBe(2500);
  expect(press("Home")).toBe(0);
  expect(press("End")).toBe(2500);
  expect(press("PageUp", { shiftKey: true })).toBe(2500);
  field.value = "A draft";
  expect(press("Home")).toBe(2500);
  expect(press("PageUp")).toBe(2050);
});
