import { describe, expect, it } from "vitest";
import { ownHookEntries, projectHookEntries, readProjectHooksPayload } from "./project-hooks.js";

const group = (command: string) => [{ matcher: "*", hooks: [{ type: "command", command }] }];

describe("projectHookEntries", () => {
  it("lists every command with the moment it runs, unknown moments last", () => {
    const entries = projectHookEntries(
      JSON.stringify({
        hooks: { Zeta: group("late"), Stop: group("done.sh"), PreToolUse: group("check.sh") }
      })
    );
    expect(entries.map((entry) => entry.command)).toEqual(["check.sh", "done.sh", "late"]);
    expect(entries[2]?.moment).toBe("Zeta");
  });

  it("lists nothing for a file that is off, broken or empty", () => {
    expect(
      projectHookEntries(JSON.stringify({ enabled: false, hooks: { Stop: group("x") } }))
    ).toEqual([]);
    expect(projectHookEntries('{ "hooks": ')).toEqual([]);
    expect(projectHookEntries("")).toEqual([]);
  });
});

describe("ownHookEntries", () => {
  it("lists what is not approved yet, but not the template a project without hooks gets", () => {
    const json = JSON.stringify({ hooks: { Stop: group("done.sh") } });
    const listed = (state: "untrusted" | "inactive") =>
      ownHookEntries({ path: "/w/hooks.json", json, trust: { state } }).length;
    expect(listed("untrusted")).toBe(1);
    expect(listed("inactive")).toBe(0);
    expect(ownHookEntries(null)).toEqual([]);
  });
});

describe("readProjectHooksPayload", () => {
  it("keeps a known trust state and drops an unknown one", () => {
    expect(
      readProjectHooksPayload({ path: "/w/hooks.json", json: "{}", trust: { state: "trusted" } })
        .trust
    ).toEqual({ state: "trusted" });
    expect(readProjectHooksPayload({ trust: { state: "odd" } })).toEqual({ path: "", json: "" });
  });
});
