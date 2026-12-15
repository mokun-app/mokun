import { describe, expect, it } from "vitest";

import { resolveChatgptMarkers } from "./chatgpt-markers.js";

const marker = (...fields: string[]) => `${fields.join("")}`;
const references = (...items: Array<Record<string, unknown>>) => ({ content_references: items });

describe("resolveChatgptMarkers", () => {
  it("puts back what the reader saw, at every place the marker stands", () => {
    const cite = marker("cite", "turn0search1");
    const city = marker("entity", '["city","Lisbon","capital"]');
    const metadata = references(
      { matched_text: cite, alt: "([harbour.example](https://harbour.example/menu))" },
      { matched_text: city, alt: "Lisbon" }
    );
    expect(resolveChatgptMarkers(`${city} has a cafe ${cite}. Go ${cite}`, metadata)).toBe(
      "Lisbon has a cafe ([harbour.example](https://harbour.example/menu)). Go ([harbour.example](https://harbour.example/menu))"
    );
  });

  it("links the sources of a citation stored without its text, and names a cited file", () => {
    const cite = marker("cite", "turn0search1", "turn0search2");
    const file = marker("filecite", "turn1file0");
    const metadata = references(
      {
        matched_text: cite,
        alt: null,
        items: [
          { title: "Menu [2024]", url: "https://harbour.example/a" },
          { url: "https://harbour.example/b" },
          { title: "no address" }
        ]
      },
      { matched_text: file, type: "file", name: "menu.pdf" }
    );
    expect(resolveChatgptMarkers(`Open daily ${cite} and cheap ${file}`, metadata)).toBe(
      "Open daily ([Menu 2024](https://harbour.example/a), [https://harbour.example/b](https://harbour.example/b)) and cheap (menu.pdf)"
    );
  });

  it("keeps the word of a marker without a reference and drops what showed nothing", () => {
    const text = [
      `Visit ${marker("entity", '["place","Mara’s Cafe","a cut-off')} today`,
      `Buy ${marker("product_entity", '["turn0product1","Blue Cup"]')}`,
      `Read ${marker("url", "The menu", "turn0search3")}`,
      `Open daily ${marker("cite", "turn9search9")}.`,
      "Cheap【7†source】."
    ].join("\n");
    expect(resolveChatgptMarkers(text, undefined)).toBe(
      ["Visit Mara’s Cafe today", "Buy Blue Cup", "Read The menu", "Open daily.", "Cheap."].join(
        "\n"
      )
    );
  });

  it("shows a product without an address as its name, not as an empty link", () => {
    const product = marker("product_entity", '["turn0product1","Blue Cup"]');
    const metadata = references({ matched_text: product, alt: "[Blue Cup]()" });
    expect(resolveChatgptMarkers(`Take the ${product}`, metadata)).toBe("Take the Blue Cup");
  });

  it("removes highlight brackets but no private-use character of another origin", () => {
    expect(resolveChatgptMarkers("Open daily. ~/menu   main", {})).toBe(
      "Open daily. ~/menu   main"
    );
  });
});
