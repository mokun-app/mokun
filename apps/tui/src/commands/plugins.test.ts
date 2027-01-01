import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { extensionCommands } from "./extensions.js";

const run = (host: ReturnType<typeof testHost>) =>
  extensionCommands.find(({ name }) => name === "plugins")!.run(host.app, "");
const SOURCE = { url: "u", owner: "acme", repo: "kit", ref: "main", dir: "", commit: "abcdef1234" };
const preview = {
  name: "kit",
  digest: "d1",
  source: SOURCE,
  components: [{ kind: "skill", name: "lint" }],
  hooks: [{ event: "Stop", command: "hooks/check.sh" }],
  warnings: []
};

async function add(host: ReturnType<typeof testHost>, url: string): Promise<void> {
  await run(host);
  host.app.ask = (_title, _lead, submit) => {
    submit(url);
    return () => {};
  };
  host
    .top()
    .options.keys!.find(({ key }) => key === "ctrl+n")!
    .run(undefined as never, 0);
  await settle();
}

describe("/plugins", () => {
  it("shows what a plugin brings and installs what it showed, hooks off unless allowed", async () => {
    const host = testHost({
      listMokunPlugins: { plugins: [], claudeCode: [] },
      previewClaudePlugin: { success: true, preview },
      installClaudePlugin: { success: true }
    });
    await add(host, " acme/kit ");
    expect(host.top().options.lead).toEqual([
      "acme/kit @ abcdef1",
      "Skills: lint",
      "Hook Stop: hooks/check.sh"
    ]);
    await host.pick("Install, hooks stay off");
    expect(host.calls.at(-1)).toEqual([
      "installClaudePlugin",
      { url: "acme/kit", expectedDigest: "d1", allowHooks: false }
    ]);
  });

  it("lets the user pick when an address holds several", async () => {
    const choice = {
      repo: "acme/tools",
      url: "acme/tools",
      marketplace: "acme/tools",
      plugins: [{ name: "one" }, { name: "two", url: "https://github.com/acme/two" }]
    };
    const host = testHost({
      listMokunPlugins: { plugins: [], claudeCode: [] },
      previewClaudePlugin: { success: true, choice }
    });
    await add(host, "acme/tools");
    await host.pick("two");
    expect(host.calls.at(-1)).toEqual([
      "previewClaudePlugin",
      { url: "https://github.com/acme/two", marketplace: "acme/tools", plugin: "two" }
    ]);
  });
});
