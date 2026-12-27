// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { subscribeLaunchIntents, type LaunchIntent } from "../application/launch-intent.js";
import { uiText } from "../i18n/ui-text.js";
import { SleptStartPage, useStartPageWhileAsleep } from "./SleptStartPage.js";

function setup() {
  const store = { asleep: false };
  const chatStore = { getSnapshot: () => store } as unknown as ChatStore;
  const onAsleep = vi.fn();
  const wake = vi.fn();
  const hook = renderHook(
    (props: { asleep: boolean; shown: boolean }) =>
      useStartPageWhileAsleep({ chatStore, onAsleep, wake, ...props }),
    { initialProps: { asleep: false, shown: false } }
  );
  const set = (asleep: boolean, shown: boolean): void => {
    store.asleep = asleep;
    hook.rerender({ asleep, shown });
  };
  return { set, onAsleep, wake };
}

describe("the start page over a sleeping folder", () => {
  it("is asked for once the folder in front sleeps, and only then", () => {
    const { set, onAsleep, wake } = setup();
    expect(onAsleep).not.toHaveBeenCalled();
    set(true, false);
    set(true, true);
    expect(onAsleep).toHaveBeenCalledTimes(1);
    expect(wake).not.toHaveBeenCalled();
  });

  it("wakes the folder when the pick was the one that slept", () => {
    const { set, wake } = setup();
    set(true, true);
    set(true, false);
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it("leaves a connection alone that the pick already started", () => {
    const { set, wake } = setup();
    set(true, true);
    set(false, false);
    expect(wake).not.toHaveBeenCalled();
  });

  it("hands a tab picked there to the shell underneath", () => {
    const intents: LaunchIntent[] = [];
    const stop = subscribeLaunchIntents((intent) => intents.push(intent));
    const onOpenChat = vi.fn();
    render(
      <SleptStartPage
        mode="light"
        platform="linux"
        recentSpaces={[]}
        onOpenCode={vi.fn()}
        lastSurface="code"
        onOpenChat={onOpenChat}
        onOpenDesign={vi.fn()}
        onOpenRecent={vi.fn()}
        onRemoveRecent={vi.fn()}
        busy={null}
        error={null}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(uiText("welcome.spaces.chat.label")) })
    );
    expect(onOpenChat).toHaveBeenCalledTimes(1);
    expect(intents).toEqual([{ surface: "chat" }]);
    stop();
  });
});
