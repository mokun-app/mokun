import { describe, expect, it } from "vitest";
import {
  createServedUserContentState,
  noteServedUserContent,
  restoreServedUserContentInHistory,
  userMessageHasImageContent
} from "./history-served-user-content.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

describe("history-served-user-content (R2)", () => {
  it("restores frozen multimodal user bodies after pending attachments clear", () => {
    const state = createServedUserContentState();
    const multimodal = [
      { type: "text" as const, text: "what color?" },
      { type: "image_url" as const, image_url: { url: "data:image/png;base64,abc" } }
    ];
    const history: ProviderMessage[] = [{ role: "user", content: "what color?" }];
    noteServedUserContent(state, 0, multimodal);
    restoreServedUserContentInHistory(history, state);
    expect(history[0]?.content).toEqual(multimodal);
    expect(userMessageHasImageContent(history[0]?.content)).toBe(true);
  });
});
