import { describe, expect, it } from "vitest";

import { encodeFrame, FrameReader } from "./content-length-frames.js";

function reader() {
  const bodies: string[] = [];
  return { bodies, frames: new FrameReader((body) => bodies.push(String(body))) };
}

describe("Content-Length frames", () => {
  it("reads back what it wrote, whatever the chunk borders cut through", () => {
    const messages = [{ text: "Beet für Kürbisse 🎃" }, { seq: 2 }];
    const bytes = Buffer.from(messages.map((message) => encodeFrame(message)).join(""), "utf8");
    for (const size of [1, 7, bytes.length]) {
      const { bodies, frames } = reader();
      for (let at = 0; at < bytes.length; at += size) frames.push(bytes.subarray(at, at + size));
      expect(bodies.map((body) => JSON.parse(body) as unknown)).toEqual(messages);
    }
  });

  it("hands over a frame as soon as it is whole", () => {
    const { bodies, frames } = reader();
    const bytes = Buffer.from(encodeFrame({ seq: 1 }), "utf8");
    frames.push(bytes.subarray(0, -1));
    expect(bodies).toEqual([]);
    frames.push(bytes.subarray(-1));
    expect(bodies).toHaveLength(1);
  });
});
