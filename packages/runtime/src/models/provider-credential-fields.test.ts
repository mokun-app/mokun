import { describe, expect, it } from "vitest";

import { customEndpointFields, providerFieldLayout } from "./provider-credential-fields.js";
import { PROVIDER_REGISTRY } from "./provider-registry.js";

const rows = Object.values(PROVIDER_REGISTRY);

describe("providerFieldLayout", () => {
  it("gives every key-based provider a secret API key field", () => {
    for (const meta of rows.filter((m) => m.requiresApiKey && !m.signIn)) {
      const key = providerFieldLayout(meta).fields.find((f) => f.kind === "apiKey");
      expect(key?.secret, meta.id).toBe(true);
    }
  });

  it("keeps a keyed-map entry scoped to its own provider id", () => {
    for (const meta of rows) {
      for (const field of providerFieldLayout(meta).fields) {
        if (!field.setting.startsWith("map:")) continue;
        expect(field.setting, meta.id).toMatch(
          new RegExp(`^map:(providerApiKeys|providerBaseUrls):${meta.id}$`)
        );
      }
    }
  });

  it("derives catalog providers from the row and keeps sign-in rows fieldless", () => {
    const zai = providerFieldLayout(PROVIDER_REGISTRY.zai);
    expect(zai.fields.map((f) => f.setting)).toEqual([
      "map:providerApiKeys:zai",
      "map:providerBaseUrls:zai"
    ]);
    expect(zai.fields[1]).toMatchObject({
      optional: true,
      placeholder: PROVIDER_REGISTRY.zai.defaultBaseUrl
    });
    expect(providerFieldLayout(PROVIDER_REGISTRY.chatgpt).fields).toEqual([]);
    expect(providerFieldLayout(PROVIDER_REGISTRY.opencodego).notice).toBe("opencodego_models");
    expect(providerFieldLayout(PROVIDER_REGISTRY.azure).notice).toBe("azure_deployment_names");
  });

  it("declares the address and the optional key of a custom endpoint and of each slot", () => {
    expect(providerFieldLayout(PROVIDER_REGISTRY.custom).fields).toEqual(
      customEndpointFields("custom")
    );
    expect(customEndpointFields("custom:lab")).toEqual([
      {
        kind: "baseUrl",
        setting: "slot:custom:lab:baseUrl",
        placeholder: "https://your-endpoint/v1"
      },
      {
        kind: "apiKey",
        setting: "slot:custom:lab:apiKey",
        placeholder: "…",
        secret: true,
        optional: true
      }
    ]);
  });
});
