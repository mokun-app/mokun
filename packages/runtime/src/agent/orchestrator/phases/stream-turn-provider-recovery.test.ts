import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetLearnedSystemPlacement } from "../../../models/system-placement-capability.js";
import { resetLearnedVisionServingUnavailable } from "../../../models/vision-serving-capability.js";
import { RequestPreparationError } from "../../../provider/openai-error-mapping.js";
import {
  recoverFromProviderError,
  type ProviderRecoveryHost
} from "./stream-turn-provider-recovery.js";
import { stopAfterExhaustedStreamRecovery } from "./stream-turn-gates-shared.js";
import type { StreamTurnOutcome, TurnContext } from "./types.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

const PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT = RECOVERY_BUDGETS.providerContentInspection.limit;

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

const STOP = { sentinel: "exhausted-stop" };

vi.mock("./stream-turn-gates-shared.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./stream-turn-gates-shared.js")>()),
  stopAfterExhaustedStreamRecovery: vi.fn(() => STOP)
}));
vi.mock("../run-controls.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../run-controls.js")>()),
  setStructuredRunControl: vi.fn()
}));
vi.mock("../turn-budget-rollback.js", () => ({ rollbackTurnForRecovery: vi.fn() }));

const MODEL = "local-test-model";
const TRACE = { model: MODEL, durationMs: 1 };

function providerError(message: string): Error {
  return Object.assign(new Error(message), {
    status: 400,
    providerDiagnostics: { status: 400, responseBodyPreview: message }
  });
}

const strictSystemError = () =>
  providerError("System message must be at the beginning of the conversation");
const imageError = () => providerError("image input is not supported by this server");
const imageTooLargeError = () =>
  providerError(
    '{"error":{"message":"messages.4.content.1.image.source.base64.data: At least one of the image dimensions exceed max allowed size for many-image requests: 3000 pixels","details":{"error_code":"image_dimensions_too_large"}}}'
  );
const inspectionError = () => providerError("Input text data may contain inappropriate content.");
const payloadError = () =>
  providerError(
    "request (97384 tokens) exceeds the available context size: prompt and max_tokens exceed the context window: 97384 + 65536 > 160000"
  );
const outputCapError = () =>
  providerError(
    "max_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536."
  );

function setup(options: { allowed: boolean; attempt?: number }) {
  const history = {
    commitPayloadShrinkAsDurable: vi.fn(),
    retainRecentMessagesForPayload: vi.fn(),
    shrinkMessagesForProviderPayload: vi.fn(),
    stripImageAttachments: vi.fn()
  };
  const host = {
    history,
    traceRecorder: undefined,
    submitInput: submitInputOf("submit"),
    recordRecovery: vi.fn((event: object, limit: number) => ({
      ...event,
      attempt: options.attempt ?? 1,
      limit,
      allowed: options.allowed
    })),
    transitionTurn: vi.fn(),
    owner: { getServedContextTokens: () => undefined }
  };
  const tctx = {
    selectedModel: MODEL,
    modelProfile: { systemPlacement: undefined },
    contextBudget: 100_000,
    role: "main",
    requestMessages: [{ role: "user", content: "hello" }],
    toolSpecs: undefined,
    providerPayloadRejectionRetries: 0,
    completionMaxTokens: 65_536,
    abortSignal: { aborted: false },
    loopCtx: { output: { turnCount: 4 }, armRecoveryMode: vi.fn() }
  };
  const recover = (error: Error): Promise<StreamTurnOutcome> =>
    recoverFromProviderError(
      host as unknown as ProviderRecoveryHost,
      tctx as unknown as TurnContext,
      error,
      undefined,
      TRACE
    );
  return { host, history, tctx, recover };
}

describe("provider recovery with a spent budget", () => {
  beforeEach(() => {
    resetLearnedSystemPlacement();
    resetLearnedVisionServingUnavailable();
    vi.mocked(stopAfterExhaustedStreamRecovery).mockClear();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  const exhausted = [
    ["strict leading system placement", strictSystemError],
    ["image input unsupported", imageError],
    ["image too large", imageTooLargeError],
    ["content inspection", inspectionError],
    ["output cap", outputCapError]
  ] as const;

  it.each(exhausted)(
    "ends %s as the exhausted-recovery stop instead of throwing",
    async (_n, make) => {
      const { host, recover } = setup({ allowed: false });

      await expect(recover(make())).resolves.toBe(STOP);

      expect(stopAfterExhaustedStreamRecovery).toHaveBeenCalledTimes(1);
      expect(host.transitionTurn).not.toHaveBeenCalled();
    }
  );

  it("fails a spent payload rejection as a window too small for the request", async () => {
    const { host, recover } = setup({ allowed: false });

    await expect(recover(payloadError())).rejects.toMatchObject({
      name: "ContextWindowTooSmallError"
    });

    expect(stopAfterExhaustedStreamRecovery).not.toHaveBeenCalled();
    expect(host.transitionTurn).not.toHaveBeenCalled();
  });

  it("names the cause the stop copy renders for each class", async () => {
    for (const [make, cause] of [
      [strictSystemError, "provider_rejection"],
      [imageError, "provider_rejection"],
      [inspectionError, "provider_rejection"],
      [outputCapError, "provider_rejection"]
    ] as const) {
      vi.mocked(stopAfterExhaustedStreamRecovery).mockClear();
      await setup({ allowed: false }).recover(make());
      expect(stopAfterExhaustedStreamRecovery).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { cause }
      );
    }
  });

  it("keeps the payload shrink for Continue when content inspection is spent", async () => {
    const { history, recover } = setup({
      allowed: false,
      attempt: PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT + 1
    });

    await recover(inspectionError());

    expect(history.commitPayloadShrinkAsDurable).toHaveBeenCalledTimes(1);
    expect(history.retainRecentMessagesForPayload).not.toHaveBeenCalled();
  });

  it("still throws an error no rung owns", async () => {
    const { recover } = setup({ allowed: false });

    await expect(recover(new Error("socket closed by peer"))).rejects.toThrow("socket closed");
    expect(stopAfterExhaustedStreamRecovery).not.toHaveBeenCalled();
  });

  it.each([
    ["context pressure", payloadError],
    ["content inspection", inspectionError],
    ["a transport failure", () => new Error("socket hang up")]
  ] as const)(
    "rethrows a local request-preparation failure whose cause reads like %s, without recovery",
    async (_n, make) => {
      const { host, history, recover } = setup({ allowed: true });
      const failure = new RequestPreparationError(make());

      await expect(recover(failure)).rejects.toBe(failure);
      expect(host.recordRecovery).not.toHaveBeenCalled();
      expect(history.retainRecentMessagesForPayload).not.toHaveBeenCalled();
      expect(host.transitionTurn).not.toHaveBeenCalled();
    }
  );
});

describe("provider recovery with budget left", () => {
  beforeEach(() => {
    resetLearnedSystemPlacement();
    resetLearnedVisionServingUnavailable();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["strict leading system placement", strictSystemError, "provider_system_placement_retry"],
    ["image input unsupported", imageError, "provider_vision_serving_retry"],
    ["image too large", imageTooLargeError, "provider_image_too_large_retry"],
    ["content inspection", inspectionError, "provider_content_inspection_retry"]
  ] as const)("retries %s as before", async (_n, make, reason) => {
    const { host, recover } = setup({ allowed: true });

    const outcome = await recover(make());

    expect(outcome.kind).toBe("retry_turn");
    expect(host.transitionTurn).toHaveBeenCalledWith("assembling", reason);
    expect(stopAfterExhaustedStreamRecovery).not.toHaveBeenCalled();
  });
});
