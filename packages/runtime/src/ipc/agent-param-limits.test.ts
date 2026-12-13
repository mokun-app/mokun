import { describe, expect, it } from "vitest";

import {
  AGENT_GRANT_MAX_CHARS,
  parseAgentFields
} from "../agent/sub-agent/agent-definition-fields.js";
import { AGENT_PARAM_LIMITS } from "./agent-param-limits.js";

const check = (method: string, input: Record<string, unknown>) =>
  AGENT_PARAM_LIMITS[method]!(method, input);

describe("agent request limits", () => {
  it("hold an unsaved definition of a dry run to the same limits as a save", () => {
    const run = (definition: Record<string, unknown>) => ({ name: "a", dryRun: true, definition });
    expect(() => check("runAgent", run({ prompt: "p" }))).not.toThrow();
    expect(() =>
      check("runAgent", run({ grants: ["x".repeat(AGENT_GRANT_MAX_CHARS + 1)] }))
    ).toThrow(/too long/);
    expect(() => check("runAgent", run({ prompt: "p".repeat(16_001) }))).toThrow(/prompt/);
    expect(() => check("suggestAgentName", { title: "t".repeat(121) })).toThrow(/title/);
  });

  it("cut the definition fields at the parser's own limits", () => {
    const ok = "x".repeat(AGENT_GRANT_MAX_CHARS);
    const body = (definition: Record<string, unknown>) => ({ scope: "user", definition });
    expect(() => check("saveAgent", body({ name: "a", grants: [ok] }))).not.toThrow();
    expect(() => check("saveAgent", body({ grants: [ok + "x"] }))).toThrow(/too long/);
    expect(() => check("saveAgent", body({ name: "n".repeat(65) }))).toThrow(/name is too long/);
    expect(() => check("saveAgent", body({ title: "t".repeat(121) }))).toThrow(/title/);
    expect(() =>
      check("saveAgent", body({ model: { provider: "p", id: "i".repeat(600) } }))
    ).toThrow(/model\.id/);
    expect(() => check("saveAgent", body({ notify: { mode: "m".repeat(600) } }))).toThrow(
      /notify\.mode/
    );
    expect(() => check("saveAgent", body({ script: "s".repeat(2001) }))).toThrow(/script/);
    expect(() => check("saveAgent", body({ triggers: new Array(9).fill({}) }))).toThrow(/triggers/);
    // Each saved trigger is bounded like a previewed one.
    const trigger = (extra: Record<string, unknown>) =>
      body({ triggers: [{ kind: "folder", ...extra }] });
    expect(() => check("saveAgent", trigger({ path: "p".repeat(5000) }))).toThrow(/trigger\.path/);
    expect(() => check("saveAgent", trigger({ hours: new Array(65).fill("1") }))).toThrow(
      /at most 64/
    );
    expect(() => check("saveAgent", trigger({ nested: { a: 1 } }))).toThrow(/object/);
    expect(() => check("saveAgent", trigger({ path: "~/Inbox", recursive: true }))).not.toThrow();
  });

  it("agree with the parser: a grant the request accepts the file keeps", () => {
    const rule = `Read(${"a".repeat(AGENT_GRANT_MAX_CHARS - 6)})`;
    expect(() => check("addAgentGrant", { name: "a", rule })).not.toThrow();
    const kept = parseAgentFields({ grants: [rule] }, () => undefined).grants;
    expect(kept).toEqual([rule]);
    expect(() => check("addAgentGrant", { name: "a", rule: rule + "aaaaaaa" })).toThrow();
  });

  it("bound the locale and the trigger of a preview", () => {
    expect(() => check("previewAgentTrigger", { trigger: {}, locale: "l".repeat(36) })).toThrow(
      /locale/
    );
    expect(() => check("listAgents", { locale: "l".repeat(36) })).toThrow(/locale/);
    expect(() => check("previewAgentTrigger", { trigger: { cron: "c".repeat(513) } })).toThrow(
      /trigger\.cron/
    );
    expect(() =>
      check("previewAgentTrigger", {
        trigger: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, 1]))
      })
    ).toThrow(/fields/);
    expect(() =>
      check("previewAgentTrigger", { trigger: { hours: new Array(65).fill(1) } })
    ).toThrow(/entries/);
    expect(() => check("previewAgentTrigger", { trigger: { x: { y: 1 } } })).toThrow(/object/);
    expect(() =>
      check("previewAgentTrigger", {
        trigger: { kind: "schedule", every: "day", at: "08:00", hours: [8, 9] },
        locale: "de-DE"
      })
    ).not.toThrow();
  });
});
