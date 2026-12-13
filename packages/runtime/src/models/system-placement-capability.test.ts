import { afterEach, describe, expect, it } from "vitest";

import {
  canRemediateStrictLeadingSystem,
  getLearnedSystemPlacement,
  isStrictLeadingSystemRejection,
  recordLearnedSystemPlacement,
  resetLearnedSystemPlacement,
  resolveEffectiveSystemPlacement
} from "./system-placement-capability.js";

function providerError(
  message: string,
  options?: { status?: number; body?: string }
): Error & {
  status?: number;
  providerDiagnostics?: { status?: number; responseBodyPreview?: string };
} {
  const error = new Error(message) as Error & {
    status?: number;
    providerDiagnostics?: { status?: number; responseBodyPreview?: string };
  };
  if (options?.status !== undefined) error.status = options.status;
  if (options?.body !== undefined || options?.status !== undefined) {
    error.providerDiagnostics = {
      ...(options?.status !== undefined ? { status: options.status } : {}),
      ...(options?.body !== undefined ? { responseBodyPreview: options.body } : {})
    };
  }
  return error;
}

describe("system-placement-capability", () => {
  afterEach(() => {
    resetLearnedSystemPlacement();
  });

  it("classifies a message API that rejects the system role itself", () => {
    // Anthropic-style body: JSON-escaped quotes around the role.
    const body =
      '{"type":"error","error":{"type":"invalid_request_error","message":"messages.3: Unexpected role \\"system\\". The Messages API accepts a top-level `system` parameter."}}';
    expect(
      isStrictLeadingSystemRejection(
        providerError(`Anthropic request failed 400: ${body}`, { status: 400 })
      )
    ).toBe(true);
    expect(
      isStrictLeadingSystemRejection(providerError("Unexpected role 'tool'", { status: 400 }))
    ).toBe(false);
  });

  it("classifies a strict-alternation template rejection (two user rows in a row)", () => {
    expect(
      isStrictLeadingSystemRejection(
        providerError("Provider HTTP 500", {
          status: 500,
          body: "raise_exception('Conversation roles must alternate user/assistant/user/assistant/...')"
        })
      )
    ).toBe(true);
  });

  it("classifies the Qwen Jinja raise and ignores unrelated 500s", () => {
    expect(
      isStrictLeadingSystemRejection(
        providerError("Provider HTTP 500", {
          status: 500,
          body: "raise_exception('System message must be at the beginning.')"
        })
      )
    ).toBe(true);
    expect(
      isStrictLeadingSystemRejection(
        providerError("out of memory", { status: 500, body: "CUDA OOM" })
      )
    ).toBe(false);
    expect(
      isStrictLeadingSystemRejection(
        providerError("System message must be at the beginning.", { status: 401 })
      )
    ).toBe(false);
    // Some OpenAI-compatible servers encode the 500 inside an HTTP-200 SSE
    // error envelope, so the stream parser can only preserve the message.
    expect(
      isStrictLeadingSystemRejection(new Error("System message must be at the beginning."))
    ).toBe(true);
  });

  it("learns leading_only once and never downgrades", () => {
    expect(resolveEffectiveSystemPlacement("unknown-local")).toBe("leading_or_interleaved");
    recordLearnedSystemPlacement("unknown-local", "leading_only");
    expect(getLearnedSystemPlacement("unknown-local")).toBe("leading_only");
    expect(resolveEffectiveSystemPlacement("unknown-local")).toBe("leading_only");
    expect(resolveEffectiveSystemPlacement("unknown-local", "leading_or_interleaved")).toBe(
      "leading_only"
    );
    recordLearnedSystemPlacement("unknown-local", "leading_or_interleaved");
    expect(getLearnedSystemPlacement("unknown-local")).toBe("leading_only");
  });

  it("honors catalog leading_only without a live failure", () => {
    expect(resolveEffectiveSystemPlacement("qwen3.8-27b", "leading_only")).toBe("leading_only");
  });

  it("only remediates when effective placement is still interleaved", () => {
    const error = providerError("template error", {
      status: 500,
      body: "System message must be at the beginning."
    });
    expect(canRemediateStrictLeadingSystem(error, "fresh-model")).toBe(true);
    recordLearnedSystemPlacement("fresh-model", "leading_only");
    expect(canRemediateStrictLeadingSystem(error, "fresh-model")).toBe(false);
    expect(canRemediateStrictLeadingSystem(error, "catalog-model", "leading_only")).toBe(false);
  });

  it("keeps learned placements per model id", () => {
    recordLearnedSystemPlacement("model-a", "leading_only");
    expect(resolveEffectiveSystemPlacement("model-a")).toBe("leading_only");
    expect(resolveEffectiveSystemPlacement("model-b")).toBe("leading_or_interleaved");
  });

  it("isolates a learned placement across serving endpoints for the same model id", () => {
    const first = { provider: "local", endpointUrl: "http://127.0.0.1:1234/v1" };
    const second = { provider: "local", endpointUrl: "http://127.0.0.1:1235/v1" };
    recordLearnedSystemPlacement("shared-alias", "leading_only", first);
    expect(resolveEffectiveSystemPlacement("shared-alias", undefined, first)).toBe("leading_only");
    expect(resolveEffectiveSystemPlacement("shared-alias", undefined, second)).toBe(
      "leading_or_interleaved"
    );
  });

  it("invalidates learned placement when an alias points at a new serving fingerprint", () => {
    const first = {
      provider: "local",
      endpointUrl: "http://127.0.0.1:1234/v1",
      instanceFingerprint: "weights-a"
    };
    const reloaded = { ...first, instanceFingerprint: "weights-b" };

    recordLearnedSystemPlacement("shared-alias", "leading_only", first);
    expect(resolveEffectiveSystemPlacement("shared-alias", undefined, first)).toBe("leading_only");
    expect(resolveEffectiveSystemPlacement("shared-alias", undefined, reloaded)).toBe(
      "leading_or_interleaved"
    );
  });
});
