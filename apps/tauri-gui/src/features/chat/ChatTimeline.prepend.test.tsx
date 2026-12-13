// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatTimeline } from "./ChatTimeline.js";

const ROW_HEIGHT = 300;
const CLIENT_HEIGHT = 400;

function user(order: number): Record<string, unknown> {
  return { id: `u${order}`, order, role: "user", text: `Question ${order}`, createdAt: 0 };
}

/** jsdom has no layout: the content height follows the number of rows in the DOM. */
function mockLayout(transcript: HTMLElement, scrollTop: number): void {
  Object.defineProperty(transcript, "scrollHeight", {
    configurable: true,
    get: () => transcript.querySelectorAll('[id^="message-"]').length * ROW_HEIGHT
  });
  Object.defineProperty(transcript, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
  Object.defineProperty(transcript, "scrollTop", {
    configurable: true,
    writable: true,
    value: scrollTop
  });
  fireEvent.scroll(transcript);
}

function renderRows(orders: number[]) {
  const element = (rows: number[]) => (
    <ChatTimeline mode="light" messages={rows.map(user)} liveTurn={null} streamingText={null} />
  );
  const view = render(element(orders));
  return { ...view, setRows: (rows: number[]) => view.rerender(element(rows)) };
}

describe("ChatTimeline prepend anchoring", () => {
  it("shifts the offset by the prepended height so the reading row stays put", () => {
    const { setRows } = renderRows([3, 4, 5, 6]);
    const transcript = screen.getByLabelText("Transcript");
    mockLayout(transcript, 250);
    setRows([1, 2, 3, 4, 5, 6]);
    expect(transcript.scrollTop).toBe(250 + 2 * ROW_HEIGHT);
  });

  it("leaves the offset alone when rows are appended", () => {
    const { setRows } = renderRows([1, 2, 3, 4]);
    const transcript = screen.getByLabelText("Transcript");
    mockLayout(transcript, 250);
    setRows([1, 2, 3, 4, 5]);
    expect(transcript.scrollTop).toBe(250);
  });

  it("does not move a reader pinned to the tail (the pin follows the tail instead)", () => {
    const { setRows } = renderRows([3, 4, 5, 6]);
    const transcript = screen.getByLabelText("Transcript");
    mockLayout(transcript, 4 * ROW_HEIGHT - CLIENT_HEIGHT);
    setRows([1, 2, 3, 4, 5, 6]);
    expect(transcript.scrollTop).toBe(6 * ROW_HEIGHT - CLIENT_HEIGHT);
  });
});
