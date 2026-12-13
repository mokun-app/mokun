import { describe, expect, it } from "vitest";
import { resolveBrowserPermissionSubject } from "./browser-pane-permission.js";

const OPEN = "https://shop.test/cart";

describe("resolveBrowserPermissionSubject", () => {
  it("lands a navigation on its destination and an action on the open page", () => {
    expect(
      resolveBrowserPermissionSubject({ action: "navigate", url: "https://a.test/x" }, OPEN)
    ).toMatchObject({
      url: "https://a.test/x",
      urls: ["https://a.test/x"],
      textEntry: false,
      privateNavigation: false
    });
    expect(
      resolveBrowserPermissionSubject({ action: "click", target: { ref: "e1" } }, OPEN)
    ).toMatchObject({
      url: OPEN,
      textEntry: false
    });
  });

  it("counts typing, keys, code and text set into a field as text entry, not a state flip", () => {
    for (const args of [
      { action: "type", value: "x" },
      { action: "press", key: "Enter" },
      { action: "set_value", target: { ref: "e1" }, value: "x" },
      { action: "set_value", target: { ref: "e1" }, value: ["a", "b"] }
    ]) {
      expect(resolveBrowserPermissionSubject(args, OPEN).textEntry, JSON.stringify(args)).toBe(
        true
      );
    }
    for (const args of [
      { action: "set_value", target: { ref: "e1" }, value: true },
      { action: "hover", target: { ref: "e1" } },
      { action: "drag", target: { ref: "e1" }, to: { ref: "e2" } },
      { action: "viewport", viewport: { preset: "mobile" } }
    ]) {
      expect(resolveBrowserPermissionSubject(args, OPEN).textEntry, JSON.stringify(args)).toBe(
        false
      );
    }
  });

  it("judges a batch by its first step's page and every step's text entry", () => {
    const clicks = {
      action: "batch",
      steps: [{ action: "click", target: { ref: "e1" } }, { action: "screenshot" }]
    };
    expect(resolveBrowserPermissionSubject(clicks, OPEN)).toMatchObject({
      url: OPEN,
      textEntry: false
    });

    const navigating = {
      action: "batch",
      steps: [
        { action: "navigate", url: "https://b.test/login" },
        { action: "click", target: { ref: "e1" } }
      ]
    };
    expect(resolveBrowserPermissionSubject(navigating, OPEN)).toMatchObject({
      url: "https://b.test/login",
      urls: ["https://b.test/login"],
      textEntry: false
    });

    const typing = {
      action: "batch",
      steps: [
        { action: "click", target: { ref: "e1" } },
        { action: "type", value: "pw" }
      ]
    };
    expect(resolveBrowserPermissionSubject(typing, OPEN).textEntry).toBe(true);
    const pressing = { action: "batch", steps: [{ action: "press", key: "Enter" }] };
    expect(resolveBrowserPermissionSubject(pressing, OPEN).textEntry).toBe(true);
  });

  it("keeps a batch with a step it cannot read out of a host allow rule", () => {
    expect(
      resolveBrowserPermissionSubject({ action: "batch", steps: [{ action: "dance" }] }, OPEN)
        .textEntry
    ).toBe(true);
    expect(resolveBrowserPermissionSubject({ action: "batch" }, OPEN).textEntry).toBe(true);
  });
});

describe("a workflow is judged by its stored steps", () => {
  it("names every page the steps touch and counts typing as text entry", () => {
    const subject = resolveBrowserPermissionSubject(
      {
        action: "run_workflow",
        workflow: "Pay",
        steps: [
          { action: "navigate", url: "https://pay.test/checkout" },
          { action: "type", role: "textbox", name: "Card", value: "x" }
        ]
      },
      OPEN
    );
    expect(subject).toMatchObject({ url: "https://pay.test/checkout", textEntry: true });
    expect(subject.urls).toContain("https://pay.test/checkout");
  });

  it("flags a step into the private network", () => {
    const subject = resolveBrowserPermissionSubject(
      {
        action: "run_workflow",
        workflow: "Lan",
        steps: [{ action: "navigate", url: "http://192.168.1.5/" }]
      },
      OPEN
    );
    expect(subject.privateNavigation).toBe(true);
  });

  it("fails closed when the steps are missing", () => {
    const subject = resolveBrowserPermissionSubject(
      { action: "run_workflow", workflow: "Gone" },
      OPEN
    );
    expect(subject).toMatchObject({ url: OPEN, textEntry: true });
  });
});
