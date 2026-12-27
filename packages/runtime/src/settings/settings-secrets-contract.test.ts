import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  API_KEY_FIELDS,
  customSlotCredentialKey,
  keyedProviderCredentialKey
} from "./settings-redaction.js";

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/settings-secrets.json", import.meta.url), "utf8")
) as {
  fields: string[];
  customSlotKeys: Array<{ slotId: string; key: string }>;
  keyedProviderKeys: Array<{ providerId: string; key: string }>;
};

describe("contracts/settings-secrets.json", () => {
  it("lists the secret settings fields", () => {
    expect(contract.fields).toEqual(API_KEY_FIELDS);
  });

  it("derives the slot and catalog credential keys", () => {
    for (const { slotId, key } of contract.customSlotKeys) {
      expect(customSlotCredentialKey(slotId), slotId).toBe(key);
    }
    for (const { providerId, key } of contract.keyedProviderKeys) {
      expect(keyedProviderCredentialKey(providerId), providerId).toBe(key);
    }
  });
});
