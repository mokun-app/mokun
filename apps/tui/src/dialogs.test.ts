import { describe, expect, it } from "vitest";

import type { App } from "./app.js";
import { allowAlways } from "./dialogs.js";

type Choice = Parameters<typeof allowAlways>[2];

function recorder(failOn?: string) {
  const calls: Array<[string, unknown]> = [];
  const app = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === failOn) throw new Error("disk full");
    }
  } as unknown as App;
  return { app, calls };
}

const choice = (kind: string, extra: object): Choice =>
  ({ id: kind, kind, label: kind, ...extra }) as unknown as Choice;

describe("allowAlways", () => {
  it("sends a remembered path with the answer itself", async () => {
    const { app, calls } = recorder();
    await allowAlways(app, "call-1", choice("path", { value: "src/" }));
    expect(calls).toEqual([
      ["resolvePermission", { allowed: true, toolCallId: "call-1", rememberPathPrefix: "src/" }]
    ]);
  });

  it("saves a command prefix before it allows", async () => {
    const { app, calls } = recorder();
    await allowAlways(app, "call-1", choice("prefix", { values: ["npm test"] }));
    expect(calls).toEqual([
      ["addAllowedCommands", { prefixes: ["npm test"] }],
      ["resolvePermission", { allowed: true, toolCallId: "call-1" }]
    ]);
  });

  it("denies when the scope cannot be saved", async () => {
    const { app, calls } = recorder("allowMcpTools");
    await expect(
      allowAlways(app, "call-1", choice("mcpTool", { values: ["pantry/list"] }))
    ).rejects.toThrow("disk full");
    expect(calls.at(-1)).toEqual(["resolvePermission", { allowed: false, toolCallId: "call-1" }]);
  });
});
