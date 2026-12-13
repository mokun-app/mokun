import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../agent/orchestrator.js";
import { resolveGenerationResumePolicy } from "../agent/generation-resume-policy.js";
import { renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";
import { DISPLAY_LOCALES } from "../agent/presentation/display-locale.js";
import { renderStepPhrase } from "../agent/presentation/display-catalog/step-phrases.js";
import {
  ProviderNetworkError,
  RequestPreparationError,
  fromProvider,
  inRequestPreparation
} from "./openai-error-mapping.js";
import {
  formatProviderError,
  normalizeProviderError,
  providerErrorNoticePhrase
} from "./provider-errors.js";
import type { ProviderGateway } from "./provider-types.js";

const notCancelled = (): boolean => false;

describe("request preparation failures", () => {
  const cause = new RangeError("History projection exceeded the item limit.");

  it("classify as their own kind, whose copy never names the provider", () => {
    const normalized = normalizeProviderError(new RequestPreparationError(cause));
    expect(normalized.kind).toBe("request_preparation");
    expect(normalized.title).not.toMatch(/provider/i);
    expect(normalized.detail).not.toMatch(/provider/i);
    expect(normalized.detail).toContain("History projection exceeded the item limit.");
    expect(formatProviderError(new RequestPreparationError(cause))).toBe(
      `${normalized.title}: ${normalized.detail}`
    );
  });

  it("render their notice phrase in every display language", () => {
    const phrase = providerErrorNoticePhrase(new RequestPreparationError(cause));
    expect(phrase).toBeDefined();
    const english = renderBasePhrase(phrase!);
    for (const locale of DISPLAY_LOCALES) {
      const text = renderStepPhrase(locale, phrase);
      expect(text).toContain("History projection exceeded the item limit.");
      if (locale !== "en") expect(text).not.toBe(english);
    }
  });

  it("offer Continue (a local failure may clear when the workspace changes)", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice: "Could not prepare the request: boom.",
        generationFailureKind: "request_preparation"
      }).canResume
    ).toBe(true);
  });

  describe("origin by call site", () => {
    it("wraps a local throw once, keeping the cause", async () => {
      const failure = await inRequestPreparation(async () => {
        throw cause;
      }, notCancelled).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(RequestPreparationError);
      expect((failure as RequestPreparationError).cause).toBe(cause);
      await expect(
        inRequestPreparation(async () => {
          throw failure;
        }, notCancelled)
      ).rejects.toBe(failure);
    });

    it("leaves what a provider call threw as it was", async () => {
      const socket = new Error("socket closed");
      await expect(
        inRequestPreparation(
          () =>
            fromProvider(async () => {
              throw socket;
            }),
          notCancelled
        )
      ).rejects.toBe(socket);
      const network = new ProviderNetworkError("connect refused");
      await expect(
        inRequestPreparation(async () => {
          throw network;
        }, notCancelled)
      ).rejects.toBeInstanceOf(RequestPreparationError);
    });

    it("leaves an abort-named error as it was", async () => {
      const abort = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
      await expect(
        inRequestPreparation(async () => {
          throw abort;
        }, notCancelled)
      ).rejects.toBe(abort);
    });

    it("leaves any throw as it was while the run is cancelled", async () => {
      const stop = new Error("Provider request aborted.");
      await expect(
        inRequestPreparation(
          async () => {
            throw stop;
          },
          () => true
        )
      ).rejects.toBe(stop);
    });
  });

  describe("through the assemble phase", () => {
    async function runWith(overrides: Record<string, unknown>): Promise<unknown> {
      const gateway = {
        // eslint-disable-next-line require-yield
        async *streamChatCompletion() {
          throw new Error("the request must not reach the provider");
        }
      };
      const orchestrator = new AgentOrchestrator({
        workspaceRoot: await makeTempDir("mokun-request-preparation-"),
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        maxTurns: 2,
        modelForRole: async (role: string) => ({
          role,
          modelId: "qwen3.6-35b-a3b",
          source: "default" as const
        }),
        enable_thinking: false,
        finalQaGateMode: "off" as const,
        tools: [],
        ...overrides
      } as never);
      return orchestrator.execute("hello", undefined, "main").then(
        () => undefined,
        (error: unknown) => error
      );
    }

    it("types a local step's throw", async () => {
      const failure = await runWith({
        getServedContextTokens: () => {
          throw new TypeError("served window table is corrupt");
        }
      });
      expect(failure).toBeInstanceOf(RequestPreparationError);
      expect(normalizeProviderError(failure).kind).toBe("request_preparation");
    });

    it("leaves a throw from the serving-model call to the provider classification", async () => {
      const failure = await runWith({
        prepareServingModel: async () => {
          throw new ProviderNetworkError("serving host unreachable");
        }
      });
      expect(failure).toBeInstanceOf(ProviderNetworkError);
      expect(normalizeProviderError(failure).kind).toBe("provider_unreachable");
    });
  });
});
