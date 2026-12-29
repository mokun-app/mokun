import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESIGN_PREVIEW_AGENT_CHANNEL,
  DESIGN_PREVIEW_AGENT_MESSAGE_TYPES,
  DESIGN_PREVIEW_HOST_KEY,
  DESIGN_PREVIEW_HOST_MESSAGE_TYPES,
  parseDesignPreviewAgentMessage,
  parseDesignPreviewHostMessage
} from "@mokun/runtime/design-preview-agent";

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/design-preview-agent.json", import.meta.url), "utf8")
) as {
  channel: string;
  hostKey: string;
  agentToHost: Array<{ type: string }>;
  hostToAgent: Array<{ type: string }>;
  alsoChanged: { hostToAgent: { type: string } };
  /** The paint probe's two messages, kept apart so the Mac's decoder lists stay as they are. */
  paintProbe: { agentToHost: { type: string }; hostToAgent: { type: string } };
};
const agentToHost = [...contract.agentToHost, contract.paintProbe.agentToHost];
const hostToAgent = [
  ...contract.hostToAgent,
  contract.alsoChanged.hostToAgent,
  contract.paintProbe.hostToAgent
];

describe("contracts/design-preview-agent.json", () => {
  it("names the channel and the host key this client posts and listens on", () => {
    expect(contract.channel).toBe(DESIGN_PREVIEW_AGENT_CHANNEL);
    expect(contract.hostKey).toBe(DESIGN_PREVIEW_HOST_KEY);
  });

  it("decodes every agent message example back to itself, a deck's shown slide included", () => {
    expect(agentToHost.some((message) => message.type === "deck")).toBe(true);
    for (const example of agentToHost) {
      expect(parseDesignPreviewAgentMessage(example), JSON.stringify(example)).toEqual(example);
    }
    expect(new Set(agentToHost.map((message) => message.type))).toEqual(
      new Set(DESIGN_PREVIEW_AGENT_MESSAGE_TYPES)
    );
  });

  it("decodes every host message example back to itself, attribute previews and deck moves included", () => {
    for (const type of ["setPreviewAttributes", "deckGo"]) {
      expect(
        hostToAgent.some((message) => message.type === type),
        type
      ).toBe(true);
    }
    for (const example of hostToAgent) {
      expect(parseDesignPreviewHostMessage(example), JSON.stringify(example)).toEqual(example);
    }
    expect(new Set(hostToAgent.map((message) => message.type))).toEqual(
      new Set(DESIGN_PREVIEW_HOST_MESSAGE_TYPES)
    );
  });

  it("drops a deck report that is out of range and an attribute the page did not declare as a tweak", () => {
    expect(parseDesignPreviewAgentMessage({ type: "deck", index: 3, total: 3 })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "deck", index: -1, total: 3 })).toBeNull();
    expect(
      parseDesignPreviewHostMessage({
        type: "setPreviewAttributes",
        attributes: { "data-mokun-x": "1", onclick: "x", "data-hero": "split" }
      })
    ).toEqual({ type: "setPreviewAttributes", attributes: { "data-hero": "split" } });
  });
});
