import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { setFieldValue } from "./browser-pane-form.js";
import {
  cap,
  fieldNoun,
  offeredList,
  readBack,
  type FieldInfo
} from "./browser-pane-form-field.js";

const viewport = { width: 1280, height: 800 };

function field(overrides: Partial<FieldInfo>): FieldInfo {
  return {
    kind: "text",
    tag: "input",
    type: "text",
    role: "",
    disabled: false,
    readOnly: false,
    multiple: false,
    editable: false,
    secret: false,
    checked: null,
    value: "",
    options: [],
    ...overrides
  };
}

function options(labels: string[]): FieldInfo["options"] {
  return labels.map((label, index) => ({
    label,
    value: `v${index}`,
    disabled: false,
    selected: false
  }));
}

/** Whether the page-side `change` probe ran on the field. */
function fired(locator: {
  evaluate: { mock: { calls: Array<[{ name: string }, ...unknown[]]> } };
}) {
  return locator.evaluate.mock.calls.some(([probe]) => probe.name === "fireChange");
}

/** A page whose only element is `e1`, a field the page-side probe reports as `info`. */
function pageWith(info: FieldInfo, actions: Record<string, unknown> = {}) {
  const locator = {
    count: async () => 1,
    evaluate: vi.fn(async (probe: { name: string }) => (probe.name === "readField" ? info : {})),
    isVisible: async () => true,
    selectOption: vi.fn(async () => ["x"]),
    setChecked: vi.fn(async () => undefined),
    fill: vi.fn(async () => undefined),
    click: vi.fn(async () => undefined),
    ...actions
  };
  const page = {
    locator: vi.fn(() => locator),
    on: vi.fn(),
    off: vi.fn(),
    waitForLoadState: vi.fn(async () => undefined),
    waitForTimeout: vi.fn(async () => undefined),
    evaluate: vi.fn(async () => ({}))
  } as unknown as Page;
  return { page, locator };
}

const set = (page: Page, value: Parameters<typeof setFieldValue>[2]) =>
  setFieldValue(page, { ref: "e1" }, value, viewport);

describe("field sentences", () => {
  it("names the kind of a field", () => {
    expect(fieldNoun(field({ kind: "select", multiple: true }))).toBe("multi-select list");
    expect(fieldNoun(field({ kind: "text", secret: true }))).toBe("password field");
    expect(fieldNoun(field({ kind: "text", tag: "textarea", type: "" }))).toBe("text area");
    expect(fieldNoun(field({ kind: "text", type: "date" }))).toBe("date field");
    expect(fieldNoun(field({ kind: "radio" }))).toBe("radio button");
    expect(fieldNoun(field({ kind: "other", role: "slider" }))).toBe("slider");
  });

  it("lists offered options within a cap and says how many were left out", () => {
    expect(offeredList([], 3)).toBe("no options");
    expect(offeredList(["A", "B"], 3)).toBe("“A”, “B”");
    expect(offeredList(["A", "B", "C", "D", "E"], 3)).toBe("“A”, “B”, “C”, … (2 more)");
    expect(cap("x".repeat(50), 10)).toBe(`${"x".repeat(10)}…`);
  });

  it("never reads a password back", () => {
    expect(readBack(field({ secret: true, value: "hunter2" }))).toBe("value set (hidden)");
    expect(readBack(field({ value: "Lena" }))).toBe("value now “Lena”");
  });
});

