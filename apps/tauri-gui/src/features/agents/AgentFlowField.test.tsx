// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WhatCard } from "./AgentEditorCards.js";
import { AgentFlowField } from "./AgentFlowField.js";
import { blankAgentDraft } from "../../domain/agent-editor.js";

afterEach(cleanup);

describe("AgentFlowField", () => {
  it("offers the saved flows and a way back to none", async () => {
    const onChange = vi.fn();
    render(
      <AgentFlowField
        mode="light"
        value="Sign in"
        disabled={false}
        listFlows={async () => ["Sign in", "Export"]}
        onChange={onChange}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: /Flow at the start/ }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Export" }));
    expect(onChange).toHaveBeenLastCalledWith("Export");
    fireEvent.click(screen.getByRole("button", { name: /Flow at the start/ }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "None" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("keeps a name the list no longer holds", async () => {
    render(
      <AgentFlowField
        mode="light"
        value="Gone"
        disabled={false}
        listFlows={async () => []}
        onChange={() => undefined}
      />
    );
    expect(
      (await screen.findByRole("button", { name: /Flow at the start/ })).textContent
    ).toContain("Gone");
  });
});

describe("WhatCard flow picker", () => {
  const model = {
    appDefault: null,
    options: [],
    servingFor: async () => null,
    thinkingFor: async () => null,
    listFlows: async () => ["Sign in"]
  };
  const editGrants = {} as never;
  const show = (mode: "agent" | "script"): void => {
    render(
      <WhatCard
        mode="light"
        draft={{ ...blankAgentDraft("project"), mode }}
        edit={() => undefined}
        locked={false}
        model={model}
        original={null}
        editGrants={editGrants}
      />
    );
  };

  it("shows in agent mode", () => {
    show("agent");
    expect(screen.queryByText("Flow at the start")).not.toBeNull();
  });

  it("is hidden in script mode", () => {
    show("script");
    expect(screen.queryByText("Flow at the start")).toBeNull();
  });
});
