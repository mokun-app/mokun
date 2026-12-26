import { describe, expect, it } from "vitest";
import { decodeSessionMessageEnvelope, withSessionOrigin } from "./session-message-origin.js";
import type { SessionMessageOrigin } from "../contracts/store-message.js";
import { renderSessionMessage } from "../agent/session/session-messages.js";

describe("decodeSessionMessageEnvelope", () => {
  it("reads sender, title and body back from a rendered message", () => {
    const text = renderSessionMessage('Please rerun the "lint" step.\n\n- one\n- two', {
      sessionId: "sess-a1",
      title: 'Tidy "the" release (draft)',
      hop: 2
    });
    const decoded = decodeSessionMessageEnvelope(text);
    expect(decoded?.origin).toMatchObject({
      sessionId: "sess-a1",
      title: 'Tidy "the" release (draft)'
    });
    expect(decoded?.body).toBe('Please rerun the "lint" step.\n\n- one\n- two');
  });

  it("decodes an untitled sender and the message-limit footer", () => {
    const text = renderSessionMessage("done", { sessionId: "sess-b2", hop: 6 });
    expect(decodeSessionMessageEnvelope(text)).toMatchObject({
      origin: { sessionId: "sess-b2" },
      body: "done"
    });
    expect(decodeSessionMessageEnvelope(text)?.origin.title).toBeUndefined();
  });

  it.each(["inform", "request", "reply"] as const)(
    "decodes the %s footer (and the hop-limit variant) to the bare body",
    (intent) => {
      for (const hop of [1, 6]) {
        const text = renderSessionMessage("Keep your hands off src/scene.js", {
          sessionId: "sess-d4",
          title: "Scene work",
          intent,
          hop
        });
        expect(decodeSessionMessageEnvelope(text)).toMatchObject({
          origin: { sessionId: "sess-d4", title: "Scene work" },
          body: "Keep your hands off src/scene.js"
        });
      }
    }
  );

  it("ignores text that is not an envelope", () => {
    expect(decodeSessionMessageEnvelope("Hello there")).toBeUndefined();
  });
});

describe("withSessionOrigin", () => {
  it("gives an envelope-only user row its structured sender and keeps its text", () => {
    const text = renderSessionMessage("hi", { sessionId: "sess-c3", title: "Docs", hop: 1 });
    const row = withSessionOrigin<{
      role: string;
      text: string;
      fromSession?: SessionMessageOrigin;
    }>({
      role: "user",
      text
    });
    expect(row.text).toBe(text);
    expect(row.fromSession).toMatchObject({ sessionId: "sess-c3", title: "Docs", body: "hi" });
  });

  it("adds the body to a stored origin that lacks it and leaves other rows alone", () => {
    const text = renderSessionMessage("hi", { sessionId: "sess-c3", hop: 3 });
    const stored = withSessionOrigin({
      role: "user",
      text,
      fromSession: { sessionId: "sess-c3", hop: 3 }
    });
    expect(stored.fromSession).toEqual({ sessionId: "sess-c3", hop: 3, body: "hi" });
    const assistant = { role: "assistant", text };
    expect(withSessionOrigin(assistant)).toBe(assistant);
  });
});
