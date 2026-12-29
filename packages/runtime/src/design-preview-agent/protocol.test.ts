import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { pickedElementLabel } from "../tools/browser-pane/browser-pane-pick-reference.js";
import {
  parsePickedElement,
  pickedElementSelector
} from "../tools/browser-pane/browser-pane-picked-element.js";
import {
  DESIGN_DRAFT_MIN_INTERVAL_MS,
  DESIGN_PAINT_BUDGET_MS,
  DESIGN_PAINT_POLL_MS,
  DESIGN_PAINT_SCAN_LIMIT,
  DESIGN_PAINT_VISIBLE_CAP,
  isDesignPagePainted,
  DESIGN_PREVIEW_AGENT_CHANNEL,
  DESIGN_PREVIEW_AGENT_MESSAGE_TYPES,
  DESIGN_PREVIEW_HOST_KEY,
  DESIGN_PREVIEW_HOST_MESSAGE_TYPES,
  DESIGN_PREVIEW_SCRIPT_ATTRIBUTE,
  PICKED_STYLE_PROPERTIES,
  SELECTION_MAX_ELEMENTS,
  designPreviewMotionSceneAt,
  zoomKeyOf
} from "./protocol.js";
import { parseDesignPreviewAgentMessage } from "./protocol-agent-message.js";
import { parseDesignPreviewHostMessage } from "./protocol-host-message.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../../../contracts/design-preview-agent.json", import.meta.url), "utf8")
) as {
  channel: string;
  hostKey: string;
  scriptAttribute: string;
  draftMinIntervalMs: number;
  selectionMaxElements: number;
  pickedStyleProperties: string[];
  agentToHost: Array<{ type: string }>;
  hostToAgent: Array<{ type: string }>;
  alsoChanged: { hostToAgent: { type: string } };
  paintProbe: {
    visibleCap: number;
    scanLimit: number;
    pollIntervalMs: number;
    budgetMs: number;
    hostToAgent: { type: string };
    agentToHost: { type: string };
  };
};

