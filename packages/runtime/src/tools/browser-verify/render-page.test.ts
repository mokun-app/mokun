import { describe, expect, it, vi } from "vitest";

import { resolveDeadline } from "../../utils/learned-deadline.js";

const release = vi.fn();
const fakeContext = {
  addInitScript: async () => undefined,
  routeWebSocket: async () => undefined,
  route: async () => undefined,
  newPage: async () => ({ setDefaultTimeout: () => undefined }),
  close: async () => undefined
};
let contextFactory: () => Promise<unknown> = async () => {
  throw new Error("context refused");
};
const newContext = vi.fn(() => contextFactory());

vi.mock("./warm-session.js", () => ({
  acquireWarmBrowser: vi.fn(async () => ({ browser: { newContext }, fromPool: false })),
  releaseWarmBrowser: release
}));

describe("withRenderPage", () => {
  it("returns the warm browser when the context cannot be created", async () => {
    const { withRenderPage } = await import("./render-page.js");
    await expect(withRenderPage({}, async () => "done")).rejects.toThrow("context refused");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("cuts a render at its learned deadline, names the cut, and learns from finished renders", async () => {
    contextFactory = async () => fakeContext;
    const { RenderDeadlineError, renderDeadline, withRenderPage } =
      await import("./render-page.js");
    const learn = renderDeadline("test-kind", 200);
    const bounds = { floorMs: 200, ceilingMs: 600, priorMs: 200 };
    const hung = withRenderPage({ learn }, () => new Promise<never>(() => undefined));
    await expect(hung).rejects.toBeInstanceOf(RenderDeadlineError);
    await expect(hung).rejects.toThrow(/cut at 200 ms \(prior\)/);
    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ ms: 400, backoff: 1, samples: 1 });
    await expect(withRenderPage({ learn }, async () => "done")).resolves.toBe("done");
    expect(resolveDeadline(learn.key, bounds)).toMatchObject({ ms: 200, backoff: 0, samples: 2 });
  });
});
