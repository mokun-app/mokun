// A whole-settings write comes from clients that model only some keys, and a
// narrow route writes a few: neither may undo what it did not mean to change.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { AgentStore, type AppSettings } from "@mokun/runtime";

import { createSettingsUpdater, enqueueSettingsWrite } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

const RUNTIME_OWNED = {
  activeSessionId: "chat-42",
  chatSpaceMemoryOffered: true,
  writeReviewMode: "all",
  projectDisabledMcpServers: ["weather"],
  projectDisabledSkills: ["notes"]
} satisfies Partial<AppSettings>;

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.persistProjectSettingsOrThrow = vi.fn();
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.skillService = { setEnabled: () => {} } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  return { ctx, host, updater: createSettingsUpdater(host) };
}

describe("a whole-settings write from a client that models fewer keys", () => {
  it("keeps the keys the runtime owns", async () => {
    const { ctx, updater } = setup();
    ctx.settings = { ...ctx.settings, ...RUNTIME_OWNED };
    const sent: Partial<AppSettings> = { ...ctx.settings, maxTurns: 7 };
    for (const key of Object.keys(RUNTIME_OWNED)) delete sent[key as keyof AppSettings];

    await updater.applySettingsUpdate(sent as AppSettings);

    expect(ctx.settings).toMatchObject({ ...RUNTIME_OWNED, maxTurns: 7 });
  });
});

describe("writes of a few keys", () => {
  it("wait for the writes asked for before them, whichever updater took them", async () => {
    const { ctx, host, updater } = setup();
    const older = { ...ctx.settings, maxTurns: 7 };
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = enqueueSettingsWrite(host, async () => {
      await gate;
      await updater.applySettingsUpdate(older);
    });
    const narrow = createSettingsUpdater(host).changeSettings((current) => ({
      ...current,
      mapLookupOnline: false
    }));
    release();
    await Promise.all([held, narrow]);

    expect(ctx.settings).toMatchObject({ maxTurns: 7, mapLookupOnline: false });
  });

  it("retargets the chat the pick was made in, not the focused one", async () => {
    const { ctx, updater } = setup();
    const focused = ctx.store.getState().activeModel;
    const chat = new AgentStore({ sessionId: "background" });

    await updater.changeSettings((current) => ({ ...current, defaultModel: "other-model" }), {
      chatStore: chat
    });

    expect(chat.getState().activeModel).toBe("other-model");
    expect(ctx.store.getState().activeModel).toBe(focused);
  });
});

/** The keys `AppSettings.CodingKeys` names in the Mac client. */
function macSettingKeys(): Set<string> {
  const source = fs.readFileSync(
    fileURLToPath(
      new URL("../../../swift-gui/Mokun/Models/MokunModels+Settings.swift", import.meta.url)
    ),
    "utf8"
  );
  const block = /enum CodingKeys: String, CodingKey \{([^}]*)\}/.exec(source)?.[1] ?? "";
  return new Set(
    [...block.matchAll(/^\s*case (.+)$/gm)].flatMap((line) =>
      line[1]!.split(",").map((key) => key.trim())
    )
  );
}

/** Every property of the runtime's `AppSettings` interface. */
function appSettingKeys(): string[] {
  const file = fileURLToPath(
    new URL("../../../runtime/src/settings/app-settings.ts", import.meta.url)
  );
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const declared = source.statements.find(
    (node): node is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(node) && node.name.text === "AppSettings"
  );
  return declared?.members.map((member) => member.name!.getText(source)) ?? [];
}

/** Keys the Mac omits that a save may lose: mirrors the runtime derives again on every save. */
const DERIVED_ON_SAVE = ["customProviderApiKey", "customProviderBaseUrl", "providerOrder"];

describe("settings the Mac does not model", () => {
  it("are all kept by a save or derived again by it", async () => {
    const omitted = appSettingKeys().filter((key) => !macSettingKeys().has(key));
    const { ctx, updater } = setup();
    const unkept: string[] = [];
    for (const key of omitted.filter((name) => !DERIVED_ON_SAVE.includes(name))) {
      const marker = key === "activeSessionId" ? "chat-1" : ["marker"];
      ctx.settings = { ...ctx.settings, [key]: marker };
      const sent: Record<string, unknown> = {
        ...ctx.settings,
        maxTurns: ctx.settings.maxTurns + 1
      };
      delete sent[key];
      await updater.applySettingsUpdate(sent as unknown as AppSettings);
      if ((ctx.settings as unknown as Record<string, unknown>)[key] === undefined) unkept.push(key);
    }
    expect(omitted.length).toBeGreaterThan(0);
    expect(unkept).toEqual([]);
  });
});
