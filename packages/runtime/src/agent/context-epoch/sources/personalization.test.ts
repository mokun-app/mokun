import { describe, expect, it } from "vitest";

import {
  AmbientInputStore,
  MOKUN_PERSONALIZATION_KEY,
  createContextEpochController,
  createDefaultContextSourceRegistry
} from "../index.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { measurePrefixReuse, type RequestView } from "../../orchestrator/prefix-reuse.js";
import { normalizePersonalization } from "../../../settings/personalization.js";
import {
  DEFAULT_PERSONALIZATION,
  type PersonalizationSettings
} from "../../../settings/app-settings.js";
import { loadAppSourceValue, renderAppBlock } from "./app.js";

const ENV = { workspaceSummary: "root: /tmp/demo", cwd: "/tmp/demo", surface: "code" as const };

function setup(personalization?: PersonalizationSettings | null) {
  const store = new AmbientInputStore();
  store.set({
    now: () => new Date("2026-08-07T12:00:00Z"),
    env: ENV,
    ...(personalization !== undefined ? { personalization } : {})
  });
  const controller = createContextEpochController(
    createDefaultContextSourceRegistry(store),
    () => "e1"
  );
  const notices: string[] = [];
  const sink = {
    addSystemNoticeOnce(content: string) {
      notices.push(content);
      return true;
    }
  };
  return { store, controller, notices, sink };
}

const edit = (patch: Partial<PersonalizationSettings>) =>
  normalizePersonalization({ ...DEFAULT_PERSONALIZATION, ...patch });

describe("mokun/personalization source", () => {
  it("adds not one byte to the baseline or the notices while every field is a default", async () => {
    const withDefaults = setup(DEFAULT_PERSONALIZATION);
    const notFed = setup(undefined);
    await withDefaults.controller.admitAtBoundary(withDefaults.sink);
    await notFed.controller.admitAtBoundary(notFed.sink);
    expect(withDefaults.controller.getBaseline()).toBe(notFed.controller.getBaseline());
    expect(withDefaults.controller.getBaseline()).toBe(
      `WORKSPACE:\nroot: /tmp/demo\n\n${renderAppBlock(loadAppSourceValue(null))}`
    );
    expect(withDefaults.notices).toEqual(notFed.notices);
  });

  it("puts the block into the baseline of a new epoch", async () => {
    const { controller, sink } = setup(edit({ answerTone: "warm", aboutUser: "I teach physics" }));
    await controller.admitAtBoundary(sink);
    expect(controller.getBaseline()).toContain("USER PREFERENCES");
    expect(controller.getBaseline()).toContain("Tone: warm");
    expect(controller.getBaseline()).toContain("> I teach physics");
    expect(Object.keys(controller.getSnapshot().values)).toContain(MOKUN_PERSONALIZATION_KEY);
  });

  it("renders the preferred name line only when a name is set", async () => {
    const named = setup(edit({ preferredName: "Alex" }));
    await named.controller.admitAtBoundary(named.sink);
    expect(named.controller.getBaseline()).toContain("The user's preferred name: Alex");
    const unnamed = setup(edit({ preferredName: "" }));
    await unnamed.controller.admitAtBoundary(unnamed.sink);
    expect(unnamed.controller.getBaseline()).not.toContain("preferred name");
  });

  it("an edit mid-epoch is a notice; the baseline and an unchanged value stay silent", async () => {
    const { store, controller, notices, sink } = setup(edit({ aboutUser: "I teach physics" }));
    await controller.admitAtBoundary(sink);
    const baseline = controller.getBaseline();
    const before = notices.length;

    await controller.admitAtBoundary(sink);
    store.set({ personalization: edit({ aboutUser: "  I teach physics  " }) });
    await controller.admitAtBoundary(sink);
    expect(notices.length).toBe(before);

    store.set({ personalization: edit({ aboutUser: "I teach physics", answerLength: "brief" }) });
    await controller.admitAtBoundary(sink);
    expect(controller.getBaseline()).toBe(baseline);
    expect(notices.length).toBe(before + 1);
    expect(notices.at(-1)).toContain("supersedes any earlier copy");
    expect(notices.at(-1)).toContain("Length: keep answers short");
  });

  it("setting a field in a chat that had none, and clearing it again, both notice", async () => {
    const { store, controller, notices, sink } = setup(DEFAULT_PERSONALIZATION);
    await controller.admitAtBoundary(sink);
    const baseline = controller.getBaseline();
    const before = notices.length;

    store.set({ personalization: edit({ answerEmoji: true }) });
    await controller.admitAtBoundary(sink);
    expect(notices.at(-1)).toContain("Emoji: welcome");

    store.set({ personalization: DEFAULT_PERSONALIZATION });
    await controller.admitAtBoundary(sink);
    expect(notices.at(-1)).toContain("were cleared");
    expect(notices.length).toBe(before + 2);
    expect(controller.getBaseline()).toBe(baseline);
  });

  it("keeps the served request a byte prefix of the next one across an edit", async () => {
    const { store, controller, sink } = setup(edit({ answerTone: "playful" }));
    await controller.admitAtBoundary(sink);
    const system = `You are Mokun.\n\n${controller.getAmbientBaselineSections()}`;
    const served: ProviderMessage[] = [
      { role: "system", content: system },
      { role: "user", content: "Explain closures." },
      { role: "assistant", content: "A closure keeps its scope alive." }
    ];
    const first: RequestView = { messages: [...served], templateKwargs: "{}" };

    // The user edits Personalization between turns: the notice is appended to history.
    store.set({ personalization: edit({ answerTone: "playful", answerStructure: false }) });
    const history = [...served];
    await controller.admitAtBoundary({
      addSystemNoticeOnce(content: string) {
        history.push({ role: "system", content });
        return true;
      }
    });
    history.push({ role: "user", content: "And generators?" });

    expect(history.length).toBe(served.length + 2);
    const result = measurePrefixReuse(first, { messages: history, templateKwargs: "{}" });
    expect(result.turnClass).toBe("normal");
    expect(result.nextRender.startsWith(result.previousRender)).toBe(true);
    expect(history[0]?.content).toBe(system);
  });
});
