import { describe, expect, it } from "vitest";

import { testHost } from "../test-support/host.js";
import { hooks } from "./hooks.js";

const hook = (id: string, command: string, on = true) => ({ id, event: "Stop", command, on });
const shown = {
  path: "/w/.mokun/hooks.json",
  json: "{}",
  enabled: true,
  sources: [
    { id: "managed", kind: "managed", path: "/m", state: "trusted", hooks: [hook("m", "audit")] },
    {
      id: "project",
      kind: "project",
      path: "/w/.mokun/hooks.json",
      state: "trusted",
      hooks: [hook("a", "./check.sh"), hook("b", "./format.sh", false)]
    },
    {
      id: "plugin:kit",
      kind: "plugin",
      name: "kit",
      path: "/kit",
      state: "untrusted",
      hash: "sha256:1",
      hooks: [hook("k", "notify.sh")]
    }
  ]
};
const answers = { getProjectHooks: shown, switchProjectHook: {}, trustHookSource: {} };

async function open(payload = shown) {
  const host = testHost({ ...answers, getProjectHooks: payload });
  await hooks(host.app);
  return host;
}

describe("/hooks", () => {
  it("lists every hook with its state under who declares it", async () => {
    const host = await open();
    expect(host.top().options.items.map(({ section, label }) => [section, label])).toEqual([
      ["From your organization", "on  audit"],
      ["Project", "on  ./check.sh"],
      ["Project", "off ./format.sh"],
      ["kit · These do not run until you allow them.", "not allowed notify.sh"]
    ]);
  });

  it("switches the picked hook, or all of them", async () => {
    const host = await open();
    await host.pick("off ./format.sh");
    expect(host.calls).toContainEqual(["switchProjectHook", { hookId: "b", on: true }]);
    host.top().options.keys![0]!.run({ label: "" }, -1);
    expect(host.calls).toContainEqual(["switchProjectHook", { on: false }]);
  });

  it("allows a waiting source after showing its commands", async () => {
    const host = await open();
    await host.pick("not allowed notify.sh");
    expect(host.top().options.lead?.join("\n")).toContain("notify.sh");
    expect(host.calls.map(([method]) => method)).not.toContain("trustHookSource");
    await host.pick("Yes");
    expect(host.calls).toContainEqual([
      "trustHookSource",
      { sourceId: "plugin:kit", hash: "sha256:1" }
    ]);
  });

  it("leaves the organization's hooks alone", async () => {
    const host = await open();
    await host.pick("on  audit");
    expect(host.calls.map(([method]) => method)).not.toContain("switchProjectHook");
  });
});
