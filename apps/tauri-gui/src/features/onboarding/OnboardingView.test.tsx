// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { engineOff, runningDownload } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { OnboardingView } from "./OnboardingView.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

afterEach(cleanup);

const deps = {
  providers: { localModels: fakeLocalModelActions() },
  setup: { credentials: null },
  settings: { load: async () => ({}), save: async () => undefined },
  loadToolCatalog: async () => ({ groups: [], onboarding: [] }),
  terminalCommandInstalled: async () => true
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
        initialStep="you"
        link="connecting"
        onFinish={vi.fn()}
      />
    );
    expect(screen.getByText("Mokun is starting up — this takes a moment.")).toBeTruthy();
    rerender(
      <OnboardingView
        mode="light"
        deps={deps}
        initialStep="you"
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
      <OnboardingView mode="light" deps={deps} initialStep="you" link="ready" onFinish={vi.fn()} />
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
      drop: null,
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
      providers: { localModels: fakeLocalModelActions() },
      setup: { credentials: null },
      settings: { load, save: async () => undefined },
      import: importDeps,
      openUrl: vi.fn(),
      loadToolCatalog: async () => ({ groups: [], onboarding: [] }),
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
      await screen.findByRole("heading", { name: "Connect your apps and tools" })
    ).toBeTruthy();
    expect(importDeps.commit).toHaveBeenCalledTimes(1);
    const loadsAfterKeep = load.mock.calls.length;
    expect(loadsAfterKeep).toBeGreaterThanOrEqual(3);
  });
});

describe("OnboardingView chrome", () => {
  it("names the seven steps in the strip and marks the current one", () => {
    render(<OnboardingView mode="light" deps={deps} initialStep="you" onFinish={vi.fn()} />);
    const strip = screen.getByRole("list", { name: "Setup steps" });
    expect(
      within(strip)
        .getAllByRole("listitem")
        .map((item) => item.textContent?.replace(/\p{Co}/gu, ""))
    ).toEqual(["Welcome", "Model", "Bring along", "Connect", "You", "Terminal", "Ready"]);
    expect(within(strip).getByText("You").closest("li")?.getAttribute("aria-current")).toBe("step");
  });

  it("has no strip and no footer on the welcome step, and skips straight to ready", () => {
    render(<OnboardingView mode="light" deps={deps} onFinish={vi.fn()} />);
    expect(screen.queryByRole("list", { name: "Setup steps" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(screen.getByRole("heading", { name: "Almost ready" })).toBeTruthy();
  });

  it("offers Skip for now until something is chosen, then Continue as the one primary button", async () => {
    render(<OnboardingView mode="light" deps={deps} initialStep="you" onFinish={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    fireEvent.click(await screen.findByRole("radio", { name: "Brief" }));
    expect(await screen.findByRole("button", { name: "Continue" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
  });

  it("moves on with Return when focus rests on the window, and back with Back", async () => {
    render(<OnboardingView mode="light" deps={deps} initialStep="you" onFinish={vi.fn()} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Brief" }));
    await screen.findByRole("button", { name: "Continue" });
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(screen.getByRole("heading", { name: "Mokun in the terminal" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Make Mokun yours" })).toBeTruthy();
  });
});

describe("OnboardingView while a local model downloads", () => {
  it("names it in the summary until it is here", () => {
    render(
      <OnboardingView
        mode="light"
        deps={deps}
        initialStep="ready"
        link="ready"
        localEngine={{ ...engineOff, downloads: [runningDownload] }}
        onFinish={vi.fn()}
      />
    );
    expect(screen.getByText("Heron 30B · still downloading")).toBeTruthy();
  });
});

describe("OnboardingView terminal step", () => {
  const open = (installed: boolean): void => {
    render(
      <OnboardingView
        mode="light"
        deps={{ ...deps, terminalCommandInstalled: async () => installed }}
        initialStep="terminal"
        onFinish={vi.fn()}
      />
    );
  };

  it("shows the installed command with examples, asks for no password and moves on", async () => {
    open(true);
    expect(await screen.findByText("Set up")).toBeTruthy();
    expect(screen.getByText("mokun -c")).toBeTruthy();
    expect(screen.queryByText(/password/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Almost ready" })).toBeTruthy();
  });

  it("promises nothing where the command is missing", async () => {
    open(false);
    expect(await screen.findByText("Not available in this copy of Mokun")).toBeTruthy();
    expect(screen.queryByText("mokun -c")).toBeNull();
  });
});
