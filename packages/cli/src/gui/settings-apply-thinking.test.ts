import { withSessionThinkingState } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

describe("applySettingsUpdate and a chat's own thinking level", () => {
  it("drops the level an agent gave the focused chat when the app setting changes", async () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    ctx.store.setState((prev) => withSessionThinkingState(prev, "high"));
    // The fixture is a session host, not a whole runtime: lifecycle hooks it lacks are no-ops.
    ctx.projectKnowledgeIndex = undefined;
    ctx.webSearchOptionsFromSettings = () => ({}) as never;
    ctx.docsyncController = { toggleEnabled: () => {} } as never;
    ctx.skillService = { setEnabled: () => {} } as never;
    const host = new Proxy(ctx, {
      get: (target, key, receiver) =>
        key in target ? Reflect.get(target, key, receiver) : () => undefined
    });
    const updater = createSettingsUpdater(host);

    await updater.applySettingsUpdate({ ...ctx.settings });
    expect(ctx.store.getState().chatThinkingMode).toBe("high");

    await updater.applySettingsUpdate({ ...ctx.settings, chatThinkingMode: "off" });
    expect(ctx.store.getState().chatThinkingMode).toBeUndefined();
  });
});

describe("applySettingsUpdate and the level remembered per model", () => {
  it("keeps it through a whole-settings save from a client that does not model it", async () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    ctx.projectKnowledgeIndex = undefined;
    ctx.webSearchOptionsFromSettings = () => ({}) as never;
    ctx.docsyncController = { toggleEnabled: () => {} } as never;
    ctx.skillService = { setEnabled: () => {} } as never;
    const host = new Proxy(ctx, {
      get: (target, key, receiver) =>
        key in target ? Reflect.get(target, key, receiver) : () => undefined
    });
    const updater = createSettingsUpdater(host);
    const byModel = { "custom|local/sample-model": "low" } as const;
    await updater.applySettingsUpdate({ ...ctx.settings, chatThinkingModeByModel: byModel });

    const { chatThinkingModeByModel: _omitted, ...withoutKey } = ctx.settings;
    await updater.applySettingsUpdate({ ...withoutKey, chatThinkingMode: "high" });

    expect(ctx.settings.chatThinkingModeByModel).toEqual(byModel);
    expect(ctx.settings.chatThinkingMode).toBe("high");
  });
});

describe("applySettingsUpdate and the speech settings", () => {
  it("keeps voice, pace and the accepted terms through a save that does not carry them", async () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    ctx.projectKnowledgeIndex = undefined;
    ctx.webSearchOptionsFromSettings = () => ({}) as never;
    ctx.docsyncController = { toggleEnabled: () => {} } as never;
    ctx.skillService = { setEnabled: () => {} } as never;
    const host = new Proxy(ctx, {
      get: (target, key, receiver) =>
        key in target ? Reflect.get(target, key, receiver) : () => undefined
    });
    const updater = createSettingsUpdater(host);
    const speech = {
      speechTermsAcceptedVersion: 1,
      speechVoiceId: "supertonic:F1",
      speechSpeed: 1.2
    };
    await updater.applySettingsUpdate({ ...ctx.settings, ...speech });

    const {
      speechTermsAcceptedVersion: _terms,
      speechVoiceId: _voice,
      speechSpeed: _speed,
      ...withoutSpeech
    } = ctx.settings;
    await updater.applySettingsUpdate({ ...withoutSpeech, chatThinkingMode: "high" });

    expect(ctx.settings).toMatchObject({ ...speech, chatThinkingMode: "high" });
  });

  it("lets an explicit empty voice reset it to automatic", async () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    ctx.projectKnowledgeIndex = undefined;
    ctx.webSearchOptionsFromSettings = () => ({}) as never;
    ctx.docsyncController = { toggleEnabled: () => {} } as never;
    ctx.skillService = { setEnabled: () => {} } as never;
    const host = new Proxy(ctx, {
      get: (target, key, receiver) =>
        key in target ? Reflect.get(target, key, receiver) : () => undefined
    });
    const updater = createSettingsUpdater(host);
    await updater.applySettingsUpdate({ ...ctx.settings, speechVoiceId: "supertonic:F1" });

    await updater.applySettingsUpdate({ ...ctx.settings, speechVoiceId: "" });
    expect(ctx.settings.speechVoiceId).toBe("");

    const { speechVoiceId: _voice, ...withoutVoice } = ctx.settings;
    await updater.applySettingsUpdate({ ...withoutVoice, chatThinkingMode: "high" });
    expect(ctx.settings.speechVoiceId).toBe("");
  });
});

describe("applySettingsUpdate and a focus change while it runs", () => {
  it("retargets the chat the pick was made in, not the one focus moved to", async () => {
    const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
    ctx.projectKnowledgeIndex = undefined;
    ctx.webSearchOptionsFromSettings = () => ({}) as never;
    ctx.docsyncController = { toggleEnabled: () => {} } as never;
    ctx.skillService = { setEnabled: () => {} } as never;
    const picked: string[] = [];
    const storeOf = (label: string) => ({
      getState: () => ctx.store.getState(),
      setState: (change: (prev: object) => object) => {
        picked.push(`${label}:${JSON.stringify(change({}))}`);
      }
    });
    let shown = storeOf("first");
    const second = storeOf("second");
    const selectionStore = {
      setDefaultModel: () => {
        // The window switches chats while the update is still awaiting.
        shown = second;
        return Promise.resolve();
      },
      setRoleOverrides: () => Promise.resolve()
    };
    const host = new Proxy(ctx, {
      get: (target, key, receiver) => {
        if (key === "store") return shown;
        if (key === "selectionStore") return selectionStore;
        return key in target ? Reflect.get(target, key, receiver) : () => undefined;
      }
    });

    await createSettingsUpdater(host).applySettingsUpdate({
      ...ctx.settings,
      defaultModel: "sample-model"
    });

    expect(picked.map((entry) => entry.split(":")[0])).toEqual(["first"]);
  });
});
