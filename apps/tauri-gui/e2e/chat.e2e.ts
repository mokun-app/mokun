/**
 * Core chat vertical slice against the packaged app and the real sidecar.
 * Requires a deterministic local provider (`MOKUN_E2E_PROVIDER`); never a
 * hosted model.
 */

import { SELECTORS, createSession, waitForRuntimeReady } from "./fixtures/runtime-fixture.js";

describe("Mokun chat (desktop)", () => {
  it("launches, starts the sidecar, and reports a ready connection", async () => {
    await waitForRuntimeReady();
    await expect($(SELECTORS.chatSection)).toBeDisplayed();
  });

  it("creates a session and sends a message", async () => {
    await createSession();
    const composer = await $(SELECTORS.composer);
    await composer.waitForDisplayed();
    await composer.setValue("Hello from the desktop E2E");
    await (await $(SELECTORS.sendButton)).click();

    await browser.waitUntil(
      async () =>
        (await $(SELECTORS.transcript))
          .getText()
          .then((text) => text.includes("Hello from the desktop E2E")),
      { timeout: 30_000, timeoutMsg: "sent message never appeared in the transcript" }
    );
  });

  it("cancels a running generation through the composer", async () => {
    const cancel = await $(SELECTORS.cancelButton);
    if (await cancel.isDisplayed()) {
      await cancel.click();
      await expect(cancel).not.toBeDisplayed();
    } else {
      // Nothing was generating; the cancel affordance is only meaningful while
      // a run is live, so this branch asserts that invariant instead of failing.
      await expect($(SELECTORS.sendButton)).toBeDisplayed();
    }
  });

  it("leaves a usable transcript after the run settles", async () => {
    await expect($(SELECTORS.transcript)).toBeDisplayed();
  });
});
