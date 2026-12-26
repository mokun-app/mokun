import { describe, expect, it } from "vitest";

import { decodeResponseText } from "./web-fetch-page.js";
import { TEXT_BODY_MAX_BYTES } from "./web-search-page-fetch.js";

const CHUNK_BYTES = 1024 * 1024;

describe("web_fetch body download", () => {
  it("stops reading a huge text body at the cap and cancels the rest", async () => {
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 64) return controller.close();
        controller.enqueue(new Uint8Array(CHUNK_BYTES).fill(0x61));
      },
      cancel() {
        cancelled = true;
      }
    });
    const text = await decodeResponseText(new Response(body), "text/plain");
    expect(text.length).toBe(TEXT_BODY_MAX_BYTES);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(16);
  });
});
