import { describe, expect, it } from "vitest";
import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";

describe("openai stream parser provider errors", () => {
  it("promotes an OpenAI-compatible error envelope sent in an HTTP-200 SSE event", () => {
    const payload = JSON.stringify({
      error: {
        code: 500,
        message: "System message must be at the beginning.",
        type: "server_error"
      }
    });

    expect(() => parseSseEventToChunks("", payload, createSseParseState())).toThrow(
      "System message must be at the beginning."
    );
  });

  it("promotes event:error payloads that carry a message directly", () => {
    expect(() =>
      parseSseEventToChunks(
        "error",
        JSON.stringify({ message: "The stream failed." }),
        createSseParseState()
      )
    ).toThrow("The stream failed.");
  });

  it("promotes plain-text event:error payloads", () => {
    expect(() =>
      parseSseEventToChunks("error", "upstream disconnected", createSseParseState())
    ).toThrow("upstream disconnected");
  });

  it("reads a Responses response.failed error from response.error", () => {
    const run = () =>
      parseSseEventToChunks(
        "response.failed",
        JSON.stringify({
          type: "response.failed",
          response: {
            status: "failed",
            error: { code: "invalid_prompt", message: "Prompt rejected by policy." }
          }
        }),
        createSseParseState()
      );
    expect(run).toThrow("Prompt rejected by policy.");
    try {
      run();
    } catch (error) {
      expect((error as { providerCode?: string }).providerCode).toBe("invalid_prompt");
    }
  });

  it("keeps the code of a flat Responses error event", () => {
    try {
      parseSseEventToChunks(
        "",
        JSON.stringify({
          type: "error",
          code: "rate_limit_exceeded",
          message: "Slow down.",
          param: null
        }),
        createSseParseState()
      );
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toBe("Slow down.");
      expect((error as { providerCode?: string }).providerCode).toBe("rate_limit_exceeded");
    }
  });
});
