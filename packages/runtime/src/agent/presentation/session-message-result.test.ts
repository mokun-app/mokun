import { afterEach, describe, expect, it } from "vitest";

import { formatToolResult, formatToolResultBody } from "../formatters/tool-results.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { STEP_PHRASE_CATALOGS, renderStepPhrase } from "../../display-catalog/step-phrases.js";
import type { StepPhraseTables } from "../../display-catalog/render-phrase.js";
import { localizeWireMessages } from "./localize-wire.js";

const LISTING = JSON.stringify({
  success: true,
  self: "5f0d6a52-0000-4000-8000-000000000001",
  sessions: [
    {
      sessionId: "5f0d6a52-0000-4000-8000-000000000002",
      title: "Billing export",
      status: "running",
      live: true,
      lastRequest: "Add a CSV export to the billing page"
    },
    {
      sessionId: "5f0d6a52-0000-4000-8000-000000000003",
      title: "Release notes",
      status: "idle",
      live: false,
      updatedAt: "2026-03-02T09:15:00.000Z"
    }
  ]
});

const SENT = (delivery: "steered" | "started") =>
  JSON.stringify({
    success: true,
    to: "5f0d6a52-0000-4000-8000-000000000002",
    title: "Billing export",
    delivery,
    status: delivery === "steered" ? "running" : "idle",
    hop: 1,
    note: "Delivered."
  });

const done = (toolName: string, args: Record<string, unknown>, rawOutput: string) =>
  buildToolPresentation({ toolName, args, phase: "completed", rawOutput });

describe("list_sessions step", () => {
  it("counts the sessions in the title and names them in the summary", () => {
    const step = done("list_sessions", {}, LISTING);
    expect(step.title).toBe("Listed 2 sessions");
    expect(step.summary).toBe("Billing export, Release notes");
    expect(step.phrases?.title).toEqual({ key: "title.listed_sessions", args: { count: 2 } });
  });

  it("uses the singular for one session and keeps the search words as subtitle", () => {
    const one = JSON.stringify({ success: true, sessions: [{ title: "Billing export" }] });
    const step = done("list_sessions", { query: "billing" }, one);
    expect(step.title).toBe("Listed 1 session");
    expect(step.subtitle).toBe("billing");
  });

  it("says so when there is nobody else", () => {
    const step = done("list_sessions", {}, JSON.stringify({ success: true, sessions: [] }));
    expect(step.title).toBe("Listed other chats");
    expect(step.summary).toBe("No other sessions");
  });

  it("keeps the activity title while the call runs", () => {
    const step = buildToolPresentation({ toolName: "list_sessions", phase: "running" });
    expect(step.title).toBe("Listing other chats");
  });

  it("shows the title in the connection's language", () => {
    const step = done("list_sessions", {}, LISTING);
    const [de] = localizeWireMessages([{ role: "tool", text: "", presentation: step }], "de") as {
      presentation: { title: string };
    }[];
    expect(de?.presentation.title).toBe("2 Chats aufgelistet");
  });
});

describe("send_session_message step", () => {
  const args = { to: "5f0d6a52-0000-4000-8000-000000000002", message: "Please rebase on main." };

  it("names the target by its title and previews the message", () => {
    const step = done("send_session_message", args, SENT("started"));
    expect(step.title).toBe("Messaged “Billing export”");
    expect(step.subtitle).toBe("Please rebase on main.");
    expect(step.summary).toBe("Started working on it");
  });

  it("says when the running chat reads it", () => {
    expect(done("send_session_message", args, SENT("steered")).summary).toBe(
      "Reads it at its next step"
    );
  });

  it("shows the title in the connection's language", () => {
    const step = done("send_session_message", args, SENT("started"));
    const [de] = localizeWireMessages([{ role: "tool", text: "", presentation: step }], "de") as {
      presentation: { title: string; summary: string };
    }[];
    expect(de?.presentation.title).toBe("„Billing export“ angeschrieben");
    expect(de?.presentation.summary).toBe("Arbeitet jetzt daran");
  });

  it("falls back to the plain title when the target has none and keeps the preview while running", () => {
    const untitled = JSON.stringify({
      success: true,
      to: "x",
      title: "(untitled)",
      delivery: "started"
    });
    expect(done("send_session_message", args, untitled).title).toBe("Messaged another chat");
    const running = buildToolPresentation({
      toolName: "send_session_message",
      args,
      phase: "running"
    });
    expect(running.title).toBe("Messaging another chat");
    expect(running.subtitle).toBe("Please rebase on main.");
  });

  it("does not claim a delivery for a refused message", () => {
    const refused = JSON.stringify({ success: false, code: "not_found", error: "No chat." });
    const step = buildToolPresentation({
      toolName: "send_session_message",
      args,
      phase: "failed",
      isError: true,
      rawOutput: refused
    });
    expect(step.title).not.toContain("Messaged “");
    expect(step.summary).toBe("Failed");
  });
});

