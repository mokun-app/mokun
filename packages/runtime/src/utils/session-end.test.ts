import { describe, expect, it } from "vitest";

import { endSessionState, onSessionEnd } from "./session-end.js";

describe("session end announcement", () => {
  it("runs every release with the ended session's id", () => {
    const first: string[] = [];
    const second: string[] = [];
    const stopFirst = onSessionEnd((id) => first.push(id));
    const stopSecond = onSessionEnd((id) => second.push(id));
    endSessionState("chat-one");
    expect(first).toEqual(["chat-one"]);
    expect(second).toEqual(["chat-one"]);
    stopFirst();
    stopSecond();
  });

  it("stops calling a release that was withdrawn", () => {
    const seen: string[] = [];
    const stop = onSessionEnd((id) => seen.push(id));
    stop();
    endSessionState("chat-two");
    expect(seen).toEqual([]);
  });

  it("still runs the remaining releases when one throws", () => {
    const seen: string[] = [];
    const stopThrowing = onSessionEnd(() => {
      throw new Error("release failed");
    });
    const stopRecording = onSessionEnd((id) => seen.push(id));
    endSessionState("chat-three");
    expect(seen).toEqual(["chat-three"]);
    stopThrowing();
    stopRecording();
  });
});
