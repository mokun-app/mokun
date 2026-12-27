// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_CHAT_STORE_VIEW, type ShellChatView } from "../application/chat-store-view.js";
import { useComposerAppState } from "./use-composer-app-state.js";

const LEVELS = [
  { id: "off", label: "Off" },
  { id: "high", label: "High" }
];

function shellView(activeModel: string | null, activeProvider: string | null): ShellChatView {
  return {
    ...INITIAL_CHAT_STORE_VIEW,
    models: { ...INITIAL_CHAT_STORE_VIEW.models, activeModel, activeProvider },
    stream: { ...INITIAL_CHAT_STORE_VIEW.stream, scalars: {} }
  } as unknown as ShellChatView;
}

describe("useComposerAppState thinking levels", () => {
  it("asks for the active model's levels and again when the model changes", async () => {
    const loadThinkingVariants = vi.fn(async ({ modelId }: { modelId?: string }) =>
      modelId === "reasoner"
        ? { controllable: true, levels: LEVELS }
        : { controllable: false, levels: [] }
    );
    const loadSettings = vi.fn(async () => ({ chatThinkingMode: "high" }));
    const { result, rerender } = renderHook(
      ({ view }) => useComposerAppState({ view, ready: true, loadThinkingVariants, loadSettings }),
      { initialProps: { view: shellView("reasoner", "openai") } }
    );

    await waitFor(() => expect(result.current.thinkingVariants).toEqual(LEVELS));
    expect(loadThinkingVariants).toHaveBeenLastCalledWith({
      modelId: "reasoner",
      provider: "openai"
    });
    // No snapshot level yet: the stored setting is not shown in its place.
    expect(result.current.thinkingMode).toBeNull();

    rerender({ view: shellView("plain", "openai") });
    await waitFor(() => expect(result.current.thinkingVariants).toEqual([]));
    expect(loadThinkingVariants).toHaveBeenLastCalledWith({ modelId: "plain", provider: "openai" });
    expect(loadSettings).toHaveBeenCalledTimes(1);
  });

  it("shows the runtime's effective level, so a model switch marks the new model's default", async () => {
    const loadThinkingVariants = vi.fn(async () => ({ controllable: true, levels: LEVELS }));
    const loadSettings = vi.fn(async () => ({ chatThinkingMode: "xhigh" }));
    const withEffective = (model: string, effective: string): ShellChatView => {
      const view = shellView(model, "openai");
      return {
        ...view,
        models: { ...view.models, chatThinkingEffective: effective }
      } as ShellChatView;
    };
    const { result, rerender } = renderHook(
      ({ view }) => useComposerAppState({ view, ready: true, loadThinkingVariants, loadSettings }),
      { initialProps: { view: withEffective("a", "high") } }
    );
    await waitFor(() => expect(result.current.thinkingVariants).toEqual(LEVELS));
    expect(result.current.thinkingMode).toBe("high");

    rerender({ view: withEffective("b", "off") });
    expect(result.current.thinkingMode).toBe("off");
  });
});
