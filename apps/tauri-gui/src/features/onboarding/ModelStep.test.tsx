// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalServer } from "../providers/local-servers.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import { ModelStep } from "./ModelStep.js";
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

function depsWith(servers: LocalServer[]): OnboardingDeps {
  const settings = { load: async () => ({}), save: async () => undefined };
  return {
    providers: {
      list: async () => [
        cloud("chatgpt", "ChatGPT"),
        cloud("openrouter", "OpenRouter"),
        cloud("groq", "Groq")
      ],
      discoverLocalServers: async () => servers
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

describe("ModelStep", () => {
  it("lifts the running server into a hero with the one primary button, and lists the rest beside it", async () => {
    render(<ModelStep mode="light" deps={depsWith([ollama, lmstudio])} onChosen={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Use LM Studio" })).toBeTruthy();
    expect(screen.getByRole("region", { name: /Found on/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Also on/ })).toBeTruthy();
    expect(screen.getByText("Ollama")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Use Ollama/ })).toBeNull();
  });

  it("shows no hero and calls the column On this computer when nothing runs", async () => {
    render(<ModelStep mode="light" deps={depsWith([ollama])} onChosen={vi.fn()} />);
    expect(await screen.findByText("Ollama")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Found on/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /^On / })).toBeTruthy();
  });

  it("opens the whole catalog behind All N providers and closes it again", async () => {
    render(<ModelStep mode="light" deps={depsWith([lmstudio])} onChosen={vi.fn()} />);
    expect(screen.queryByText("Groq")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "All 3 providers" }));
    expect(await screen.findByText("Groq")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    await waitFor(() => expect(screen.queryByText("Groq")).toBeNull());
  });
});
