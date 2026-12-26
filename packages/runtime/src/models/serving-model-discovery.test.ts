import { describe, expect, it } from "vitest";
import { parseOpenAIModelServingCatalog } from "./serving-model-discovery.js";

describe("serving model descriptor normalization", () => {
  it("keeps generic OpenAI catalog capability evidence explicitly unreported", () => {
    const body = { data: [{ id: "local-model", aliases: ["alias"], meta: { n_ctx: 4096 } }] };
    const descriptor = parseOpenAIModelServingCatalog(body, "alias");
    const same = parseOpenAIModelServingCatalog(body, "alias");

    expect(descriptor?.identity.status).toBe("exact-match");
    expect(descriptor?.contextTokens.value).toBe(4096);
    expect(descriptor?.capabilities.vision.status).toBe("not-reported");
    expect(descriptor?.capabilities.toolUse.status).toBe("not-reported");
    expect(descriptor?.capabilities.reasoning.status).toBe("not-reported");
    expect(descriptor?.fingerprint.fingerprint).toBe(same?.fingerprint.fingerprint);
    expect(descriptor?.fingerprint.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it("takes a listing row's own vision claim, never one inferred from the id", () => {
    const vision = (row: Record<string, unknown>) =>
      parseOpenAIModelServingCatalog({ data: [{ id: "m", ...row }] }, "m")?.capabilities.vision;

    expect(vision({ vision: true })).toMatchObject({ status: "reported", value: true });
    expect(vision({ input_modalities: ["text", "image"] })).toMatchObject({
      status: "reported",
      value: true
    });
    expect(vision({ input_modalities: ["text"] })).toMatchObject({
      status: "reported",
      value: false
    });
    expect(vision({ id: "some-vl-vision-model" })?.status).toBe("not-reported");
  });
});
