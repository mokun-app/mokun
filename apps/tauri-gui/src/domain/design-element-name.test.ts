import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { elementKindOfTag, plainElementLabel, plainElementName } from "./design-element-name.js";

const contract = JSON.parse(
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../contracts/design-element-names.json"
    ),
    "utf8"
  )
) as { kinds: Record<string, string[]>; fallback: string; labels: Record<string, string> };

describe("plainElementLabel", () => {
  it("reads every tag of the contract as its kind and any other tag as the fallback", () => {
    for (const [kind, tags] of Object.entries(contract.kinds)) {
      for (const tag of tags) expect(elementKindOfTag(tag)).toBe(kind);
    }
    expect(elementKindOfTag("div")).toBe(contract.fallback);
  });

  it("words each kind as the contract's English label", () => {
    const sample: Record<string, string> = {
      heading: "h1",
      text: "p",
      button: "button",
      image: "img",
      link: "a",
      element: "div"
    };
    for (const [kind, label] of Object.entries(contract.labels)) {
      expect(plainElementLabel(sample[kind]!)).toBe(label);
    }
  });

  it("replaces the tag, keeps the shown text and drops an id", () => {
    expect(plainElementLabel("h1 · Welcome")).toBe("Heading · Welcome");
    expect(plainElementLabel("button · Sign in +2")).toBe("Button · Sign in +2");
    expect(plainElementLabel("button#buy")).toBe("Button");
    expect(plainElementLabel("div +3")).toBe("Element +3");
  });

  it("leaves a label that is no tag label alone", () => {
    expect(plainElementLabel("Hero section")).toBe("Hero section");
    expect(plainElementLabel("body > div.hero")).toBe("body > div.hero");
    expect(plainElementLabel(".card")).toBe(".card");
    expect(plainElementLabel("")).toBe("");
  });
});

describe("plainElementName", () => {
  it("keeps the kind word and drops the shown text", () => {
    expect(plainElementName("h1 · Welcome")).toBe("Heading");
    expect(plainElementName("button#buy")).toBe("Button");
    expect(plainElementName("Hero section")).toBe("Hero section");
  });
});
