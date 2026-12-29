import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { shimmer, spinOn } from "./spinner.js";
import { waitingWords } from "./waiting.js";

const stream = (scalars: object, streamingText = "") =>
  ({ scalars, streamingText }) as unknown as ChatStoreView["stream"];

describe("waitingWords", () => {
  it("changes the desktop's line every few seconds, and stops once the chat shows the work", () => {
    const working = stream({ generating: true, generationPhase: "working" });
    const lines = [0, 5_000, 10_000, 15_000].map((now) => waitingWords(working, false, now));
    expect(new Set(lines).size).toBeGreaterThan(2);
    expect(waitingWords(working, true, 0)).toBeNull();
    expect(waitingWords(stream({ generating: false }), false, 0)).toBeNull();
  });

  it("names a wait that has a reason, also beside a rail", () => {
    const loading = stream({ generating: true, generationPhase: "loading_model" });
    expect(waitingWords(loading, true, 0)).toBe("Loading the model…");
    const reading = stream({ generating: true, generationPhase: "working", promptProgress: 0.42 });
    expect(waitingWords(reading, false, 0)).toBe("Prefill 42%");
  });

  it("leaves a question to the ask itself", () => {
    const asked = stream({ generating: true, generationPhase: "awaiting_permission" });
    expect(waitingWords(asked, false, 0)).toBeNull();
  });
});

describe("shimmer", () => {
  it("moves light over the words and never changes them", () => {
    for (let now = 0; now < 4_000; now += 170) {
      expect(stripVTControlCharacters(shimmer("Reading the tide 🌊", now))).toBe(
        "Reading the tide 🌊"
      );
    }
  });
});

describe("spinOn", () => {
  const streamOf = (isTTY: boolean) => {
    const written: string[] = [];
    const write = (text: string) => written.push(text) > 0;
    return { written, stream: { isTTY, write } as unknown as NodeJS.WriteStream };
  };

  it("takes its line away again on a terminal", () => {
    const { written, stream } = streamOf(true);
    spinOn(stream, "Starting…")();
    expect(stripVTControlCharacters(written[0]!)).toMatch(/^\r. Starting…$/u);
    expect(written.at(-1)).toBe("\r\u001b[2K");
  });

  it("writes one plain line anywhere else", () => {
    const { written, stream } = streamOf(false);
    spinOn(stream, "Starting…")();
    expect(written).toEqual(["Starting…\n"]);
  });
});
