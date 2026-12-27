import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MAX_DICTATION_BYTES } from "../speech/dictation.js";
import { LONG_RENDER_DEADLINE_MS } from "../tools/browser-verify/render-page.js";
import { BROWSER_PANE_FRAME_WAIT_MAX_MS } from "../tools/browser-pane/browser-pane-screencast.js";
import { MAX_AUDIO_REQUEST_BYTES } from "./speech-route.js";

const contract: unknown = JSON.parse(
  readFileSync(
    new URL("../../../../contracts/client-transport-limits.json", import.meta.url),
    "utf8"
  )
);

describe("contracts/client-transport-limits.json", () => {
  it("states the runtime's bounds", () => {
    expect(contract).toMatchObject({
      browserPaneFrameWaitMaxMs: BROWSER_PANE_FRAME_WAIT_MAX_MS,
      speechAudioRequestMaxBytes: MAX_AUDIO_REQUEST_BYTES,
      speechDictationMaxBytes: MAX_DICTATION_BYTES,
      renderJobDeadlineMs: LONG_RENDER_DEADLINE_MS
    });
  });
});
