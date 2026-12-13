import { describe, expect, it } from "vitest";

import { applyDesignEdit, readEditRules, type DesignEdit } from "./design-edits.js";

const LIST = `<!doctype html><html><head><title>Menu</title></head><body>
<ul id="menu">
  <li>Soup</li>
  <!-- keep -->
  <li>Salad</li>
  <li class="special">Cake</li>
</ul>
<p>Open daily</p>
</body></html>`;

function ok(html: string, edit: DesignEdit): string {
  const result = applyDesignEdit(html, edit);
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.html;
}

function refused(html: string, edit: DesignEdit): string {
  const result = applyDesignEdit(html, edit);
  if (result.ok) throw new Error("expected a refusal");
  return result.code;
}

const items = (html: string): string[] =>
  [...html.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((match) => match[1]!);

describe("reorder", () => {
  it("moves an element before and after a sibling, leaving the text between them where it is", () => {
    const before = ok(LIST, {
      kind: "reorder",
      selector: "#menu > li:nth-of-type(3)",
      relativeTo: "#menu > li:nth-of-type(1)",
      position: "before"
    });
    expect(items(before)).toEqual(["Cake", "Soup", "Salad"]);
    expect(before).toContain('  <li class="special">Cake</li>\n  <!-- keep -->\n  <li>Soup</li>');

    const after = ok(LIST, {
      kind: "reorder",
      selector: "#menu > li:nth-of-type(1)",
      relativeTo: "#menu > li:nth-of-type(3)",
      position: "after"
    });
    expect(items(after)).toEqual(["Salad", "Cake", "Soup"]);
    expect(after).toContain("<p>Open daily</p>");
  });

  it("moves a block of siblings together, in the order named", () => {
    const html = ok(LIST, {
      kind: "reorder",
      selector: "#menu > li:nth-of-type(1)",
      with: ["#menu > li:nth-of-type(3)"],
      relativeTo: "#menu > li:nth-of-type(2)",
      position: "after"
    });
    expect(items(html)).toEqual(["Salad", "Soup", "Cake"]);
    expect(
      refused(LIST, {
        kind: "reorder",
        selector: "#menu > li:nth-of-type(1)",
        with: ["body > p"],
        relativeTo: "#menu > li:nth-of-type(2)",
        position: "after"
      })
    ).toBe("edit_reorder_unplaceable");
  });

  it("moves an element across a block parent's other children", () => {
    const html = ok(LIST, {
      kind: "reorder",
      selector: "body > p",
      relativeTo: "#menu",
      position: "before"
    });
    expect(html.indexOf("<p>Open daily</p>")).toBeLessThan(html.indexOf('<ul id="menu">'));
  });

  it("keeps edit rules on their elements when positions shift", () => {
    const styled = ok(LIST, {
      kind: "style",
      selector: "#menu > li:nth-of-type(3)",
      props: { color: "#c00" }
    });
    const moved = ok(styled, {
      kind: "reorder",
      selector: "#menu > li:nth-of-type(3)",
      relativeTo: "#menu > li:nth-of-type(1)",
      position: "before"
    });
    // Cake is first now: its rule follows it, and the other items are not styled.
    expect([...readEditRules(moved).keys()]).toEqual(["#menu > li:nth-of-type(1)"]);
    expect(readEditRules(moved).get("#menu > li:nth-of-type(1)")?.get("color")).toBe("#c00");

    const shifted = ok(styled, {
      kind: "reorder",
      selector: "#menu > li:nth-of-type(1)",
      relativeTo: "#menu > li:nth-of-type(3)",
      position: "after"
    });
    // Cake moved up from third to second place.
    expect([...readEditRules(shifted).keys()]).toEqual(["#menu > li:nth-of-type(2)"]);
  });

  it("refuses elements with different parents, itself, an unchanged order and a missing element", () => {
    const base = { kind: "reorder", position: "before" } as const;
    expect(
      refused(LIST, { ...base, selector: "#menu > li:nth-of-type(1)", relativeTo: "body > p" })
    ).toBe("edit_reorder_unplaceable");
    expect(refused(LIST, { ...base, selector: "#menu", relativeTo: "#menu" })).toBe(
      "edit_reorder_unplaceable"
    );
    expect(
      refused(LIST, {
        ...base,
        selector: "#menu > li:nth-of-type(1)",
        relativeTo: "#menu > li:nth-of-type(2)"
      })
    ).toBe("edit_reorder_unplaceable");
    expect(
      refused(LIST, { ...base, selector: "#menu > li:nth-of-type(9)", relativeTo: "#menu" })
    ).toBe("edit_target_missing");
  });

  it("refuses a move the browser would parse differently (an omitted end tag the next sibling no longer closes)", () => {
    const loose = "<!doctype html><html><body><p>one<div>two</div><span>three</span></body></html>";
    expect(
      refused(loose, {
        kind: "reorder",
        selector: "body > div",
        relativeTo: "body > p",
        position: "before"
      })
    ).toBe("edit_reorder_unplaceable");
  });
});

describe("spacing", () => {
  it("writes margin and padding per side and the gap into the edits block", () => {
    const html = ok(LIST, {
      kind: "spacing",
      selector: "body > p",
      margin: { top: "24px", bottom: "-4px" },
      padding: { left: "1.5rem" },
      gap: "12px"
    });
    expect(readEditRules(html).get("body > p")).toEqual(
      new Map([
        ["margin-top", "24px"],
        ["margin-bottom", "-4px"],
        ["padding-left", "1.5rem"],
        ["gap", "12px"]
      ])
    );
  });

  it("takes a side back with an empty value, and a shorthand edit supersedes its sides", () => {
    const sided = ok(LIST, {
      kind: "spacing",
      selector: "body > p",
      margin: { top: "24px", left: "8px" }
    });
    const cleared = ok(sided, { kind: "spacing", selector: "body > p", margin: { top: "" } });
    expect(readEditRules(cleared).get("body > p")).toEqual(new Map([["margin-left", "8px"]]));

    const shorthand = ok(sided, { kind: "style", selector: "body > p", props: { margin: "0" } });
    expect(readEditRules(shorthand).get("body > p")).toEqual(new Map([["margin", "0"]]));
    // A side set after the shorthand is written after it, so it wins.
    const later = ok(shorthand, {
      kind: "spacing",
      selector: "body > p",
      margin: { top: "5px" }
    });
    expect([...readEditRules(later).get("body > p")!.keys()]).toEqual(["margin", "margin-top"]);
  });

  it("refuses what is no length, a negative padding and an element the source does not have", () => {
    for (const bad of ["red", "12", "1e3px", "10px; color: red", "calc(1px + 2px)"]) {
      expect(refused(LIST, { kind: "spacing", selector: "body > p", padding: { top: bad } })).toBe(
        "edit_value_refused"
      );
    }
    expect(refused(LIST, { kind: "spacing", selector: "body > p", padding: { top: "-4px" } })).toBe(
      "edit_value_refused"
    );
    expect(refused(LIST, { kind: "spacing", selector: "body > section", gap: "4px" })).toBe(
      "edit_target_missing"
    );
    expect(refused(LIST, { kind: "spacing", selector: "p{}", gap: "4px" })).toBe(
      "edit_target_missing"
    );
  });
});

describe("resize", () => {
  it("writes width and height, accepts auto and refuses negatives", () => {
    const html = ok(LIST, { kind: "resize", selector: "body > p", width: "320px", height: "auto" });
    expect(readEditRules(html).get("body > p")).toEqual(
      new Map([
        ["width", "320px"],
        ["height", "auto"]
      ])
    );
    expect(refused(LIST, { kind: "resize", selector: "body > p", width: "-3px" })).toBe(
      "edit_value_refused"
    );
  });
});

const CARDS = `<!doctype html><html><head><title>Cards</title></head><body>
<div class="row"><div class="card">A</div><div class="card">B</div><div class="card">C</div></div>
<div class="plain"><div>X</div><div>Y</div></div>
</body></html>`;

const ROW = "body > div:nth-of-type(1)";
const card = (n: number): string => `${ROW} > div:nth-of-type(${n})`;
const flexRow = { display: "flex", direction: "row" };

describe("align", () => {
  it("sets the parent when the selection is every child of a flex container", () => {
    const everyCard = [card(1), card(2), card(3)];
    const cross = ok(CARDS, {
      kind: "align",
      selectors: everyCard,
      axis: "y",
      mode: "center",
      container: flexRow
    });
    expect(readEditRules(cross).get(ROW)).toEqual(new Map([["align-items", "center"]]));
    expect(readEditRules(cross).size).toBe(1);

    const main = ok(CARDS, {
      kind: "align",
      selectors: everyCard,
      axis: "x",
      mode: "end",
      container: flexRow
    });
    expect(readEditRules(main).get(ROW)).toEqual(new Map([["justify-content", "flex-end"]]));

    const spread = ok(CARDS, {
      kind: "align",
      selectors: everyCard,
      axis: "x",
      mode: "distribute",
      container: flexRow
    });
    expect(readEditRules(spread).get(ROW)).toEqual(new Map([["justify-content", "space-between"]]));

    const reversed = ok(CARDS, {
      kind: "align",
      selectors: everyCard,
      axis: "x",
      mode: "start",
      container: { display: "flex", direction: "row-reverse" }
    });
    expect(readEditRules(reversed).get(ROW)).toEqual(new Map([["justify-content", "flex-end"]]));
  });

  it("sets each selected element's own cross-axis alignment for a subset, and a column's axes swap", () => {
    const subset = ok(CARDS, {
      kind: "align",
      selectors: [card(1), card(3)],
      axis: "y",
      mode: "start",
      container: flexRow
    });
    expect([...readEditRules(subset)]).toEqual([
      [card(1), new Map([["align-self", "flex-start"]])],
      [card(3), new Map([["align-self", "flex-start"]])]
    ]);

    const column = ok(CARDS, {
      kind: "align",
      selectors: [card(2)],
      axis: "x",
      mode: "center",
      container: { display: "flex", direction: "column" }
    });
    expect(readEditRules(column).get(card(2))).toEqual(new Map([["align-self", "center"]]));
  });

  it("aligns in a grid on either axis, and the parent's setting takes back the children's own", () => {
    const own = ok(CARDS, {
      kind: "align",
      selectors: [card(1)],
      axis: "x",
      mode: "end",
      container: { display: "grid" }
    });
    expect(readEditRules(own).get(card(1))).toEqual(new Map([["justify-self", "end"]]));
    const whole = ok(own, {
      kind: "align",
      selectors: [card(1), card(2), card(3)],
      axis: "x",
      mode: "center",
      container: { display: "grid" }
    });
    expect(readEditRules(whole).get(ROW)).toEqual(new Map([["justify-items", "center"]]));
    expect(readEditRules(whole).has(card(1))).toBe(false);
  });

  it("refuses a block parent, a main axis for a subset, a cross-axis distribution and mixed parents", () => {
    const plain = (n: number): string => `body > div:nth-of-type(2) > div:nth-of-type(${n})`;
    const align = (
      selectors: string[],
      axis: "x" | "y",
      mode: "start" | "distribute",
      container: { display: string; direction?: string } = flexRow
    ): DesignEdit => ({ kind: "align", selectors, axis, mode, container });
    expect(refused(CARDS, align([plain(1), plain(2)], "x", "start", { display: "block" }))).toBe(
      "edit_align_unplaceable"
    );
    expect(refused(CARDS, align([card(1), card(2)], "x", "start"))).toBe("edit_align_unplaceable");
    expect(refused(CARDS, align([card(1), card(2)], "x", "distribute"))).toBe(
      "edit_align_unplaceable"
    );
    expect(refused(CARDS, align([card(1), card(2), card(3)], "y", "distribute"))).toBe(
      "edit_align_unplaceable"
    );
    expect(refused(CARDS, align([card(1), plain(1)], "y", "start"))).toBe("edit_align_unplaceable");
    expect(refused(CARDS, align(["body > div:nth-of-type(9)"], "y", "start"))).toBe(
      "edit_target_missing"
    );
  });
});
