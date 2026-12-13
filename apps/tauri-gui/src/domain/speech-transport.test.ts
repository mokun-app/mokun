import { describe, expect, it } from "vitest";
import { readTransportFailure, unavailableSpeechTransport } from "./speech-transport.js";

describe("readTransportFailure", () => {
  it("reads the shell's tagged failures", () => {
    expect(readTransportFailure({ kind: "status", status: 409, message: "taken" })).toEqual({
      kind: "status",
      status: 409,
      message: "taken"
    });
    expect(readTransportFailure({ kind: "closed" })).toEqual({ kind: "closed", message: "" });
    expect(readTransportFailure({ kind: "invalid", message: "bad id" }).kind).toBe("invalid");
  });

  it("treats anything else as a network failure, so a retry may heal it", () => {
    expect(readTransportFailure("boom")).toEqual({ kind: "network", message: "boom" });
    expect(readTransportFailure({ kind: "from-the-future" }).kind).toBe("network");
    expect(readTransportFailure(new Error("socket hang up"))).toMatchObject({
      kind: "network",
      message: "socket hang up"
    });
  });
});

describe("unavailableSpeechTransport", () => {
  it("fails every open and refuses every upload", async () => {
    const handle = unavailableSpeechTransport.openStream("c", "s", () => {});
    expect((await handle.finished).outcome).toBe("failed");
    expect((await unavailableSpeechTransport.postAudio("c", "s", new Uint8Array(2))).accepted).toBe(
      false
    );
    expect(await unavailableSpeechTransport.listMicrophones()).toBeNull();
    expect(
      await unavailableSpeechTransport.openMicrophone(
        undefined,
        () => {},
        () => {}
      )
    ).toBeNull();
  });
});
