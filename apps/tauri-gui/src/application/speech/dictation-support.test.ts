import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DICTATION_MAX_BYTES } from "./dictation-support.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/client-transport-limits.json", import.meta.url),
    "utf8"
  )
) as { speechDictationMaxBytes: number };

describe("dictation limits", () => {
  it("ends the capture at the runtime's recording cap", () => {
    expect(DICTATION_MAX_BYTES).toBe(contract.speechDictationMaxBytes);
  });
});
