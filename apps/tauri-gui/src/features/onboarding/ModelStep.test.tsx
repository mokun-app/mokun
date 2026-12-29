// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalServer } from "../providers/local-servers.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import type { LocalEngineStatus } from "../../domain/local-engine.js";
import {
  emptyLibrary,
  engineOff,
  ownModel,
  runningDownload
} from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import type { LocalModelActions } from "../local-models/local-model-actions.js";
import { ModelStep } from "./ModelStep.js";
import { useOnboardingEngine } from "./use-onboarding-engine.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

afterEach(cleanup);

const lmstudio: LocalServer = {
  kind: "lmstudio",
  name: "LM Studio",
  baseUrl: "http://localhost:1234/v1",
  always: true,
  status: "running",
  models: ["qwen-7b"],
  contextTokens: 32768
};
const ollama: LocalServer = {
  kind: "ollama",
  name: "Ollama",
  baseUrl: "http://localhost:11434/v1",
  always: true,
  status: "not-running",
  models: []
};

const cloud = (id: string, name: string): ProviderEntry =>
  ({ id, name, description: "", isLocal: false, keyedCredentials: true }) as ProviderEntry;

function depsWith(
  servers: LocalServer[],
  localModels: LocalModelActions = fakeLocalModelActions()
): OnboardingDeps {
  let record: Record<string, unknown> = {};
  const settings = {
    load: async () => record,
    save: async (next: Record<string, unknown>) => {
      record = next;
    }
  };
  return {
    providers: {
      list: async () => [
        cloud("chatgpt", "ChatGPT"),
        cloud("openrouter", "OpenRouter"),
        cloud("groq", "Groq")
      ],
      discoverLocalServers: async () => servers,
      localModels
    },
    settings,
    setup: {
      settings,
      providers: { test: vi.fn(), getModels: vi.fn() },
      credentials: null,
      syncToRuntime: async () => undefined,
      chooseModel: async () => true
    },
    openUrl: vi.fn()
  } as unknown as OnboardingDeps;
}

/** The step as `OnboardingView` mounts it. */
function Step({
  deps,
  status = null,
  onChosen = vi.fn()
}: {
  deps: OnboardingDeps;
  status?: LocalEngineStatus | null;
  onChosen?: (model: unknown) => void;
}) {
  const engine = useOnboardingEngine(deps, status, null, true);
  return <ModelStep mode="light" deps={deps} engine={engine} onChosen={onChosen} />;
}

describe("ModelStep", () => {
  it("lifts the running server into a hero with the one primary button, and lists the rest beside it", async () => {
    render(<Step deps={depsWith([ollama, lmstudio])} />);
    expect(await screen.findByRole("button", { name: "Use LM Studio" })).toBeTruthy();
    expect(screen.getByRole("region", { name: /Found on/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Also on/ })).toBeTruthy();
    expect(screen.getByText("Ollama")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Use Ollama/ })).toBeNull();
  });

  it("shows no hero and calls the column On this computer when nothing runs", async () => {
    render(<Step deps={depsWith([ollama])} />);
    expect(await screen.findByText("Ollama")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Found on/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /^On / })).toBeTruthy();
  });

  it("opens the whole catalog behind All N providers and closes it again", async () => {
    render(<Step deps={depsWith([lmstudio])} />);
    expect(screen.queryByText("Groq")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "All 3 providers" }));
    expect(await screen.findByText("Groq")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    await waitFor(() => expect(screen.queryByText("Groq")).toBeNull());
  });
});

describe("ModelStep with Mokun's own engine", () => {
  it("puts the suggestion on the card when no server runs, without a second offer below", async () => {
    render(<Step deps={depsWith([ollama])} status={engineOff} />);
    expect(await screen.findByRole("region", { name: "Heron 30B" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: /^Also on/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set up…" })).toBeNull();
  });

  it("leaves the card to a running server until the user asks for the own engine", async () => {
    render(<Step deps={depsWith([lmstudio])} status={engineOff} />);
    fireEvent.click(await screen.findByRole("button", { name: "Set up…" }));
    expect(screen.getByRole("region", { name: "Heron 30B" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use LM Studio" })).toBeTruthy();
  });

  it("keeps a running download on the card although a server runs", async () => {
    const status = { ...engineOff, downloads: [runningDownload] };
    render(<Step deps={depsWith([lmstudio])} status={status} />);
    expect(await screen.findByRole("progressbar")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Found on/ })).toBeNull();
  });

  it("keeps the local column first, also where no good model runs or the catalog opens", async () => {
    const status = { ...engineOff, suggestions: { phase: "ready", complete: true } } as const;
    render(<Step deps={depsWith([ollama])} status={status} />);
    await screen.findByRole("heading", { name: /^Also on/ });
    const columns = (): string[] =>
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent ?? "");
    const before = columns();
    expect(before.at(-1)).toBe("In the cloud");
    const more = screen.getByRole("button", { name: "All 3 providers" });
    expect(more.closest("section")?.textContent).toContain("In the cloud");
    fireEvent.click(more);
    expect(await screen.findByText("Groq")).toBeTruthy();
    expect(columns()).toEqual(before);
  });

  it("offers another app's models only while that app does not serve them itself", async () => {
    const { unmount } = render(<Step deps={depsWith([lmstudio])} status={engineOff} />);
    await screen.findByRole("button", { name: "Set up…" });
    expect(screen.queryByText(/in LM Studio's folder/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add folder…" })).toBeTruthy();
    unmount();
    render(<Step deps={depsWith([ollama])} status={engineOff} />);
    expect(await screen.findByText(/in LM Studio's folder/)).toBeTruthy();
  });

  it("hands the used model on with its name", async () => {
    const onChosen = vi.fn();
    const localModels = fakeLocalModelActions({
      library: async () => ({ ...emptyLibrary, models: [ownModel] })
    });
    render(<Step deps={depsWith([ollama], localModels)} status={engineOff} onChosen={onChosen} />);
    fireEvent.click(await screen.findByRole("button", { name: "Use" }));
    await waitFor(() =>
      expect(onChosen).toHaveBeenCalledWith({
        provider: "mokun",
        model: ownModel.id,
        providerName: "Mokun",
        modelName: "Heron 30B"
      })
    );
  });
});
