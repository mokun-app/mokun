import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MODEL_NOT_FOUND_TITLE,
  formatModelNotFoundNotice,
  formatProviderError,
  providerFailureRowPhrase,
  normalizeProviderError
} from "./provider-errors.js";
import { isModelNotFoundError } from "./provider-error-classes.js";
import {
  CircuitOpenError,
  isRefusedByLocalServer,
  ProviderNetworkError,
  makeProviderHttpError
} from "./openai-error-mapping.js";
import { isMissingOpenAiResponsesEndpoint } from "./openai-chat-wire.js";
import { hostKeyHandoff } from "./host-key-handoff.js";

describe("Azure deployment errors", () => {
  it("maps DeploymentNotFound to an actionable normalized error", () => {
    const error = makeProviderHttpError(
      404,
      JSON.stringify({
        error: {
          code: "DeploymentNotFound",
          message: "The API deployment for this resource does not exist."
        }
      }),
      JSON.stringify({ model: "gpt-4o", messages: [], stream: false })
    );

    const normalized = normalizeProviderError(error);
    expect(normalized.kind).toBe("deployment_not_found");
    expect(normalized.title).toContain("Azure deployment");
    expect(formatProviderError(error)).toContain("deployment name");
  });
});

describe("providerFailureRowPhrase", () => {
  it("names a lost stream by the kind its throw site set, not by its message", () => {
    const lost = new ProviderNetworkError(
      "流が切れました",
      undefined,
      undefined,
      "connection_lost"
    );
    expect(providerFailureRowPhrase(lost)).toEqual({ key: "error.title.provider_crashed" });
  });

  it("falls back to the generic request failure for an unclassified provider error", () => {
    expect(providerFailureRowPhrase(new Error("HTTP 502 Bad Gateway"))).toEqual(
      normalizeProviderError(new Error("HTTP 502 Bad Gateway")).titlePhrase
    );
  });
});

describe("normalizeProviderError failure classes", () => {
  it("distinguishes stream stalls, crashes, malformed SSE, and cancellation", () => {
    // The kind the throw site set decides; the words of the message do not.
    expect(
      normalizeProviderError(
        new ProviderNetworkError("流が止まりました", undefined, undefined, "stalled")
      ).kind
    ).toBe("stream_stalled");
    expect(
      normalizeProviderError(
        new ProviderNetworkError("Соединение потеряно", undefined, undefined, "connection_lost")
      ).kind
    ).toBe("provider_crashed");
    expect(
      normalizeProviderError(
        new ProviderNetworkError("انتهت المهلة", undefined, undefined, "timeout")
      ).kind
    ).toBe("timeout");
    expect(normalizeProviderError(new Error("Provider stream stalled for 300000ms")).kind).not.toBe(
      "stream_stalled"
    );
    expect(normalizeProviderError(new Error("Malformed SSE event")).kind).toBe("malformed_sse");
    expect(normalizeProviderError(new Error("Provider request cancelled")).kind).toBe(
      "client_cancelled"
    );
  });
});

