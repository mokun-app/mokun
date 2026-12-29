import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { permissions } from "./permissions.js";

const rules = {
  getPermissionRules: {
    editableLayers: [{ source: "user", path: "/c/permissions.json", allowHonored: true }],
    rules: [
      { raw: "Bash(make:*)", decision: "allow", source: "user" },
      { raw: "Read(secrets/**)", decision: "deny", source: "project" },
      { raw: "WebFetch(domain:tides.example)", decision: "allow", source: "user", site: true }
    ]
  },
  listStandingGrants: { grants: [{ kind: "command", value: "npm test" }], everywhere: 0 }
};

const press = (host: ReturnType<typeof testHost>, index: number) => {
  const { options } = host.top();
  options.keys!.find((entry) => entry.key === "ctrl+d")!.run(options.items[index]!, index);
};

describe("/permissions", () => {
  async function open() {
    const host = testHost(rules);
    await permissions(host.app);
    return host;
  }

  it("lists rules, then the grants of this project and of every project", async () => {
    const host = await open();
    expect(host.top().options.items.map((item) => [item.section, item.label, item.hint])).toEqual([
      ["Rules", "allow Bash(make:*)", "every project, your settings"],
      ["Rules", "deny  Read(secrets/**)", "this project, shared in the repository"],
      ["Always allowed in this project", "npm test", "command"],
      ["Always allowed in every project", "npm test", "command"]
    ]);
    expect(host.calls.map(([method, params]) => [method, params])).toContainEqual([
      "listStandingGrants",
      { scope: "project", workspaceRoot: host.app.folder }
    ]);
  });

  it("takes a grant back only after the question is answered", async () => {
    const host = await open();
    press(host, 3);
    expect(host.calls.map(([method]) => method)).not.toContain("revokeStandingGrants");
    await host.pick("Yes");
    expect(host.calls).toContainEqual([
      "revokeStandingGrants",
      { scope: "global", grants: [{ kind: "command", value: "npm test" }] }
    ]);
  });

  it("allows a command in this project where the asks keep their answers", async () => {
    const host = await open();
    host
      .top()
      .options.keys!.find((entry) => entry.key === "ctrl+n")!
      .run({ label: "" }, -1);
    host.top().options.items.find((item) => item.hint === "this project, a command")!.run!();
    for (const key of "npm test\r") host.top().handleInput(key);
    await settle();
    expect(host.calls).toContainEqual([
      "addAllowedCommands",
      { prefixes: ["npm test"], scope: "project", workspaceRoot: host.app.folder }
    ]);
  });

  it("removes a rule after the question, and none of a layer it does not edit", async () => {
    const host = await open();
    press(host, 1);
    await settle();
    expect(host.boxes).toHaveLength(1);
    press(host, 0);
    await host.pick("Yes");
    expect(host.calls).toContainEqual([
      "removePermissionRule",
      { layer: "user", decision: "allow", rule: "Bash(make:*)" }
    ]);
  });
});
