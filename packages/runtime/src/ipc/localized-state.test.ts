import { describe, expect, it } from "vitest";

import type { WireLocalizers } from "../agent/presentation/localize-wire.js";
import { renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";
import { LITTLE_MEMORY_PHRASE, knownFailurePhrase } from "../local-engine/engine-failure-text.js";
import { modelNotFoundNoticePhrase } from "../provider/provider-errors.js";
import { localizeActionResult, localizeStateSnapshot } from "./localized-state.js";
import type { StateSnapshot } from "./state-broadcaster.js";

/** Stand-in for a catalog localizer: German titles for tool steps. */
const GERMAN: WireLocalizers = {
  messages: [
    (message, locale) =>
      locale === "de" && typeof message.title === "string"
        ? { ...message, title: `DE ${message.title}` }
        : message
  ],
  liveTurn: [(liveTurn, locale) => (locale === "de" ? { ...liveTurn, label: "DE live" } : liveTurn)]
};

function snapshot(messages: unknown[]): StateSnapshot {
  return {
    uiLocale: "en",
    messages,
    liveTurnPresentation: { label: "live" },
    todos: []
  } as unknown as StateSnapshot;
}

describe("localized state", () => {
  it("leaves the base language untouched, byte for byte", () => {
    const shared = snapshot([{ id: "a", title: "Reading a.ts" }]);
    expect(localizeStateSnapshot(shared, "en", GERMAN)).toBe(shared);
  });

  it("rewrites only display fields, keeping every other field and unchanged objects identical", () => {
    const message = { id: "a", title: "Reading a.ts" };
    const shared = snapshot([message]);
    const first = localizeStateSnapshot(shared, "de", GERMAN);
    const second = localizeStateSnapshot(snapshot([message]), "de", GERMAN);

    expect(first.uiLocale).toBe("de");
    expect(first.messages[0]).toEqual({ id: "a", title: "DE Reading a.ts" });
    expect(first.liveTurnPresentation).toEqual({ label: "DE live" });
    expect(first.todos).toBe(shared.todos);
    // The patch differ compares messages by reference: same source, same localized object.
    expect(second.messages[0]).toBe(first.messages[0]);
    expect(message.title).toBe("Reading a.ts");
  });

  it("says in the client's language why a local model did not start", () => {
    const localEngine = {
      phase: "failed",
      downloads: [],
      failure: "damaged-file",
      failureText: renderBasePhrase(knownFailurePhrase("damaged-file")!)
    };
    const shared = { ...snapshot([]), localEngine } as unknown as StateSnapshot;
    const first = localizeStateSnapshot(shared, "de", GERMAN).localEngine;
    expect(first?.failureText).toContain("beschädigt");
    expect(localizeStateSnapshot(shared, "de", GERMAN).localEngine).toBe(first);
    expect(knownFailurePhrase("unknown")).toBeUndefined();
  });

  it("says in the client's language why a local model loads slowly", () => {
    const loadingText = renderBasePhrase(LITTLE_MEMORY_PHRASE);
    const localEngine = { phase: "loading", downloads: [], loadingText };
    const shared = { ...snapshot([]), localEngine } as unknown as StateSnapshot;
    const shown = localizeStateSnapshot(shared, "de", GERMAN).localEngine;
    expect(shown?.loadingText).toContain("wenig Arbeitsspeicher");
    expect(shown).not.toHaveProperty("failureText");
  });

  it("localizes the messages of the listed action results only", () => {
    const page = {
      success: true,
      messages: [{ id: "a", title: "Ran tests" }],
      olderAvailable: true
    };
    expect(localizeActionResult("fetchOlderMessages", page, "de", GERMAN)).toEqual({
      success: true,
      messages: [{ id: "a", title: "DE Ran tests" }],
      olderAvailable: true
    });
    expect(
      localizeActionResult(
        "fetchMessageDetails",
        { message: { id: "b", title: "Wrote x" } },
        "de",
        GERMAN
      )
    ).toEqual({ message: { id: "b", title: "DE Wrote x" } });
    expect(
      localizeActionResult(
        "fetchTurnDetails",
        { success: true, turn: { turnId: "t", turnPresentation: { steps: [] }, title: "x" } },
        "de",
        { messages: [(message) => ({ ...message, title: "DE" })], liveTurn: [] }
      )
    ).toEqual({
      success: true,
      turn: { turnId: "t", turnPresentation: { steps: [] }, title: "DE" }
    });
    expect(localizeActionResult("listSessions", page, "de", GERMAN)).toBe(page);
    expect(localizeActionResult("fetchOlderMessages", page, "en", GERMAN)).toBe(page);
  });

  it("drops runtime-only display phrases from every result and localizes their fields", () => {
    const notice = modelNotFoundNoticePhrase({ model: "gpt-old", providerName: "OpenAI" });
    const rejection = {
      success: false,
      reason: renderBasePhrase(notice),
      code: "model_not_found",
      displayPhrases: { reason: notice }
    };
    expect(localizeActionResult("sendMessage", rejection, "en")).toEqual({
      success: false,
      reason:
        "Model not available: “gpt-old” is not in OpenAI's current model list. Pick another model in the model picker, then send again.",
      code: "model_not_found"
    });
    expect(localizeActionResult("editUserMessage", rejection, "de")).toEqual({
      success: false,
      reason:
        "Modell nicht verfügbar: „gpt-old“ ist nicht in der aktuellen Modellliste von OpenAI. Wähle in der Modellauswahl ein anderes Modell und sende erneut.",
      code: "model_not_found"
    });
  });
});