describe("user-facing provider rejections", () => {
  it("turns quota JSON into plain language without dumping the body", () => {
    const error = makeProviderHttpError(
      402,
      JSON.stringify({
        error: {
          message: "Insufficient custom token balance.",
          type: "insufficient_quota",
          param: null,
          code: "insufficient_quota"
        }
      })
    );

    const normalized = normalizeProviderError(error);
    expect(normalized.kind).toBe("quota_exhausted");
    expect(normalized.title).toBe("Out of credits");
    expect(normalized.detail).toMatch(/token balance|top up/i);
    expect(normalized.detail).not.toMatch(/[{"]/);
    expect(normalized.technicalDetail).toContain("402");

    const formatted = formatProviderError(error);
    expect(formatted).toContain("Out of credits");
    expect(formatted).not.toContain("{");
    expect(formatted).not.toContain("insufficient_quota");
    expect(formatted).not.toMatch(/HTTP\s+402/i);
  });

  it("turns rate-limit JSON into plain language", () => {
    const error = makeProviderHttpError(
      429,
      JSON.stringify({
        error: { message: "Rate limit exceeded: too many requests", type: "rate_limit_error" }
      })
    );
    const formatted = formatProviderError(error);
    expect(formatted).toContain("Too many requests");
    expect(formatted).not.toContain("{");
    expect(formatted).not.toMatch(/HTTP\s+429/i);
  });

  it("keeps HTTP 400 class keywords for resume while hiding JSON", () => {
    const error = makeProviderHttpError(
      400,
      JSON.stringify({
        error: {
          message: "DataInspectionFailed: Input text data may contain inappropriate content.",
          type: "invalid_request_error"
        }
      }),
      JSON.stringify({ model: "x", messages: [{}], stream: false })
    );
    const formatted = formatProviderError(error);
    expect(formatted).toMatch(/HTTP 400/i);
    expect(formatted).toMatch(/inappropriate content/i);
    expect(formatted).toMatch(/refused the request \(HTTP 400\)/i);
    expect(formatted).not.toContain("{");
    expect(formatted).not.toContain("Request:");
  });

  it("keeps schema 400s recognizable without a JSON dump", () => {
    const error = makeProviderHttpError(400, "invalid tool schema");
    const formatted = formatProviderError(error);
    expect(formatted).toMatch(/provider rejected the request/i);
    expect(formatted).toMatch(/HTTP 400/i);
    expect(formatted).toMatch(/invalid tool schema/i);
    expect(formatted).not.toContain("{");
  });

  it("keeps overflow wording so Continue can shrink-retry", () => {
    const error = makeProviderHttpError(
      400,
      "Message total contains 204 messages. [ERROR]: History was truncated/replaced — send a shorter prompt."
    );
    const formatted = formatProviderError(error);
    expect(formatted).toMatch(/history was truncat/i);
    expect(formatted).toMatch(/HTTP 400/i);
    expect(formatted).not.toContain("[ERROR]");
  });
});

describe("model_not_found", () => {
  const notFound = (status: number, body: unknown) =>
    makeProviderHttpError(status, typeof body === "string" ? body : JSON.stringify(body));

  it.each([
    [
      "OpenAI code",
      notFound(404, {
        error: {
          code: "model_not_found",
          message: "The model `gpt-old` does not exist or you do not have access to it."
        }
      })
    ],
    [
      "Anthropic not_found_error",
      notFound(404, {
        type: "error",
        error: { type: "not_found_error", message: "model: claude-old" }
      })
    ],
    ["Ollama", notFound(404, { error: 'model "qwen-old" not found, try pulling it first' })],
    [
      "Gemini",
      notFound(404, { error: { message: "models/gemini-old is not found for API version v1beta" } })
    ],
    [
      "retired",
      notFound(400, {
        error: {
          message: "The model `mixtral-old` has been decommissioned and is no longer supported."
        }
      })
    ],
    ["invalid id", notFound(400, { error: { message: "foo/bar is not a valid model ID" } })]
  ])("classifies %s with a fixed, safe remedy", (_label, error) => {
    expect(isModelNotFoundError(error)).toBe(true);
    const normalized = normalizeProviderError(error);
    expect(normalized.kind).toBe("model_not_found");
    expect(normalized.title).toBe(MODEL_NOT_FOUND_TITLE);
    expect(normalized.detail).toContain("model picker");
    expect(normalized.detail).not.toContain("{");
  });

  it("does not claim transient or unrelated failures", () => {
    expect(
      isModelNotFoundError(notFound(503, { error: { message: "model not found in pool" } }))
    ).toBe(false);
    expect(
      isModelNotFoundError(
        notFound(400, {
          error: { message: "This model's maximum context length is 32768 tokens." }
        })
      )
    ).toBe(false);
    expect(isModelNotFoundError(notFound(404, "Not Found"))).toBe(false);
    expect(normalizeProviderError(notFound(404, "Not Found")).kind).toBe("provider_rejected");
  });

  it("a missing model on /responses is not a missing endpoint (no permanent Chat fallback latch)", () => {
    expect(isMissingOpenAiResponsesEndpoint(notFound(404, "Not Found"))).toBe(true);
    expect(
      isMissingOpenAiResponsesEndpoint(
        notFound(404, {
          error: { code: "model_not_found", message: "The model `x` does not exist." }
        })
      )
    ).toBe(false);
  });

  it("formats the preflight notice with the pick and the remedy", () => {
    expect(formatModelNotFoundNotice({ model: "gpt-old", providerName: "OpenAI" })).toBe(
      "Model not available: “gpt-old” is not in OpenAI's current model list. Pick another model in the model picker, then send again."
    );
  });
});

describe("unreachable provider is never a missing model", () => {
  it("keeps transport-only failures out of model_not_found", () => {
    const dropped = new ProviderNetworkError(
      "Cannot reach the provider: model list request failed, host not found"
    );
    expect(isModelNotFoundError(dropped)).toBe(false);
    expect(normalizeProviderError(dropped).kind).not.toBe("model_not_found");
    expect(isModelNotFoundError(new CircuitOpenError("model unknown, circuit open"))).toBe(false);
  });
});

describe("a refused connection to a local server", () => {
  const refused = (loopback: boolean) =>
    new ProviderNetworkError("connect ECONNREFUSED", undefined, {
      host: loopback ? "127.0.0.1:1234" : "models.example.net",
      loopback,
      code: "ECONNREFUSED"
    });

  it("is recognised as such only for this machine's own server", () => {
    expect(isRefusedByLocalServer(refused(true))).toBe(true);
    expect(isRefusedByLocalServer(refused(false))).toBe(false);
    expect(isRefusedByLocalServer(new ProviderNetworkError("terminated"))).toBe(false);
  });

  it("names the endpoint and says the local server is not running", () => {
    const local = normalizeProviderError(refused(true));
    expect(local.kind).toBe("provider_unreachable");
    expect(local.detail).toContain("127.0.0.1:1234");
    expect(local.detail).toContain("not running");
    const hosted = normalizeProviderError(refused(false));
    expect(hosted.kind).toBe("provider_unreachable");
    expect(hosted.detail).toContain("models.example.net");
    expect(hosted.detail).not.toContain("not running");
  });
});

describe("authentication failures", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const rejected = () =>
    makeProviderHttpError(
      401,
      JSON.stringify({ error: { type: "authentication_error", message: "Invalid credential" } })
    );

  it("asks to check the key when the runtime holds the keys it was given", () => {
    const normalized = normalizeProviderError(rejected());
    expect(normalized.kind).toBe("auth_missing");
    expect(normalized.detail).toContain("API key");
  });

  it("says the keys have not arrived while the host's hand-over is still pending", () => {
    vi.spyOn(hostKeyHandoff, "isPending").mockReturnValue(true);
    const normalized = normalizeProviderError(rejected());
    expect(normalized.kind).toBe("auth_missing");
    expect(normalized.detail).toContain("Keychain");
    expect(normalized.detail).not.toContain("API key");
  });
});