describe("design preview agent wire (contracts/design-preview-agent.json)", () => {
  it("names the channel, the host key and the script attribute the code uses", () => {
    expect(fixture.channel).toBe(DESIGN_PREVIEW_AGENT_CHANNEL);
    expect(fixture.hostKey).toBe(DESIGN_PREVIEW_HOST_KEY);
    expect(fixture.scriptAttribute).toBe(DESIGN_PREVIEW_SCRIPT_ATTRIBUTE);
    expect(fixture.draftMinIntervalMs).toBe(DESIGN_DRAFT_MIN_INTERVAL_MS);
    expect(fixture.selectionMaxElements).toBe(SELECTION_MAX_ELEMENTS);
    expect(fixture.pickedStyleProperties).toEqual([...PICKED_STYLE_PROPERTIES]);
  });

  it("pins the paint probe's thresholds and decides painted like the Mac", () => {
    const probe = fixture.paintProbe;
    expect(probe.visibleCap).toBe(DESIGN_PAINT_VISIBLE_CAP);
    expect(probe.scanLimit).toBe(DESIGN_PAINT_SCAN_LIMIT);
    expect(probe.pollIntervalMs).toBe(DESIGN_PAINT_POLL_MS);
    expect(probe.budgetMs).toBe(DESIGN_PAINT_BUDGET_MS);
    expect(isDesignPagePainted({ state: "interactive", visible: 1, text: 0 })).toBe(true);
    expect(isDesignPagePainted({ state: "complete", visible: 0, text: 12 })).toBe(true);
    expect(isDesignPagePainted({ state: "complete", visible: 0, text: 0 })).toBe(false);
    expect(isDesignPagePainted({ state: "loading", visible: 5, text: 99 })).toBe(false);
    expect(
      parseDesignPreviewAgentMessage({ type: "paint", state: "x", visible: -1, text: 0 })
    ).toBeNull();
  });

  it("has an example of every message kind, each decoding back to itself", () => {
    const probe = fixture.paintProbe;
    const agentToHost = [...fixture.agentToHost, probe.agentToHost];
    const hostToAgent = [
      ...fixture.hostToAgent,
      fixture.alsoChanged.hostToAgent,
      probe.hostToAgent
    ];
    expect(new Set(agentToHost.map((msg) => msg.type))).toEqual(
      new Set(DESIGN_PREVIEW_AGENT_MESSAGE_TYPES)
    );
    expect(new Set(hostToAgent.map((msg) => msg.type))).toEqual(
      new Set(DESIGN_PREVIEW_HOST_MESSAGE_TYPES)
    );
    for (const msg of agentToHost) expect(parseDesignPreviewAgentMessage(msg)).toEqual(msg);
    for (const msg of hostToAgent) expect(parseDesignPreviewHostMessage(msg)).toEqual(msg);
  });

  it("carries picks the runtime's validator accepts, with the selector and label it derives", () => {
    const picks = fixture.agentToHost.flatMap((msg) => {
      const decoded = parseDesignPreviewAgentMessage(msg);
      return decoded?.type === "picked" ? [decoded] : [];
    });
    expect(picks.length).toBeGreaterThan(0);
    for (const decoded of picks) {
      const element = parsePickedElement(decoded.element, decoded.element);
      expect(element).not.toBeNull();
      expect(pickedElementSelector(element!.path)).toBe(decoded.selector);
      expect(pickedElementLabel(element!)).toBe(decoded.label);
      // The single-element fields are the primary of the selection.
      expect(decoded.elements?.[0]).toEqual(decoded.element);
      for (const member of decoded.elements ?? []) {
        expect(parsePickedElement(member, member)).not.toBeNull();
      }
    }
  });

  it("has a pick of several elements whose computed styles survive the runtime's validator", () => {
    const multi = fixture.agentToHost
      .map((msg) => parseDesignPreviewAgentMessage(msg))
      .find((msg) => msg?.type === "picked" && (msg.elements?.length ?? 0) > 1);
    expect(multi?.type === "picked" && multi.elements?.length).toBe(2);
    if (multi?.type !== "picked") return;
    for (const member of multi.elements ?? []) {
      const parsed = parsePickedElement(member, member);
      expect(parsed?.computedStyles).toEqual(member.computedStyles);
      for (const property of Object.keys(member.computedStyles ?? {})) {
        expect(PICKED_STYLE_PROPERTIES as readonly string[]).toContain(property);
      }
    }
  });

  it("keeps the first SELECTION_MAX_ELEMENTS members of a pick and drops what is no element", () => {
    const member = (n: number) => ({ tag: "li", text: String(n) });
    const decoded = parseDesignPreviewAgentMessage({
      type: "picked",
      purpose: "reference",
      element: member(0),
      selector: "li",
      label: "li",
      elements: [...Array.from({ length: SELECTION_MAX_ELEMENTS + 3 }, (_, n) => member(n)), 7]
    });
    expect(decoded?.type === "picked" && decoded.elements?.length).toBe(SELECTION_MAX_ELEMENTS);
    expect(
      parseDesignPreviewAgentMessage({
        type: "picked",
        purpose: "edit",
        element: member(0),
        selector: "li",
        label: "li",
        elements: [7, { text: "no tag" }]
      })
    ).not.toHaveProperty("elements");
  });

  it("decodes JSON strings and drops what is not a message", () => {
    expect(parseDesignPreviewAgentMessage('{"type":"zoomKey","key":"fit"}')).toEqual({
      type: "zoomKey",
      key: "fit"
    });
    expect(parseDesignPreviewAgentMessage("{")).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "zoomKey", key: "wide" })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "historyKey", direction: "undo" })).toEqual({
      type: "historyKey",
      direction: "undo"
    });
    expect(parseDesignPreviewAgentMessage({ type: "historyKey", direction: "back" })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "pageKey", key: "v" })).toEqual({
      type: "pageKey",
      key: "v"
    });
    expect(parseDesignPreviewAgentMessage({ type: "pageKey", key: "V" })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "pageKey", key: "vv" })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "pageKey", key: "1" })).toBeNull();
    expect(parseDesignPreviewAgentMessage({ type: "picked", purpose: "anchor" })).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "setMode", mode: "drag" })).toBeNull();
    expect(
      parseDesignPreviewHostMessage({
        type: "setMarkers",
        markers: [{ n: 1, selector: "#a" }, { n: "2", selector: "#b" }, { n: 3 }]
      })
    ).toEqual({ type: "setMarkers", markers: [{ n: 1, selector: "#a" }] });
    expect(
      parseDesignPreviewHostMessage({
        type: "setPreviewAttributes",
        attributes: {
          "data-hero": "split",
          "data-motion": null,
          "data-mokun-edit": "x",
          onload: "alert(1)",
          "data-n": 3,
          "data-long": "x".repeat(81)
        }
      })
    ).toEqual({
      type: "setPreviewAttributes",
      attributes: { "data-hero": "split", "data-motion": null }
    });
    expect(parseDesignPreviewHostMessage({ type: "setPreviewAttributes", attributes: [] })).toEqual(
      {
        type: "setPreviewAttributes",
        attributes: null
      }
    );
    expect(
      parseDesignPreviewAgentMessage({ type: "textEdited", selector: "#a", text: 1 })
    ).toBeNull();
    expect(
      parseDesignPreviewAgentMessage({ type: "textEdited", selector: "", text: "x" })
    ).toBeNull();
    expect(
      parseDesignPreviewAgentMessage({
        type: "textEdited",
        selector: "#a",
        text: "x".repeat(20_001)
      })
    ).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "setTextEditing", selector: "" })).toEqual({
      type: "setTextEditing",
      selector: null
    });
    expect(
      parseDesignPreviewHostMessage({ type: "setTextEditing", selector: "#a", text: 3 })
    ).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "setSelection", selector: "" })).toEqual({
      type: "setSelection",
      selector: null
    });
  });

  it("decodes sticky edit mode, deselection and text runs", () => {
    expect(parseDesignPreviewHostMessage({ type: "setMode", mode: "edit", sticky: true })).toEqual({
      type: "setMode",
      mode: "edit",
      sticky: true
    });
    expect(parseDesignPreviewHostMessage({ type: "setMode", mode: "edit" })).toEqual({
      type: "setMode",
      mode: "edit"
    });
    expect(
      parseDesignPreviewHostMessage({ type: "setMode", mode: "comment", sticky: true })
    ).toEqual({ type: "setMode", mode: "comment" });
    expect(parseDesignPreviewAgentMessage({ type: "deselected" })).toEqual({ type: "deselected" });
    expect(
      parseDesignPreviewHostMessage({ type: "setTextEditing", selector: "#a", runs: ["A:", "b"] })
    ).toEqual({ type: "setTextEditing", selector: "#a", runs: ["A:", "b"] });
    expect(
      parseDesignPreviewHostMessage({ type: "setTextEditing", selector: "#a", runs: ["A", 2] })
    ).toBeNull();
    expect(
      parseDesignPreviewAgentMessage({
        type: "textEdited",
        selector: "#a",
        text: "A: b",
        runs: ["b"]
      })
    ).toEqual({ type: "textEdited", selector: "#a", text: "A: b", runs: ["b"] });
    expect(
      parseDesignPreviewAgentMessage({
        type: "picked",
        purpose: "edit",
        element: { tag: "h3" },
        selector: "#a",
        style: { runs: ["x", "y"], style: { color: "red" } }
      })
    ).toMatchObject({ style: { runs: ["x", "y"], style: { color: "red" } } });
  });

  it("decodes a motion report tolerantly: scenes inside the film, sorted, time clamped", () => {
    expect(
      parseDesignPreviewAgentMessage({
        type: "motion",
        duration: 12,
        scenes: [
          { id: "outro", at: 9.5 },
          { id: "hook", at: 0 },
          { id: "", at: 1 },
          { id: "late", at: 40 },
          { id: "reveal", at: "3" }
        ],
        time: 15,
        playing: "yes"
      })
    ).toEqual({
      type: "motion",
      duration: 12,
      scenes: [
        { id: "hook", at: 0 },
        { id: "outro", at: 9.5 }
      ],
      time: 12,
      playing: false
    });
    for (const bad of [
      { type: "motion", duration: 0, scenes: [], time: 0, playing: false },
      { type: "motion", duration: 12, scenes: [], playing: false },
      { type: "motion", duration: "12", scenes: [], time: 0, playing: false }
    ]) {
      expect(parseDesignPreviewAgentMessage(bad)).toBeNull();
    }
  });

  it("decodes motionGo and refuses a seek without a time or with a negative one", () => {
    expect(parseDesignPreviewHostMessage({ type: "motionGo", command: "seek", time: 3.2 })).toEqual(
      {
        type: "motionGo",
        command: "seek",
        time: 3.2
      }
    );
    expect(parseDesignPreviewHostMessage('{"type":"motionGo","command":"play"}')).toEqual({
      type: "motionGo",
      command: "play"
    });
    expect(parseDesignPreviewHostMessage({ type: "motionGo", command: "seek" })).toBeNull();
    expect(
      parseDesignPreviewHostMessage({ type: "motionGo", command: "seek", time: -1 })
    ).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "motionGo", command: "rewind" })).toBeNull();
  });

  it("names the scene a moment belongs to: the last one at or before it", () => {
    const scenes = [
      { id: "hook", at: 0.4 },
      { id: "reveal", at: 3.2 },
      { id: "outro", at: 9.5 }
    ];
    expect(designPreviewMotionSceneAt(scenes, 0.1)).toBeUndefined();
    expect(designPreviewMotionSceneAt(scenes, 0.4)).toBe("hook");
    expect(designPreviewMotionSceneAt(scenes, 3.19)).toBe("hook");
    expect(designPreviewMotionSceneAt(scenes, 3.2)).toBe("reveal");
    expect(designPreviewMotionSceneAt(scenes, 12)).toBe("outro");
    expect(designPreviewMotionSceneAt([], 5)).toBeUndefined();
  });

  it("decodes a direct edit only as the shape editDesignPage takes, and the switch as a boolean", () => {
    const reorder = {
      kind: "reorder",
      selector: "#b",
      relativeTo: "#a",
      position: "after"
    } as const;
    expect(parseDesignPreviewAgentMessage({ type: "directEdit", edit: reorder })).toEqual({
      type: "directEdit",
      edit: reorder
    });
    const bad: unknown[] = [
      { kind: "reorder", selector: "#b", relativeTo: "#a", position: "inside" },
      { kind: "reorder", selector: "", relativeTo: "#a", position: "before" },
      { kind: "spacing", selector: "#b" },
      { kind: "spacing", selector: "#b", margin: { top: 4 } },
      { kind: "resize", selector: "#b" },
      { kind: "align", selectors: [], axis: "x", mode: "start", container: { display: "flex" } },
      {
        kind: "align",
        selectors: ["#a", 7],
        axis: "x",
        mode: "start",
        container: { display: "flex" }
      },
      {
        kind: "align",
        selectors: ["#a"],
        axis: "z",
        mode: "start",
        container: { display: "flex" }
      },
      {
        kind: "align",
        selectors: ["#a"],
        axis: "x",
        mode: "justify",
        container: { display: "flex" }
      },
      { kind: "align", selectors: ["#a"], axis: "x", mode: "start" },
      { kind: "tokens", vars: {} },
      "reorder"
    ];
    for (const edit of bad) {
      expect(
        parseDesignPreviewAgentMessage({ type: "directEdit", edit }),
        JSON.stringify(edit)
      ).toBeNull();
    }
    const tooMany = Array.from({ length: SELECTION_MAX_ELEMENTS + 1 }, (_, n) => `#n${n}`);
    expect(
      parseDesignPreviewAgentMessage({
        type: "directEdit",
        edit: {
          kind: "align",
          selectors: tooMany,
          axis: "x",
          mode: "end",
          container: { display: "grid" }
        }
      })
    ).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "setDirectEdit", enabled: true })).toEqual({
      type: "setDirectEdit",
      enabled: true
    });
    expect(parseDesignPreviewHostMessage({ type: "setDirectEdit", enabled: "yes" })).toEqual({
      type: "setDirectEdit",
      enabled: false
    });
  });
});

describe("zoomKeyOf (the one zoom chord table: the page agent and the Tauri host read it)", () => {
  const chord = (
    key: string,
    over: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}
  ) => zoomKeyOf({ key, metaKey: true, ctrlKey: false, altKey: false, ...over });

  it("maps the primary modifier with + = - _ 0 9 to a zoom step", () => {
    expect(["+", "=", "-", "_", "0", "9"].map((key) => chord(key))).toEqual([
      "in",
      "in",
      "out",
      "out",
      "reset",
      "fit"
    ]);
    expect(chord("=", { metaKey: false, ctrlKey: true })).toBe("in");
  });

  it("leaves a bare key, an Alt chord and other keys alone", () => {
    expect(chord("=", { metaKey: false })).toBeNull();
    expect(chord("=", { altKey: true })).toBeNull();
    expect(chord("z")).toBeNull();
  });
});
