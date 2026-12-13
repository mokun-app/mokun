import { describe, expect, it } from "vitest";
import {
  fieldScore,
  foldQuery,
  mergeNodes,
  parseAriaTree,
  rankNodes
} from "./browser-pane-find-rank.js";

const TREE = `- generic [active] [ref=e1]:
  - heading "Übersicht" [level=1] [ref=e2]
  - button "x" [ref=e3]
  - button [ref=e4]:
    - img "Warenkorb öffnen" [ref=e5]
  - text: Prénom complet
  - textbox "Prénom complet" [ref=e6]: Élodie
  - textbox "検索" [ref=e7]
  - button "カートに追加" [ref=e8]
  - link "Zur Kasse" [ref=e9] [cursor=pointer]:
    - /url: "#checkout"
  - list [ref=e10]:
    - listitem [ref=e11]: Erster Eintrag
  - combobox "Sprache" [ref=e12]:
    - option "Deutsch" [selected]
    - option "日本語"
  - iframe [ref=e13]:
    - button "Im Rahmen" [ref=f1e2]
  - paragraph [ref=e14]: Der Warenkorb ist leer
  - button "Konto erstellen" [ref=e15]
  - button "Warenkorb öffnen" [ref=e16]`;

const nodes = parseAriaTree(TREE);
const refsOf = (text: string, extra: object = {}, limit = 10) =>
  rankNodes(nodes, { text, ...extra }, limit).matches.map((match) => match.ref);

describe("parseAriaTree", () => {
  it("keeps the nodes with a ref and lends ref-less text to the nearest ancestor", () => {
    const byRef = new Map(nodes.map((node) => [node.ref, node]));
    expect(byRef.get("e6")).toMatchObject({
      role: "textbox",
      name: "Prénom complet",
      text: "Élodie"
    });
    expect(byRef.get("e12")?.text).toContain("日本語");
    expect(byRef.get("e1")?.text).toContain("Prénom complet");
    expect(byRef.get("e9")?.attrs).toEqual(["#checkout"]);
    expect(byRef.get("f1e2")?.parent).toBe(byRef.get("e13")?.index);
    expect(nodes.some((node) => node.role === "option")).toBe(false);
  });

  it("reads quoted names with escapes", () => {
    const [node] = parseAriaTree('- button "Say \\"hi\\"" [ref=e1]');
    expect(node?.name).toBe('Say "hi"');
  });
});

