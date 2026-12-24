import { describe, expect, it } from "vitest";

import { localizeStateSnapshot, snapshotDisplayPhrases } from "../../../ipc/localized-state.js";
import type { StateSnapshot } from "../../../ipc/state-broadcaster.js";
import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import {
  formatProviderError,
  normalizeProviderError,
  providerErrorNoticePhrase
} from "../../../provider/provider-errors.js";
import { failureNoticeExtras } from "../../../provider/provider-failure-remedy.js";
import {
  evaluateServingSnapshot,
  servingAdvisoryNoticePhrase
} from "../../../diagnostics/serving-advisor.js";
import { AgentStore } from "../../store/agent-store.js";
import { localizeWireMessages } from "../localize-wire.js";

const quota = () =>
  Object.assign(new Error('{"error":{"message":"quota","type":"insufficient_quota"}}'), {
    status: 429
  });

describe("provider error copy", () => {
  it("renders the failure notice from catalog phrases, English unchanged", () => {
    const phrase = providerErrorNoticePhrase(quota());
    expect(formatProviderError(quota())).toBe(
      "Out of credits: The selected provider has no remaining token balance. Top up the account, then continue."
    );
    expect(phrase).toBeDefined();
  });

  it("shows the run_failed notice and the generation notice in the connection's language", () => {
    const store = new AgentStore();
    const notice = formatProviderError(quota());
    const copy = providerErrorNoticePhrase(quota());
    store.setGenerationOutcome("failed", notice, "quota_exhausted", copy);
    store.applyNotice("run_failed", {
      errorKind: "quota_exhausted",
      detail: notice,
      ...(copy ? { copy } : {})
    });
    const state = store.getState();
    // Every client decodes noticeArgs as scalars (Mac NoticeArgValue); phrases ride apart.
    expect(
      Object.values(state.messages[0]?.noticeArgs ?? {}).every((v) => typeof v !== "object")
    ).toBe(true);
    expect(state.messages[0]?.noticePhrases?.copy).toEqual(copy);
    const [message] = localizeWireMessages(state.messages, "de") as Array<{ text: string }>;
    expect(message?.text).toBe(
      "Kein Guthaben mehr: Beim gewählten Anbieter ist kein Token-Guthaben mehr übrig. Lade das Konto auf und mach dann weiter."
    );
    expect(state.messages[0]?.text).toBe(`Error: ${notice}`);

    const snapshot = {
      uiLocale: "en",
      messages: [],
      generationNotice: notice
    } as unknown as StateSnapshot;
    const localized = localizeStateSnapshot(
      snapshot,
      "ja",
      undefined,
      snapshotDisplayPhrases(state)
    );
    expect(localized.generationNotice).toBe(
      "クレジット不足：選択したプロバイダのトークン残高がありません。アカウントにチャージしてから続けてください。"
    );
    const stale = localizeStateSnapshot(
      { ...snapshot, generationNotice: "Something else" },
      "ja",
      undefined,
      snapshotDisplayPhrases(state)
    );
    expect(stale.generationNotice).toBe("Something else");
  });

  it("keeps provider text as data inside the translated sentence", () => {
    const rejected = Object.assign(new Error("Bad request"), {
      status: 400,
      providerDiagnostics: { status: 400, responseBodyPreview: "context too long" }
    });
    const store = new AgentStore();
    store.setGenerationOutcome(
      "failed",
      formatProviderError(rejected),
      "provider_rejected",
      providerErrorNoticePhrase(rejected)
    );
    const snapshot = {
      uiLocale: "en",
      messages: [],
      generationNotice: formatProviderError(rejected)
    } as unknown as StateSnapshot;
    const localized = localizeStateSnapshot(
      snapshot,
      "fr",
      undefined,
      snapshotDisplayPhrases(store.getState())
    );
    expect(localized.generationNotice).toContain("HTTP 400");
    expect(localized.generationNotice).toContain("context too long.");
    expect(localized.generationNotice).toContain("Le fournisseur a refusé la requête");
  });
});

describe("resume verdict", () => {
  it("shows why Continue is unavailable in the connection's language", () => {
    const store = new AgentStore();
    const snapshot = {
      uiLocale: "en",
      messages: [],
      resumeUnavailableReason: "There is no interrupted generation to continue."
    } as unknown as StateSnapshot;
    const localized = localizeStateSnapshot(
      snapshot,
      "es",
      undefined,
      snapshotDisplayPhrases(store.getState())
    );
    expect(localized.resumeUnavailableReason).toBe(
      "No hay ninguna generación interrumpida que continuar."
    );
  });
});

describe("harness inline notice", () => {
  it("shows a serving advisory in the connection's language, flags and numbers kept", () => {
    const [advisory] = evaluateServingSnapshot({
      modelId: "qwen",
      modelProfile: { label: "Qwen3.6" },
      configuredPromptTokens: 8000,
      discovered: { contextTokens: 65536, source: "props" },
      cacheHitRatio: 0.2,
      cacheSamples: 10
    } as never);
    const store = new AgentStore();
    store.setHarnessInlineNotice(
      `${advisory!.title} — ${advisory!.detail}`,
      servingAdvisoryNoticePhrase(advisory!)
    );
    const snapshot = {
      uiLocale: "en",
      messages: [],
      harnessInlineNotice: store.getState().harnessInlineNotice
    } as unknown as StateSnapshot;
    const localized = localizeStateSnapshot(
      snapshot,
      "de",
      undefined,
      snapshotDisplayPhrases(store.getState())
    );
    expect(localized.harnessInlineNotice).toContain("KV-Cache wird nur zu 20 % wiederverwendet");
    expect(localized.harnessInlineNotice).toContain("`--parallel 1`");
  });
});

describe("a window too small for the fixed request", () => {
  const error = new ContextWindowTooSmallError(8_192, 24_576);

  it("is its own failure kind that offers choosing another model", () => {
    expect(normalizeProviderError(error).kind).toBe("context_window_too_small");
    expect(failureNoticeExtras("context_window_too_small", undefined)).toEqual({
      remedy: "pick_model"
    });
  });

  it("names both numbers and the two ways out, in English and German", () => {
    expect(formatProviderError(error)).toBe(
      "Model context too small: This model is loaded with a context of 8192 tokens; Mokun needs at least 24576 for a chat. Reload it with a larger context (LM Studio: Context Length) or choose another model."
    );
    const store = new AgentStore();
    const copy = providerErrorNoticePhrase(error);
    expect(copy).toBeDefined();
    store.applyNotice("run_failed", {
      errorKind: "context_window_too_small",
      detail: formatProviderError(error),
      ...(copy ? { copy } : {})
    });
    const [message] = localizeWireMessages(store.getState().messages, "de") as Array<{
      text: string;
    }>;
    expect(message?.text).toContain("8192");
    expect(message?.text).toContain("24576");
    expect(message?.text).toContain("Kontext");
  });
});
