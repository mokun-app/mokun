import { describe, expect, it, vi } from "vitest";
import { withUpdateCommands } from "./use-app-update.js";

describe("withUpdateCommands", () => {
  it("answers the two update commands and passes every other command on", () => {
    const dispatch = vi.fn();
    const update = { checkForUpdates: vi.fn(), restart: vi.fn() };
    const run = withUpdateCommands(dispatch, update);
    run("check-for-updates");
    run("restart-to-update");
    run("about");
    expect(update.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(update.restart).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls).toEqual([["about"]]);
  });
});
