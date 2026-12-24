import { describe, expect, it } from "vitest";

import { ProviderNotSelectedError } from "../models/unselected-provider-gateway.js";
import { normalizeProviderError } from "./provider-errors.js";
import {
  PROVIDER_FAILURE_REMEDY,
  failureNoticeExtras,
  remedyOfFailureKind
} from "./provider-failure-remedy.js";

const CLOSED_SET = ["open_providers", "pick_model", "open_context_settings"];

describe("provider failure remedy", () => {
  it("maps every kind to a remedy of the closed set or to none", () => {
    for (const [kind, remedy] of Object.entries(PROVIDER_FAILURE_REMEDY)) {
      expect(remedy === null || CLOSED_SET.includes(remedy), kind).toBe(true);
    }
  });

  it("sends credential and provider problems to Providers, missing models to the picker", () => {
    expect(remedyOfFailureKind("auth_missing")).toBe("open_providers");
    expect(remedyOfFailureKind("provider_unselected")).toBe("open_providers");
    expect(remedyOfFailureKind("quota_exhausted")).toBe("open_providers");
    expect(remedyOfFailureKind("deployment_not_found")).toBe("open_providers");
    expect(remedyOfFailureKind("model_not_found")).toBe("pick_model");
    expect(remedyOfFailureKind("model_unloaded")).toBe("pick_model");
  });

  it("leaves transient failures and unknown kinds without a remedy", () => {
    for (const kind of ["rate_limited", "timeout", "stream_stalled", "client_cancelled", "other"]) {
      expect(remedyOfFailureKind(kind)).toBeUndefined();
    }
  });

  it("derives the remedy from the kind a real failure normalizes to", () => {
    const kind = normalizeProviderError(new ProviderNotSelectedError()).kind;
    expect(remedyOfFailureKind(kind)).toBe("open_providers");
  });

  it("adds the remedy beside the copy of a failed-run notice, and nothing for a kind without one", () => {
    expect(failureNoticeExtras("model_not_found", undefined)).toEqual({ remedy: "pick_model" });
    expect(failureNoticeExtras("timeout", undefined)).toEqual({});
  });
});
