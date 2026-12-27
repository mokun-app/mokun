import { describe, expect, it } from "vitest";

import { DocSyncController } from "./docsync-controller.js";
import type { DocSyncService } from "./docsync-service.js";

describe("DocSyncController state", () => {
  it("leaves every working state when the service throws", async () => {
    const fail = async (): Promise<never> => {
      throw new Error("registry unreachable");
    };
    const controller = new DocSyncController({ workspaceRoot: "/nowhere", enabled: true });
    controller.service = { detect: fail, sync: fail, search: fail } as unknown as DocSyncService;
    for (const work of [
      () => controller.detect(),
      () => controller.sync(),
      () => controller.search("routing")
    ]) {
      await work();
      expect(controller.state.state).toBe("error");
    }
  });
});
