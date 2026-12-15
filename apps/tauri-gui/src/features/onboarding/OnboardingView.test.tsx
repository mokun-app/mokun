// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingView } from "./OnboardingView.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

afterEach(cleanup);

const deps = {
  settings: { load: async () => ({}), save: async () => undefined }
} as unknown as OnboardingDeps;

describe("OnboardingView while the runtime starts", () => {
  it("shows the welcome step at once, with no runtime notice", () => {
    render(<OnboardingView mode="light" deps={deps} link="connecting" onFinish={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Welcome to Mokun" })).toBeTruthy();
    expect(screen.queryByText("Mokun is starting up — this takes a moment.")).toBeNull();
  });

  it("holds a runtime step behind the notice, and offers a retry once the start failed", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <OnboardingView
        mode="light"
        deps={deps}
        initialStep="style"
        link="connecting"
        onFinish={vi.fn()}
      />
    );
    expect(screen.getByText("Mokun is starting up — this takes a moment.")).toBeTruthy();
    rerender(
      <OnboardingView
        mode="light"
        deps={deps}
        initialStep="style"
        link="failed"
        onRetry={onRetry}
        onFinish={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows no notice once the runtime answers", () => {
    render(
      <OnboardingView
        mode="light"
        deps={deps}
        initialStep="style"
        link="ready"
        onFinish={vi.fn()}
      />
    );
    expect(screen.queryByText("Mokun is starting up — this takes a moment.")).toBeNull();
  });
});

describe("OnboardingView bring step", () => {
  it("keeps the import, reloads the profile and moves on to the connectors", async () => {
    const load = vi.fn(async () => ({}));
    const importDeps = {
      previewPaste: vi.fn(async () => ({
        kind: "ok" as const,
        preview: {
          previewId: "p1",
          app: "chatgpt" as const,
          sorted: true,
          profile: { preferredName: "Ada" },
          style: {},
          memories: [
            { id: "m1", text: "Likes tea", secret: false, past: false, defaultKeep: true }
          ],
          projects: [],
          looseConversations: { count: 0 },
          skipped: 0,
          leftOut: { images: 0, files: 0, chats: 0 }
        }
      })),
      pick: null,
      commit: vi.fn(async () => ({
        kind: "ok" as const,
        committed: {
          batchId: "b1",
          counts: { memories: 1, projects: 0, files: 0, chats: 0 },
          generalMemoryInactive: false,
          learning: false
        }
      })),
      context: vi.fn(async () => ({ model: null, chatSpaceMemory: true })),
      openUrl: vi.fn(),
      forget: vi.fn()
    };
    const bringDeps = {
      settings: { load, save: async () => undefined },
      import: importDeps,
      openUrl: vi.fn(),
      mcp: { list: async () => [], connectors: async () => [] }
    } as unknown as OnboardingDeps;
    render(<OnboardingView mode="light" deps={bringDeps} initialStep="bring" onFinish={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Start with memories" }));
    fireEvent.change(screen.getByLabelText("Answer of your old assistant"), {
      target: { value: "- Likes tea" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Sort it for me" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep profile and 1 memory" }));

    expect(
      await screen.findByRole("heading", { name: "Connect the apps you work in" })
    ).toBeTruthy();
    expect(importDeps.commit).toHaveBeenCalledTimes(1);
    const loadsAfterKeep = load.mock.calls.length;
    expect(loadsAfterKeep).toBeGreaterThanOrEqual(3);
  });
});
