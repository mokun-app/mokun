import { describe, expect, it, vi } from "vitest";

import { navigatePastErrorPage } from "./browser-pane-settle.js";

const interrupted = () =>
  new Error(
    'page.goto: Navigation to "http://127.0.0.1:4100/" is interrupted by another navigation to "chrome-error://chromewebdata/"'
  );

describe("navigatePastErrorPage", () => {
  it("runs a navigation the previous load's error page cut off once more", async () => {
    const navigate = vi.fn().mockRejectedValueOnce(interrupted()).mockResolvedValueOnce("loaded");
    await expect(navigatePastErrorPage(navigate)).resolves.toBe("loaded");
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("gives up after the second try", async () => {
    const navigate = vi.fn().mockRejectedValue(interrupted());
    await expect(navigatePastErrorPage(navigate)).rejects.toThrow("chrome-error://");
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("passes any other failure straight through", async () => {
    const navigate = vi
      .fn()
      .mockRejectedValue(
        new Error(
          'page.goto: Navigation to "http://example.test/" is interrupted by another navigation to "http://example.test/next"'
        )
      );
    await expect(navigatePastErrorPage(navigate)).rejects.toThrow("example.test/next");
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
