import { afterEach, describe, expect, it } from "vitest";

import type { ProviderMessage } from "../provider/openai-provider-types.js";
import {
  clearLearnedVisionServingUnavailable,
  canRemediateImageInputUnsupported,
  isImageInputUnsupportedRejection,
  isVisionServingUnavailable,
  recordLearnedVisionServingUnavailable,
  resetLearnedVisionServingUnavailable,
  resolveEffectiveVisionSupport,
  imageOmittedNotice,
  isImageOmittedNotice,
  stripImageUrlContentBlocks
} from "./vision-serving-capability.js";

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

describe("vision-serving-capability", () => {
  afterEach(() => {
    resetLearnedVisionServingUnavailable();
  });

  it("classifies llama mmproj / image-input 500s and ignores unrelated errors", () => {
    expect(
      isImageInputUnsupportedRejection(
        providerError("Provider request failed with 500", {
          status: 500,
          body: JSON.stringify({
            error: {
              code: 500,
              message:
                "image input is not supported - hint: if this is unexpected, you may need to provide the mmproj",
              type: "server_error"
            }
          })
        })
      )
    ).toBe(true);
    expect(
      isImageInputUnsupportedRejection(
        providerError("out of memory", { status: 500, body: "CUDA OOM" })
      )
    ).toBe(false);
    expect(
      isImageInputUnsupportedRejection(
        providerError("image input is not supported", { status: 401 })
      )
    ).toBe(false);
  });

  it("lifts a learned denial once the endpoint reports vision for the model", () => {
    const identity = { provider: "local", endpointUrl: "http://127.0.0.1:1234/v1" };
    recordLearnedVisionServingUnavailable("shared-alias", identity);
    expect(isVisionServingUnavailable("shared-alias", identity)).toBe(true);
    clearLearnedVisionServingUnavailable("http://127.0.0.1:1234/v1", "shared-alias");
    expect(isVisionServingUnavailable("shared-alias", identity)).toBe(false);
  });

  it("keeps catalog vision until a serving denial is learned", () => {
    expect(resolveEffectiveVisionSupport("Qwen/Qwen3.6-35B-A3B", true)).toBe(true);
    recordLearnedVisionServingUnavailable("Qwen/Qwen3.6-35B-A3B");
    expect(isVisionServingUnavailable("Qwen/Qwen3.6-35B-A3B")).toBe(true);
    expect(resolveEffectiveVisionSupport("Qwen/Qwen3.6-35B-A3B", true)).toBe(false);
    expect(resolveEffectiveVisionSupport("other-model", true)).toBe(true);
  });

  it("catalog false stays false without learning", () => {
    expect(resolveEffectiveVisionSupport("text-only", false)).toBe(false);
  });

  it("only remediates once per model id", () => {
    const error = providerError("Provider HTTP 500", {
      status: 500,
      body: "image input is not supported - provide the mmproj"
    });
    expect(canRemediateImageInputUnsupported(error, "fresh-vision")).toBe(true);
    recordLearnedVisionServingUnavailable("fresh-vision");
    expect(canRemediateImageInputUnsupported(error, "fresh-vision")).toBe(false);
  });

  it("isolates a learned vision denial across serving endpoints for the same model id", () => {
    const first = { provider: "local", endpointUrl: "http://127.0.0.1:1234/v1" };
    const second = { provider: "local", endpointUrl: "http://127.0.0.1:1235/v1" };
    recordLearnedVisionServingUnavailable("shared-alias", first);
    expect(isVisionServingUnavailable("shared-alias", first)).toBe(true);
    expect(isVisionServingUnavailable("shared-alias", second)).toBe(false);
    expect(resolveEffectiveVisionSupport("shared-alias", true, second)).toBe(true);
  });

  it("invalidates a learned denial when the served model fingerprint changes", () => {
    const first = {
      provider: "local",
      endpointUrl: "http://127.0.0.1:1234/v1",
      instanceFingerprint: "weights-a"
    };
    const reloaded = { ...first, instanceFingerprint: "weights-b" };

    recordLearnedVisionServingUnavailable("shared-alias", first);
    expect(isVisionServingUnavailable("shared-alias", first)).toBe(true);
    expect(isVisionServingUnavailable("shared-alias", reloaded)).toBe(false);
  });

  it("strips image_url blocks from history messages", () => {
    const messages: ProviderMessage[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "see this" },
          { type: "image_url", image_url: { url: "data:image/png;base64,xx" } }
        ]
      },
      { role: "assistant", content: "ok" }
    ];
    expect(stripImageUrlContentBlocks(messages)).toBe(true);
    expect(messages[0]?.content).toBe("see this");
    expect(stripImageUrlContentBlocks(messages)).toBe(false);
  });

  it("stands a notice in for an image-only message and names the paths it can be seen at", () => {
    const messages: ProviderMessage[] = [
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: "data:image/png;base64,xx" } }]
      }
    ];
    expect(stripImageUrlContentBlocks(messages)).toBe(true);
    expect(messages[0]?.content).toBe(
      "[Image omitted: serving stack rejected image input (no mmproj / vision projector). Screenshot paths in tool JSON remain usable as text.]"
    );
    const notice = imageOmittedNotice("too large", {
      refs: ["/work/a.png"],
      recovery: "Reopen it."
    });
    expect(notice).toBe("[Image omitted: too large (/work/a.png). Reopen it.]");
    expect(isImageOmittedNotice(notice)).toBe(true);
  });
});
