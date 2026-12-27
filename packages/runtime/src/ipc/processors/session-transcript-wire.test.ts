import { describe, expect, it } from "vitest";

import type { StoreMessage } from "../../contracts/store-message.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { projectMessagesLightUncached, TurnFidelityPlane } from "../turn-fidelity-plane.js";

import { handleFetchOlderMessages, handlePeekSession } from "./session-transcript-handlers.js";

const SECRET = "outside text the submit declared";

function row(order: number): StoreMessage {
  return {
    id: `m${order}`,
    order,
    role: "user",
    text: `question ${order}`,
    untrustedInput: { text: SECRET }
  } as unknown as StoreMessage;
}

const rows = [row(1), row(2)];
const page = { messages: rows, olderAvailable: false };

function depsFor(light: boolean): IpcServerDeps {
  return {
    store: { getState: () => ({ sessionId: "live", messages: rows }) },
    sessionDeps: () => undefined,
    loadRestoredSessionMessagePage: () => page,
    ...(light ? { turnFidelity: new TurnFidelityPlane() } : {})
  } as unknown as IpcServerDeps;
}

const wire = (value: unknown): string => JSON.stringify(value);

describe.each([true, false])("stored messages leave without untrustedInput (light=%s)", (light) => {
  it("peekSession: live store and restored page", () => {
    const context = { deps: depsFor(light), broadcastSessionListUpdated: () => undefined };
    expect(wire(handlePeekSession(context, { id: "live" }))).not.toContain(SECRET);
    expect(wire(handlePeekSession(context, { id: "other" }))).not.toContain(SECRET);
  });

  it("fetchOlderMessages: active chat and restored page", () => {
    const context = { deps: depsFor(light), broadcastSessionListUpdated: () => undefined };
    const active = handleFetchOlderMessages(context, { id: "live", beforeOrder: 10 });
    const restored = handleFetchOlderMessages(context, { id: "other", beforeOrder: 10 });
    expect(wire(active)).not.toContain(SECRET);
    expect(wire(restored)).not.toContain(SECRET);
    expect(wire(active)).toContain("question 1");
  });
});

describe("light projection", () => {
  it("drops untrustedInput and keeps the source row intact", () => {
    expect(wire(projectMessagesLightUncached(rows))).not.toContain(SECRET);
    expect(rows[0]?.untrustedInput?.text).toBe(SECRET);
  });
});

describe.each([true, false])("peekSession for a model (light=%s)", (light) => {
  const answer = {
    id: "a1",
    order: 3,
    role: "assistant",
    text: "Lift [1](<https://kites.example/guide>).",
    modelText: "Lift [1].",
    createdAt: 3
  } as StoreMessage;
  const deps = {
    ...depsFor(light),
    store: { getState: () => ({ sessionId: "live", messages: [answer] }) },
    loadRestoredSessionMessagePage: () => ({ messages: [answer], olderAvailable: false })
  } as unknown as IpcServerDeps;
  const context = { deps, broadcastSessionListUpdated: () => undefined };

  it("answers with the authored text only when asked, live and stored", () => {
    for (const id of ["live", "other"]) {
      const forModel = wire(handlePeekSession(context, { id, authored: true }));
      expect(forModel).toContain('"text":"Lift [1]."');
      expect(forModel).not.toContain("modelText");
      expect(wire(handlePeekSession(context, { id }))).toContain(answer.text);
    }
  });
});
