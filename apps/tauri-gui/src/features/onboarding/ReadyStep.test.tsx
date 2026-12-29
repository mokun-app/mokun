// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPersonalization } from "../../domain/personalization.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import { CloudColumn, featuredProviders } from "./CloudColumn.js";
import { EMPTY_SUMMARY } from "./onboarding-steps.js";
import { ReadyStep, summaryRows } from "./ReadyStep.js";

afterEach(cleanup);

const value = readPersonalization(null);

describe("ReadyStep without a model", () => {
  it("says so plainly and lets the model row take the user back instead of claiming all is set", () => {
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
    fireEvent.click(
      screen.getByRole("button", {
        name: `${uiText("onboarding.ready.change")}: ${uiText("onboarding.ready.model")}`
      })
    );
    expect(onChange).toHaveBeenCalledWith("model");
  });

  it("keeps the all-set heading once a model is chosen", () => {
    render(
      <ReadyStep
        mode="light"
        summary={{ ...EMPTY_SUMMARY, model: { provider: "openai", model: "gpt-x" } }}
        value={value}
        onChange={vi.fn()}
        onExit={vi.fn()}
      />
    );
    expect(screen.getByText(uiText("onboarding.ready.title"))).toBeTruthy();
  });

  it("shows a local model under its own name, not its id", () => {
    const model = {
      provider: "mokun",
      model: "acme/Heron-30B-GGUF:Q6_K",
      providerName: "Mokun",
      modelName: "Heron 30B"
    };
    expect(summaryRows({ ...EMPTY_SUMMARY, model }, value)[0]?.text).toBe("Mokun · Heron 30B");
  });

  it("names the provider before the model, without the model's folders", () => {
    const rows = summaryRows(
      {
        ...EMPTY_SUMMARY,
        model: { provider: "lmstudio", model: "/models/harbor-35b.gguf", providerName: "LM Studio" }
      },
      value
    );
    expect(rows[0]?.text).toBe("LM Studio · harbor-35b.gguf");
  });

  it("starts a space with the prompt of the card", () => {
    const onExit = vi.fn();
    render(
      <ReadyStep
        mode="light"
        summary={EMPTY_SUMMARY}
        value={value}
        onChange={vi.fn()}
        onExit={onExit}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Lisbon/ }));
    expect(onExit).toHaveBeenCalledWith({
      kind: "space",
      surface: "chat",
      prompt: uiText("onboarding.ready.tryChat")
    });
  });
});

describe("summaryRows", () => {
  const brought = {
    apps: ["chatgpt" as const],
    profile: true,
    memories: 5,
    projects: 3,
    chats: 0,
    learningChats: 0
  };
  const row = (step: string, summary = EMPTY_SUMMARY, personal = value) =>
    summaryRows(summary, personal).find((r) => r.step === step)!;

  it("has the four rows Model, Brought along, Apps & tools and You, in that order", () => {
    expect(summaryRows(EMPTY_SUMMARY, value).map((r) => r.step)).toEqual([
      "model",
      "bring",
      "connect",
      "you"
    ]);
  });

  it("names what came along and the chats still being read, or None yet", () => {
    expect(row("bring").text).toBe("None yet");
    expect(row("bring", { ...EMPTY_SUMMARY, brought }).text).toBe(
      "Profile, 5 memories and 3 projects from ChatGPT"
    );
    expect(
      row("bring", { ...EMPTY_SUMMARY, brought: { ...brought, learningChats: 12 } }).text
    ).toBe("Profile, 5 memories and 3 projects from ChatGPT · still learning from 12 chats");
  });

  it("lists the connected apps and counts the large tools that are off", () => {
    expect(row("connect").text).toBe("None yet");
    expect(
      row("connect", { ...EMPTY_SUMMARY, connectors: ["GitHub"], largeToolsOff: 1 }).text
    ).toBe("GitHub · 1 large tool off");
    expect(row("connect", { ...EMPTY_SUMMARY, largeToolsOff: 2 }).text).toBe(
      "None yet · 2 large tools off"
    );
    expect(row("connect", { ...EMPTY_SUMMARY, connectors: ["A", "B", "C", "D", "E"] }).text).toBe(
      "A, B, C +2"
    );
  });

  it("puts length, tone and the added about-you text in the You row", () => {
    expect(row("you").text).toBe("Default");
    const filled = {
      ...value,
      length: "balanced" as const,
      tone: "warm" as const,
      aboutUser: "I bake."
    };
    expect(row("you", EMPTY_SUMMARY, filled)).toMatchObject({
      text: "Balanced · Warm · About you added",
      done: true
    });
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
        onAddKey={onAddKey}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: `${uiText("onboarding.model.signIn")}: ChatGPT` })
    );
    expect(onAddKey).toHaveBeenCalledWith(cloud[3]);
  });

  it("lists every provider after All N providers", () => {
    render(
      <CloudColumn
        mode="light"
        cloud={cloud}
        keyPresent={{}}
        chatgptSignedIn={false}
        onAddKey={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: uiText("onboarding.model.allCount", { count: cloud.length })
      })
    );
    const names = screen.getAllByRole("listitem").map((row) => row.textContent ?? "");
    expect(names).toHaveLength(cloud.length);
    expect(names[0]).toContain("ChatGPT");
    expect(names[1]).toContain("openrouter");
  });
});
