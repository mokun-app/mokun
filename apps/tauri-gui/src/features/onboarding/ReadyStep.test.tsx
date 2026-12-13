// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { uiText } from "../../i18n/ui-text.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import { CloudColumn, featuredProviders } from "./CloudColumn.js";
import { EMPTY_SUMMARY } from "./onboarding-steps.js";
import { ReadyStep, summaryRows } from "./ReadyStep.js";

afterEach(cleanup);

const value = {
  length: null,
  tone: null,
  aboutUser: "",
  responseInstructions: "",
  memory: false
} as unknown as Parameters<typeof ReadyStep>[0]["value"];

describe("ReadyStep without a model", () => {
  it("says so plainly and offers to add one instead of claiming all is set", () => {
    const onChange = vi.fn();
    render(
      <ReadyStep
        mode="light"
        summary={EMPTY_SUMMARY}
        value={value}
        onChange={onChange}
        onExit={vi.fn()}
      />
    );
    expect(screen.queryByText(uiText("onboarding.ready.title"))).toBeNull();
    expect(screen.getByText(uiText("onboarding.ready.modelNone"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: uiText("onboarding.ready.addModel") }));
    expect(onChange).toHaveBeenCalledWith("model");
  });

  it("keeps the all-set heading once a model is chosen", () => {
    render(
      <ReadyStep
        mode="light"
        summary={{
          model: { provider: "openai", model: "gpt-x" },
          connectors: [],
          disabledTools: [],
          brought: null
        }}
        value={value}
        onChange={vi.fn()}
        onExit={vi.fn()}
      />
    );
    expect(screen.getByText(uiText("onboarding.ready.title"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: uiText("onboarding.ready.addModel") })).toBeNull();
  });
});

describe("summaryRows tools row", () => {
  const toolsRow = (disabledTools: string[]) =>
    summaryRows({ ...EMPTY_SUMMARY, disabledTools }, value).find((row) => row.step === "tools")!;

  it("is always done and says All on when nothing is off", () => {
    expect(toolsRow([])).toMatchObject({ text: "All on", done: true });
  });

  it("counts the switched-off tools with plural wording", () => {
    expect(toolsRow(["make_deck"]).text).toBe("1 off — fetched when a chat needs it");
    expect(toolsRow(["make_deck", "run_py"]).text).toBe("2 off — fetched when a chat needs them");
  });
});

describe("CloudColumn ChatGPT sign-in row", () => {
  const entry = (id: string, signIn?: "chatgpt-plan"): ProviderEntry =>
    ({
      id,
      name: id === "chatgpt" ? "ChatGPT" : id,
      description: "",
      isLocal: false,
      ...(signIn ? { signIn } : {})
    }) as ProviderEntry;
  const cloud = [
    entry("anthropic"),
    entry("openai"),
    entry("openrouter"),
    entry("chatgpt", "chatgpt-plan")
  ];

  it("is featured and offers Sign in, not Add key", () => {
    expect(featuredProviders(cloud).map((item) => item.id)).toEqual(["chatgpt", "openrouter"]);
    const onAddKey = vi.fn();
    render(
      <CloudColumn
        mode="light"
        cloud={cloud}
        keyPresent={{}}
        chatgptSignedIn={false}
        showAll={false}
        onToggleAll={vi.fn()}
        onAddKey={onAddKey}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: `${uiText("onboarding.model.signIn")}: ChatGPT` })
    );
    expect(onAddKey).toHaveBeenCalledWith(cloud[3]);
  });
});

describe("summaryRows brought row", () => {
  const brought = {
    apps: ["chatgpt" as const],
    profile: true,
    memories: 5,
    projects: 3,
    chats: 0,
    learningChats: 0
  };

  it("has no row until an import kept something", () => {
    expect(summaryRows(EMPTY_SUMMARY, value).some((row) => row.step === "bring")).toBe(false);
  });

  it("names what came along and the chats still being read", () => {
    const row = summaryRows({ ...EMPTY_SUMMARY, brought }, value).find((r) => r.step === "bring")!;
    expect(row.text).toBe("Profile, 5 memories and 3 projects from ChatGPT");
    const learning = summaryRows(
      { ...EMPTY_SUMMARY, brought: { ...brought, learningChats: 12 } },
      value
    ).find((r) => r.step === "bring")!;
    expect(learning.text).toBe(
      "Profile, 5 memories and 3 projects from ChatGPT · still learning from 12 chats"
    );
  });
});
