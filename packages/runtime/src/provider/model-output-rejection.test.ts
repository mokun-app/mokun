import { describe, expect, it } from "vitest";
import { resolveGenerationResumePolicy } from "../agent/generation-resume-policy.js";
import { isTransientProviderError } from "./hosted-transport-policy.js";
import { makeProviderHttpError, ProviderStreamError } from "./openai-error-mapping.js";
import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";
import { normalizeProviderError } from "./provider-errors.js";
import { isModelOutputRejection } from "./provider-error-classes.js";

/** A server that parses the generation and refuses it mid-stream (2026-10-05 eval, Splash). */
const REJECTION_ENVELOPE = {
  error: {
    message: "model repeated tool parameter ops in a call of edit_document",
    type: "server_error",
    code: "invalid_model_output"
  }
};

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

describe("model output rejection — provider classification", () => {
  it("keeps the envelope's protocol fields on an in-stream error", () => {
    const error = thrownBy(() =>
      parseSseEventToChunks("", JSON.stringify(REJECTION_ENVELOPE), createSseParseState())
    );
    expect(error).toBeInstanceOf(ProviderStreamError);
    expect(error).toMatchObject({
      message: "model repeated tool parameter ops in a call of edit_document",
      providerCode: "invalid_model_output",
      providerType: "server_error"
    });
  });

  it("ignores non-string protocol fields (a numeric status code is not a class)", () => {
    const error = thrownBy(() =>
      parseSseEventToChunks(
        "",
        JSON.stringify({ error: { code: 500, message: "boom", type: "server_error" } }),
        createSseParseState()
      )
    ) as ProviderStreamError;
    expect(error.providerCode).toBeUndefined();
    expect(isModelOutputRejection(error)).toBe(false);
  });

  it("recognizes the declared class in a stream envelope and an HTTP error body", () => {
    const fromStream = new ProviderStreamError("model returned malformed tool XML", {
      code: "invalid_model_output",
      type: "server_error"
    });
    const fromHttp = makeProviderHttpError(500, JSON.stringify(REJECTION_ENVELOPE));
    expect(isModelOutputRejection(fromStream)).toBe(true);
    expect(isModelOutputRejection(fromHttp)).toBe(true);
  });

  it("never matches on prose or on a generic server error", () => {
    expect(
      isModelOutputRejection(
        new Error("model repeated tool parameter ops in a call of edit_document")
      )
    ).toBe(false);
    expect(
      isModelOutputRejection(
        new ProviderStreamError("internal server error", { code: "internal_server_error" })
      )
    ).toBe(false);
    expect(
      isModelOutputRejection(
        makeProviderHttpError(
          500,
          JSON.stringify({ error: { message: "internal server error", type: "server_error" } })
        )
      )
    ).toBe(false);
    expect(isModelOutputRejection("invalid_model_output")).toBe(false);
  });

  it("normalizes to model_output_rejected before the >=500 'Provider unavailable' branch", () => {
    const http = normalizeProviderError(
      makeProviderHttpError(500, JSON.stringify(REJECTION_ENVELOPE))
    );
    expect(http.kind).toBe("model_output_rejected");
    expect(http.detail).toContain("model repeated tool parameter ops in a call of edit_document");
    expect(http.detail).not.toContain("{");
    const stream = normalizeProviderError(
      new ProviderStreamError(REJECTION_ENVELOPE.error.message, REJECTION_ENVELOPE.error)
    );
    expect(stream.kind).toBe("model_output_rejected");
    expect(stream.title).toBe("The answer was refused");
    const plain = normalizeProviderError(
      makeProviderHttpError(
        500,
        JSON.stringify({ error: { message: "internal server error", type: "server_error" } })
      )
    );
    expect(plain.kind).toBe("provider_rejected");
  });

  it("is not transient: a blind pre-chunk replay would resample without telling the model", () => {
    expect(
      isTransientProviderError(makeProviderHttpError(500, JSON.stringify(REJECTION_ENVELOPE)))
    ).toBe(false);
    expect(isTransientProviderError(makeProviderHttpError(500, "internal server error"))).toBe(
      true
    );
  });

  it("allows Continue after a refused output", () => {
    expect(
      resolveGenerationResumePolicy({
        generating: false,
        generationPhase: "failed",
        generationNotice:
          "The answer was refused: The provider refused the model's output as invalid request.",
        generationFailureKind: "model_output_rejected"
      })
    ).toEqual({ canResume: true });
  });
});
