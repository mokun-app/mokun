import { describe, expect, it } from "vitest";

import type { AppSettings } from "../settings/app-settings.js";
import { withOfferedModel, withoutOfferedModel } from "./offered-models.js";

const FINCH = "acme/Finch-4B-GGUF:Q4_K_M";
const settings = (over: Partial<AppSettings>) => over as AppSettings;

describe("the chat menu's own models", () => {
  it("starts new chats with the first model when none was chosen", () => {
    expect(withOfferedModel(settings({}), FINCH)).toMatchObject({
      provider: "mokun",
      defaultModel: FINCH,
      enabledModels: [{ provider: "mokun", model: FINCH }]
    });
  });

  it("leaves the user's choice alone and lists a model once", () => {
    const before = settings({
      provider: "openai",
      defaultModel: "gpt-test",
      enabledModels: [{ provider: "openai", model: "gpt-test" }]
    });
    const twice = withOfferedModel(withOfferedModel(before, FINCH), FINCH);
    expect(twice).toMatchObject({ provider: "openai", defaultModel: "gpt-test" });
    expect(twice.enabledModels).toHaveLength(2);
  });

  it("takes a deleted model out, also as the default", () => {
    const gone = withoutOfferedModel(withOfferedModel(settings({}), FINCH), FINCH);
    expect(gone).toMatchObject({ provider: "", defaultModel: "", enabledModels: [] });
  });
});
