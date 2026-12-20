import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { writeLocalKeySecretConsent } from "./secret-store-consent.js";
import { secretStoreStatus } from "./secret-store-status.js";

describe("secretStoreStatus", () => {
  it("reports an unanswered question as null", () => {
    expect(secretStoreStatus(makeTempDirSync("mokun-status-"), {})).toMatchObject({
      localKeyConsent: null,
      envConsent: false
    });
  });

  it("reports the recorded answer and the operator's env consent", () => {
    const dir = makeTempDirSync("mokun-status-");
    writeLocalKeySecretConsent(dir, false);
    expect(secretStoreStatus(dir, { MOKUN_SECRET_STORE: "file" })).toMatchObject({
      localKeyConsent: false,
      envConsent: true
    });
  });
});