describe("setFieldValue", () => {
  it("picks a select option by label, then by value, then ignoring case", async () => {
    const info = field({ kind: "select", tag: "select", options: options(["Red", "Green"]) });
    const { page, locator } = pageWith(info);
    expect((await set(page, "Green")).ok).toBe(true);
    expect(locator.selectOption).toHaveBeenLastCalledWith([{ index: 1 }], expect.anything());
    await set(page, "v0");
    expect(locator.selectOption).toHaveBeenLastCalledWith([{ index: 0 }], expect.anything());
    await set(page, " red ");
    expect(locator.selectOption).toHaveBeenLastCalledWith([{ index: 0 }], expect.anything());
  });

  it("lists the options a select offers, capped, when none matches", async () => {
    const labels = Array.from({ length: 15 }, (_, index) => `Option ${index + 1}`);
    const { page, locator } = pageWith(
      field({ kind: "select", tag: "select", options: options(labels) })
    );
    const outcome = await set(page, "Option 99");
    expect(outcome.error).toContain("has no option “Option 99”; it offers: “Option 1”, “Option 2”");
    expect(outcome.error).toContain("… (3 more)");
    expect(outcome.error).not.toContain("Option 15");
    expect(locator.selectOption).not.toHaveBeenCalled();
  });

  it("refuses a value of the wrong kind with what the field takes", async () => {
    const select = pageWith(field({ kind: "select", tag: "select", options: options(["A"]) }));
    expect((await set(select.page, true)).error).toMatch(/is a select; pass an option label/);
    expect((await set(select.page, ["A", "B"])).error).toMatch(/takes one option; got 2/);
    const box = pageWith(field({ kind: "checkbox", type: "checkbox" }));
    expect((await set(box.page, "maybe")).error).toBe("ref e1 is a checkbox; pass true or false.");
    const text = pageWith(field({}));
    expect((await set(text.page, true)).error).toMatch(
      /is a text field; pass the text as a string/
    );
    const radio = pageWith(field({ kind: "radio", type: "radio" }));
    expect((await set(radio.page, false)).error).toMatch(
      /radio button, which can only be turned on/
    );
  });

  it("checks and unchecks a native box, reading the strings true and false", async () => {
    const { page, locator } = pageWith(field({ kind: "checkbox", type: "checkbox" }));
    await set(page, "true");
    expect(locator.setChecked).toHaveBeenLastCalledWith(true, expect.anything());
    await set(page, false);
    expect(locator.setChecked).toHaveBeenLastCalledWith(false, expect.anything());
  });

  it("clicks an ARIA switch only when its state differs, and checks the click worked", async () => {
    const stays = pageWith(field({ kind: "switch", tag: "div", role: "switch", checked: false }));
    const outcome = await set(stays.page, true);
    expect(stays.locator.click).toHaveBeenCalledTimes(1);
    expect(outcome.error).toContain("stayed unchecked after a click");
    const already = pageWith(field({ kind: "switch", tag: "div", role: "switch", checked: true }));
    expect((await set(already.page, true)).ok).toBe(true);
    expect(already.locator.click).not.toHaveBeenCalled();
  });

  it("fills a text field and announces the change; date inputs announce it themselves", async () => {
    const text = pageWith(field({ value: "Lena" }));
    const outcome = await set(text.page, "Lena");
    expect(text.locator.fill).toHaveBeenCalledWith("Lena", expect.anything());
    expect(fired(text.locator)).toBe(true);
    expect(outcome.detail).toContain("value now “Lena”");
    const date = pageWith(field({ type: "date" }));
    await set(date.page, "2000-01-31");
    expect(fired(date.locator)).toBe(false);
    const editable = pageWith(field({ kind: "editable", tag: "div" }));
    await set(editable.page, "words");
    expect(fired(editable.locator)).toBe(false);
  });

  it("says when a field kept something else than what was asked", async () => {
    const { page } = pageWith(field({ value: "Lena Ove" }));
    expect((await set(page, "Lena Overlong")).detail).toContain("kept something other");
  });

  it("refuses disabled and read-only fields before acting", async () => {
    const disabled = pageWith(field({ disabled: true }));
    expect((await set(disabled.page, "x")).error).toBe("ref e1 is disabled.");
    const readOnly = pageWith(field({ readOnly: true }));
    expect((await set(readOnly.page, "x")).error).toBe("ref e1 is read-only.");
    expect(readOnly.locator.fill).not.toHaveBeenCalled();
  });

  it("does not echo a password, not even from the browser's error", async () => {
    const { page } = pageWith(field({ type: "password", secret: true }), {
      fill: vi.fn(async () => {
        throw new Error("locator.fill: Error: rejected hunter2-secret by the field");
      })
    });
    const outcome = await set(page, "hunter2-secret");
    expect(outcome.ok).toBe(false);
    expect(outcome.error).not.toContain("hunter2");
    const ok = pageWith(field({ type: "password", secret: true }));
    expect(JSON.stringify(await set(ok.page, "hunter2-secret"))).not.toContain("hunter2");
  });

  it("refuses a point and an element that is no field", async () => {
    const { page } = pageWith(field({ kind: "other", tag: "button", role: "" }));
    expect((await setFieldValue(page, { x: 1, y: 1 }, "x", viewport)).error).toContain(
      "not a point"
    );
    const outcome = await set(page, "x");
    expect(outcome.error).toMatch(/is a button, not a form field set_value can write/);
  });

  it("passes the target sentences through", async () => {
    const { page } = pageWith(field({}));
    expect((await setFieldValue(page, {}, "x", viewport)).error).toMatch(/No target given/);
  });
});
