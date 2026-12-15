import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("react-effects-settled", () => {
  it("queues behind React's own work: both load the same scheduler", () => {
    const ofReact = createRequire(require.resolve("react-dom")).resolve("scheduler");
    // A React update with another scheduler version needs the same one in this package.json.
    expect(require.resolve("scheduler")).toBe(ofReact);
  });
});
