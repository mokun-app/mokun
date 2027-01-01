import { describe, expect, it } from "vitest";
import {
  canSwitchHooks,
  hookMoment,
  hookSourceNote,
  hookSourceTitle,
  readProjectHooksPayload
} from "./project-hooks.js";

describe("readProjectHooksPayload", () => {
  it("reads every source with its approval and its switches", () => {
    const { enabled, sources, skipped } = readProjectHooksPayload({
      path: "/ws/.mokun/hooks.json",
      json: "{}",
      enabled: false,
      sources: [
        { id: "managed", kind: "managed", path: "/m.json", state: "trusted", hooks: [] },
        {
          id: "plugin:kit@market",
          kind: "plugin",
          name: "kit",
          path: "/kit/hooks.json",
          state: "changed",
          hash: "sha256:x",
          hooks: [{ id: "k", event: "Stop", command: "notify.sh", on: false }, 7]
        },
        "odd"
      ],
      skipped: [{ event: "PreToolUse", what: "Task" }, { event: "PermissionRequest" }, 7]
    });
    expect(enabled).toBe(false);
    expect(sources.map(hookSourceTitle)).toEqual(["From your organization", "kit"]);
    expect(sources.map(canSwitchHooks)).toEqual([false, true]);
    expect(sources.map((source) => hookSourceNote(source) === null)).toEqual([true, false]);
    expect(sources[1]!.hooks).toEqual([
      { id: "k", event: "Stop", command: "notify.sh", on: false }
    ]);
    expect(skipped).toEqual(["PreToolUse (Task)", "PermissionRequest"]);
  });

  it("takes an unknown state for not allowed and an empty answer for no hooks", () => {
    const odd = { sources: [{ id: "a", kind: "claude", state: "later" }] };
    expect(readProjectHooksPayload(odd).sources[0]?.state).toBe("untrusted");
    expect(readProjectHooksPayload(null)).toEqual({
      path: "",
      json: "",
      enabled: true,
      sources: [],
      skipped: []
    });
  });

  it("names a moment it does not know by the event", () => {
    expect(hookMoment("Stop")).toBe("When an answer is finished");
    expect(hookMoment("LaterEvent")).toBe("LaterEvent");
  });
});