describe("rankNodes", () => {
  it("matches Japanese, German and accented French labels without a language table", () => {
    expect(refsOf("カート")).toEqual(["e8"]);
    expect(refsOf("検索")).toEqual(["e7"]);
    expect(refsOf("kasse")).toEqual(["e9"]);
    expect(refsOf("prenom")[0]).toBe("e6");
    expect(refsOf("PRÉNOM COMPLET")[0]).toBe("e6");
    expect(refsOf("ＫＯＮＴＯ")).toEqual(["e15"]);
  });

  it("folds case fully: ß ↔ ss, ligatures, Greek accents and final sigma", () => {
    const folding = parseAriaTree(`- button "Schließen" [ref=e1]
- link "Straße" [ref=e2]
- button "ﬁle öffnen" [ref=e3]
- link "οδός" [ref=e4]`);
    const find = (text: string) =>
      rankNodes(folding, { text }, 10).matches.map((match) => match.ref);
    expect(find("schliessen")).toEqual(["e1"]);
    expect(find("SCHLIESSEN")).toEqual(["e1"]);
    expect(find("Schließen")).toEqual(["e1"]);
    expect(find("strasse")).toEqual(["e2"]);
    expect(find("STRAẞE")).toEqual(["e2"]);
    expect(find("file")).toEqual(["e3"]);
    expect(find("ﬁle")).toEqual(["e3"]);
    expect(find("ΟΔΟΣ")).toEqual(["e4"]);
    expect(find("οδός")).toEqual(["e4"]);
  });

  it("finds a value, a link target and the options inside a select", () => {
    expect(refsOf("elodie")).toContain("e6");
    expect(refsOf("checkout")).toEqual(["e9"]);
    expect(refsOf("日本語")).toContain("e12");
  });

  it("names the link target that produced a match, and only then", () => {
    const tree = parseAriaTree(`- link [ref=e1]:
  - /url: /admin/auth-logs
- link "Logs" [ref=e2]:
  - /url: /logs`);
    const { matches } = rankNodes(tree, { text: "auth-logs" }, 5);
    expect(matches[0]).toEqual({
      ref: "e1",
      role: "link",
      name: "",
      matchedAttr: "/admin/auth-logs"
    });
    const byName = rankNodes(tree, { text: "Logs" }, 5).matches.find((m) => m.ref === "e2");
    expect(byName).toEqual({ ref: "e2", role: "link", name: "Logs" });
  });

  it("ranks an exact name over a longer text that contains it and addressable over passive", () => {
    const ranked = refsOf("Warenkorb öffnen");
    expect(ranked[0]).toBe("e16");
    expect(ranked.indexOf("e16")).toBeLessThan(ranked.indexOf("e14"));
    const partial = refsOf("Warenkorb");
    expect(partial.indexOf("e16")).toBeLessThan(partial.indexOf("e14"));
  });

  it("drops a child that only repeats its addressable parent's name", () => {
    const tree = parseAriaTree(`- button "Warenkorb öffnen" [ref=e1]:
  - img "Warenkorb öffnen" [ref=e2]`);
    expect(rankNodes(tree, { text: "Warenkorb" }, 5).matches.map((m) => m.ref)).toEqual(["e1"]);
  });

  it("counts a query that covers enough of its words, in any script", () => {
    expect(refsOf("Konto anlegen erstellen")).toContain("e15");
    expect(refsOf("カートに 追加")).toContain("e8");
    expect(refsOf("zzz qqq")).toEqual([]);
  });

  it("narrows by role and by a partial name, and lists by role alone", () => {
    expect(refsOf("Warenkorb", { role: "paragraph" })).toEqual(["e14"]);
    expect(refsOf("Warenkorb", { role: "BUTTON" })).toEqual(["e16"]);
    expect(refsOf("", { role: "link" })).toEqual(["e9"]);
    expect(rankNodes(nodes, { name: "konto" }, 5).matches.map((m) => m.ref)).toEqual(["e15"]);
    expect(refsOf("Warenkorb", { name: "öffnen" })).toEqual(["e16", "e5"]);
  });

  it("reports truncation and keeps page order among equals", () => {
    const buttons = rankNodes(nodes, { role: "button" }, 2);
    expect(buttons.matches.map((m) => m.ref)).toEqual(["e3", "e4"]);
    expect(buttons.truncated).toBe(true);
    expect(rankNodes(nodes, { role: "link" }, 2).truncated).toBe(false);
  });

  it("returns the text only when it differs from the name", () => {
    const [box] = rankNodes(nodes, { text: "Élodie" }, 1).matches;
    expect(box).toEqual({ ref: "e6", role: "textbox", name: "Prénom complet", text: "Élodie" });
    const [button] = rankNodes(nodes, { text: "Konto" }, 1).matches;
    expect(button).toEqual({ ref: "e15", role: "button", name: "Konto erstellen" });
  });
});

describe("fieldScore and mergeNodes", () => {
  it("scores equal above contained above word coverage above nothing", () => {
    const query = foldQuery("Cart");
    const scores = ["cart", "Shopping cart", "Cart and Co"].map((field) =>
      fieldScore(field, query)
    );
    expect(scores[0]).toBe(1);
    expect(scores[1]!).toBeGreaterThan(0.6);
    expect(fieldScore("Nothing", query)).toBe(0);
  });

  it("merges trees by ref and renumbers", () => {
    const first = parseAriaTree('- list [ref=e1]:\n  - button "A" [ref=e2]');
    const second = parseAriaTree('- button "A" [ref=e2]\n- button "B" [ref=e3]');
    const merged = mergeNodes([first, second]);
    expect(merged.map((n) => [n.ref, n.index, n.parent])).toEqual([
      ["e1", 0, -1],
      ["e2", 1, 0],
      ["e3", 2, -1]
    ]);
  });
});
