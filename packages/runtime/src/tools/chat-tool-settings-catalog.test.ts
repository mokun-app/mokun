import { describe, expect, it } from "vitest";

import { buildFrozenWireToolSpecs } from "./wire-tool-specs.js";
import { countTokens } from "../utils/tokenizer.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import { buildChatToolSettingsCatalog } from "./chat-tool-settings-catalog.js";
import { CHAT_INTEGRATIONS_GROUP } from "./chat-tool-groups.js";
import { resolveChatToolSurface } from "./chat-tool-surface.js";

describe("buildChatToolSettingsCatalog", () => {
  const { groups: catalog, onboarding } = buildChatToolSettingsCatalog(BUILTIN_TOOLS);
  const names = catalog.flatMap((group) => group.tools.map((tool) => tool.name));

  it("lists every switchable chat builtin once and never the Integrations door", () => {
    const door: readonly string[] = CHAT_INTEGRATIONS_GROUP;
    const switchable = resolveChatToolSurface("default").filter((name) => !door.includes(name));
    expect([...names].sort()).toEqual([...switchable].sort());
    expect(new Set(names).size).toBe(names.length);
  });

  it("files a tool under the first group that names it, with a schema cost", () => {
    const files = catalog.find((group) => group.id === "files");
    const artifacts = catalog.find((group) => group.id === "artifacts");
    expect(files?.tools.map((tool) => tool.name)).toContain("workspace_create");
    expect(artifacts?.tools.map((tool) => tool.name)).not.toContain("workspace_create");
    expect(catalog.flatMap((group) => group.tools).every((tool) => tool.tokens > 0)).toBe(true);
  });

  it("carries each tool's default and effective state", () => {
    const state = (overrides: Parameters<typeof buildChatToolSettingsCatalog>[1]) =>
      new Map(
        buildChatToolSettingsCatalog(BUILTIN_TOOLS, overrides).groups.flatMap((group) =>
          group.tools.map((tool) => [tool.name, tool] as const)
        )
      );
    const fresh = state(undefined);
    expect(fresh.get("create_presentation")).toMatchObject({
      defaultDeferred: true,
      active: false
    });
    expect(fresh.get("web_fetch")).toMatchObject({ defaultDeferred: false, active: true });
    const changed = state({ switchedOff: ["web_fetch"], pinnedOn: ["create_presentation"] });
    expect(changed.get("create_presentation")).toMatchObject({
      defaultDeferred: true,
      active: true
    });
    expect(changed.get("web_fetch")).toMatchObject({ defaultDeferred: false, active: false });
  });

  it("totals the schema tokens of the tools that are on and of all of them", () => {
    const fresh = buildChatToolSettingsCatalog(BUILTIN_TOOLS);
    const tools = fresh.groups.flatMap((group) => group.tools);
    const sum = (list: typeof tools) => list.reduce((total, tool) => total + tool.tokens, 0);
    expect(fresh.tokensAll).toBe(sum(tools));
    expect(fresh.tokensOn).toBe(sum(tools.filter((tool) => tool.active)));
    const first = tools.find((tool) => tool.active)!;
    const off = buildChatToolSettingsCatalog(BUILTIN_TOOLS, { switchedOff: [first.name] });
    expect(off.tokensOn).toBe(fresh.tokensOn - first.tokens);
    expect(off.tokensAll).toBe(fresh.tokensAll);
  });

  it("skips a surface tool without a definition", () => {
    const withoutFetch = BUILTIN_TOOLS.filter((tool) => tool.function.name !== "web_fetch");
    const listed = buildChatToolSettingsCatalog(withoutFetch).groups.flatMap((group) =>
      group.tools.map((tool) => tool.name)
    );
    expect(listed).not.toContain("web_fetch");
  });

  it("offers the onboarding only the large, rarely needed tools, never a shared one", () => {
    expect(onboarding.map((choice) => [choice.id, choice.tools.map((tool) => tool.name)])).toEqual([
      ["word", ["create_document"]],
      ["spreadsheets", ["create_spreadsheet"]],
      ["presentations", ["create_presentation"]],
      ["office_edits", ["edit_document"]],
      ["whiteboards", ["create_whiteboard_artifact"]],
      ["browser", ["browser"]]
    ]);
    const listed = new Set(names);
    for (const choice of onboarding) {
      for (const tool of choice.tools) expect(listed.has(tool.name)).toBe(true);
    }
  });

  it("drops a choice whose tools are not listed", () => {
    const withoutBrowser = BUILTIN_TOOLS.filter((tool) => tool.function.name !== "browser");
    const ids = buildChatToolSettingsCatalog(withoutBrowser).onboarding.map((choice) => choice.id);
    expect(ids).not.toContain("browser");
  });

  it("counts the frozen wire schema a chat sends, not the raw definition", () => {
    const tools = catalog.flatMap((group) => group.tools);
    const raw = new Map(BUILTIN_TOOLS.map((tool) => [tool.function.name, tool]));
    const frozen = buildFrozenWireToolSpecs(
      tools.map((tool) => raw.get(tool.name)!),
      { intentTracing: false, chatSurface: true }
    );
    for (const spec of frozen) {
      const listed = tools.find((tool) => tool.name === spec.function.name);
      expect(listed?.tokens, spec.function.name).toBe(countTokens(JSON.stringify(spec)));
    }
    const rawTotal = tools.reduce(
      (sum, tool) => sum + countTokens(JSON.stringify(raw.get(tool.name))),
      0
    );
    expect(tools.reduce((sum, tool) => sum + tool.tokens, 0)).toBeLessThan(rawTotal);
  });
});