describe("session result bodies", () => {
  it("lists titles with their state and latest request, without ids", () => {
    const body = formatToolResult({ toolName: "list_sessions", rawOutput: LISTING });
    expect(body).toBe(
      [
        "2 sessions",
        "- Billing export · running",
        "  Latest request: Add a CSV export to the billing page",
        "- Release notes · idle, saved"
      ].join("\n")
    );
    expect(body).not.toMatch(/5f0d6a52|success|self/u);
  });

  it("reads an empty listing as a sentence", () => {
    const body = formatToolResult({
      toolName: "list_sessions",
      rawOutput: JSON.stringify({ success: true, sessions: [], note: "No other sessions." })
    });
    expect(body).toBe("No other sessions.");
  });

  it("states the delivery in words", () => {
    expect(formatToolResult({ toolName: "send_session_message", rawOutput: SENT("started") })).toBe(
      "Sent to “Billing export”. It started working on it; a reply, if any, arrives here as a message."
    );
    const steered = formatToolResult({
      toolName: "send_session_message",
      rawOutput: SENT("steered")
    });
    expect(steered).toContain("reads the message at its next step");
    expect(steered).not.toMatch(/hop|success|delivery/u);
  });

  it("reports a refusal as a failure with the reason", () => {
    const body = formatToolResult({
      toolName: "send_session_message",
      rawOutput: JSON.stringify({
        success: false,
        code: "hop_limit",
        error: "This exchange reached its limit."
      })
    });
    expect(body).toBe("Failed: This exchange reached its limit.");
  });
});

describe("session result bodies on the wire", () => {
  const german = STEP_PHRASE_CATALOGS.de;
  afterEach(() => {
    (STEP_PHRASE_CATALOGS as { de: StepPhraseTables }).de = german;
  });

  /** The tool message as the event bridge stores it: the English body and the phrase behind it. */
  function storedMessage(toolName: string, rawOutput: string) {
    const body = formatToolResultBody({ toolName, rawOutput });
    const presentation = done(toolName, {}, rawOutput);
    return {
      role: "tool",
      text: body.text,
      presentation: { ...presentation, phrases: { ...presentation.phrases, body: body.phrase } }
    };
  }

  it("re-renders the listing in the connection's language and keeps the data", () => {
    const message = storedMessage("list_sessions", LISTING);
    (STEP_PHRASE_CATALOGS as { de: StepPhraseTables }).de = {
      ...german,
      prose: {
        ...german.prose,
        "result.session.count": (a) => `${a.count} Chats`,
        "result.session.row": "* {title} / {status}",
        "result.session.status_running": "laeuft",
        "result.session.status_saved": "{status}, gespeichert",
        "result.session.status_idle": "ruht",
        "result.session.latest_request": "  Letzte Anfrage: {request}"
      }
    };
    const [de] = localizeWireMessages([message], "de") as { text: string }[];
    expect(de?.text).toBe(
      [
        "2 Chats",
        "* Billing export / laeuft",
        "  Letzte Anfrage: Add a CSV export to the billing page",
        "* Release notes / ruht, gespeichert"
      ].join("\n")
    );
    expect(message.text).toBe(formatToolResult({ toolName: "list_sessions", rawOutput: LISTING }));
    expect(localizeWireMessages([message], "en")[0]).toBe(message);
  });

  it("renders every language's session bodies with the titles untouched", () => {
    for (const locale of ["de", "es", "fr", "ja", "zh-Hans"] as const) {
      const listing = storedMessage("list_sessions", LISTING);
      const sent = storedMessage("send_session_message", SENT("started"));
      const refused = storedMessage(
        "send_session_message",
        JSON.stringify({ success: false, error: "Chat is busy." })
      );
      const body = (message: typeof listing) =>
        renderStepPhrase(locale, message.presentation.phrases.body);
      expect(body(listing), locale).toContain("Billing export");
      expect(body(listing), locale).toContain("Add a CSV export to the billing page");
      expect(body(sent), locale).toContain("Billing export");
      expect(body(refused), locale).toContain("Chat is busy.");
    }
  });

  it("leaves a body a later step rewrote as it is", () => {
    const message = { ...storedMessage("list_sessions", LISTING), text: "Edited by a later step" };
    const [de] = localizeWireMessages([message], "de") as { text: string }[];
    expect(de?.text).toBe("Edited by a later step");
  });
});
