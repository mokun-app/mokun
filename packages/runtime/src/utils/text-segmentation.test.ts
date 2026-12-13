import { describe, expect, it } from "vitest";
import {
  ellipsizeToWidth,
  endsSentence,
  fitUnits,
  graphemeClusters,
  lineBreakUnits,
  unicodeSlug,
  wrapLines,
  foldForMatch,
  rawIndexAtFolded,
  graphemeCutIndex,
  glyphWidthUnits,
  isSearchableWord,
  latinEquivalentCutIndex,
  latinEquivalentLength,
  lexicalOverlap,
  lexicalWordSet,
  isUnspacedScriptWord,
  searchTerms,
  segmentWords,
  splitSentences,
  wordSetOverlap,
  foldForMatchWithMap
} from "./text-segmentation.js";

describe("text-segmentation", () => {
  it("splits unspaced scripts into words", () => {
    expect(segmentWords("ユーザーは認証フローにOAuthを使う")).toEqual(
      expect.arrayContaining(["認証", "フロー", "OAuth"])
    );
    expect(segmentWords("用户喜欢使用深色模式")).toEqual(expect.arrayContaining(["深色", "模式"]));
    expect(segmentWords("Le bouton ne fonctionne plus.")).toEqual([
      "Le",
      "bouton",
      "ne",
      "fonctionne",
      "plus"
    ]);
  });

  it("classifies by script, not by language", () => {
    expect(isUnspacedScriptWord("認証")).toBe(true);
    expect(isUnspacedScriptWord("ภาษา")).toBe(true);
    expect(isUnspacedScriptWord("로그인")).toBe(false);
    expect(isUnspacedScriptWord("fonctionne")).toBe(false);
  });

  it("keeps two-character CJK words and drops particles and short Latin words", () => {
    expect(isSearchableWord("認証")).toBe(true);
    expect(isSearchableWord("は")).toBe(false);
    expect(isSearchableWord("ne")).toBe(false);
    expect(isSearchableWord("plus")).toBe(true);
  });

  it("lower-cases, de-duplicates and caps search terms", () => {
    expect(searchTerms("Auth auth AUTH flow", 5)).toEqual(["auth", "flow"]);
    expect(searchTerms("認証フローの認証", 5)).toEqual(["認証", "フロー"]);
    expect(searchTerms("one two three four", 2)).toEqual(["one", "two"]);
  });

  it("measures word overlap per word in unspaced scripts", () => {
    expect(lexicalOverlap("用户喜欢深色模式", "用户喜欢深色主题")).toBeGreaterThan(0.4);
    expect(lexicalOverlap("用户喜欢深色模式", "项目使用 pnpm")).toBe(0);
    expect(lexicalOverlap("Uses vite.", "uses vite")).toBe(1);
    expect(lexicalOverlap("", "anything")).toBe(0);
  });

  it("compares prebuilt word sets exactly like lexicalOverlap on the strings", () => {
    const texts = [
      "Always use camelCase for variables and functions.",
      "ALWAYS use camelcase for variables!",
      "Wir nutzen Postgres für die Benutzerverwaltung und Übersetzungen",
      "Wir nutzen Postgres für die Benutzerverwaltung, nicht MySQL",
      "ユーザーは認証フローにOAuthを使う",
      "ユーザーは認証フローにSAMLを使う",
      "用户喜欢深色模式",
      "Deploy 🚀 on Friday 🚀 is banned 🙅",
      "deploy on friday is banned",
      "",
      "   ...   "
    ];
    for (const a of texts) {
      for (const b of texts) {
        const sa = new Set(segmentWords(a.toLowerCase()));
        const sb = new Set(segmentWords(b.toLowerCase()));
        const shared = [...sa].filter((word) => sb.has(word)).length;
        const expected = sa.size === 0 || sb.size === 0 ? 0 : shared / (sa.size + sb.size - shared);
        expect(wordSetOverlap(lexicalWordSet(a), lexicalWordSet(b))).toBe(expected);
        expect(lexicalOverlap(a, b)).toBe(expected);
      }
    }
  });

  it("scores prebuilt word sets by hand-checked Jaccard values", () => {
    const camel = lexicalWordSet("Always use camelCase for variables and functions");
    const longer = lexicalWordSet("Always use camelCase for variables and functions in code");
    expect(camel.size).toBe(7);
    expect(wordSetOverlap(camel, longer)).toBeCloseTo(7 / 9, 12);
    expect(wordSetOverlap(longer, camel)).toBe(wordSetOverlap(camel, longer));
    expect(wordSetOverlap(camel, camel)).toBe(1);
    expect(wordSetOverlap(camel, lexicalWordSet(""))).toBe(0);
  });

  it("weighs characters by their token cost per script", () => {
    expect(latinEquivalentLength("hello")).toBe(5);
    expect(latinEquivalentLength("認証方式")).toBe(12);
    expect(latinEquivalentLength("ภาษา")).toBe(8);
    expect(latinEquivalentLength("сервер")).toBe(8);
  });

  it("cuts by token cost on a grapheme boundary in any script", () => {
    expect(latinEquivalentCutIndex("hello world", 5)).toBe(5);
    expect(latinEquivalentCutIndex("認証方式", 7)).toBe(2);
    expect(latinEquivalentCutIndex("short", 99)).toBe(5);
    // Arabic letter + vowel mark costs 2.25 per grapheme: the cut follows the
    // unrounded running cost, not per-grapheme rounding.
    const voweled = "\u0628\u064E".repeat(8);
    const cut = latinEquivalentCutIndex(voweled, 9);
    expect(latinEquivalentLength(voweled.slice(0, cut))).toBeLessThanOrEqual(9);
    expect(cut).toBe(8);
    const family = "👨‍👩‍👧";
    // A ZWJ family costs 5; a budget of 7 keeps the first whole, never half of the second.
    expect(latinEquivalentCutIndex(`${family}${family}`, 7)).toBe(family.length);
  });
});

describe("glyphWidthUnits", () => {
  it("counts wide East Asian glyphs double and combining marks as nothing", () => {
    expect(glyphWidthUnits("Roadmap")).toBe(7);
    expect(glyphWidthUnits("ロードマップ")).toBe(12);
    expect(glyphWidthUnits("로드맵")).toBe(6);
    expect(glyphWidthUnits("नमस्ते")).toBe(4);
    expect(glyphWidthUnits("Café")).toBe(4);
    expect(glyphWidthUnits("Café".normalize("NFD"))).toBe(4);
  });
});

describe("sentences", () => {
  it("splits on the sentence marks of every script", () => {
    expect(splitSentences("First one. Second one! Third?")).toEqual([
      "First one.",
      "Second one!",
      "Third?"
    ]);
    expect(splitSentences("ログインできません。再起動しても同じです！どうすれば？")).toEqual([
      "ログインできません。",
      "再起動しても同じです！",
      "どうすれば？"
    ]);
    expect(splitSentences("هل يعمل؟ نعم.")).toEqual(["هل يعمل؟", "نعم."]);
  });

  it("knows when text ends a sentence", () => {
    expect(endsSentence("Done.")).toBe(true);
    expect(endsSentence("完了しました。")).toBe(true);
    expect(endsSentence("कार्य पूरा हुआ।")).toBe(true);
    expect(endsSentence("no stop")).toBe(false);
  });
});

describe("graphemeCutIndex", () => {
  it("never splits a surrogate pair or a letter from its marks", () => {
    expect(graphemeCutIndex("ab😀cd", 3)).toBe(2);
    expect(graphemeCutIndex("नमस्ते", 3)).toBe(2);
    expect(graphemeCutIndex("plain", 3)).toBe(3);
    expect(graphemeCutIndex("short", 10)).toBe(5);
  });
});

describe("foldForMatch", () => {
  it("folds case, Latin accents and compatibility forms, keeps other scripts' marks", () => {
    expect(foldForMatch("Café Größe")).toBe("cafe grosse");
    expect(foldForMatch("ＡＢＣ ﬁle")).toBe("abc file");
    expect(foldForMatch("नमस्ते")).toBe("नमस्ते");
  });

  it("folds case fully: ß, ẞ, ligatures, Greek accents and final sigma", () => {
    expect(foldForMatch("Schließen")).toBe(foldForMatch("SCHLIESSEN"));
    expect(foldForMatch("GROẞE")).toBe("grosse");
    expect(foldForMatch("ﬁle")).toBe("file");
    expect(foldForMatch("ΟΔΟΣ")).toBe(foldForMatch("οδός"));
    expect(foldForMatch("ΣΟΣ")).toBe("σοσ");
  });

  it("keeps the dotted and dotless i locale-independent", () => {
    expect(foldForMatch("I")).toBe("i");
    expect(foldForMatch("İstanbul")).toBe("istanbul");
  });

  it("keeps Cyrillic letters with their marks intact", () => {
    expect(foldForMatch("Йод")).toBe("йод");
  });
});

describe("rawIndexAtFolded", () => {
  it("maps an offset of the folded text back into the original", () => {
    const raw = "Straße ﬁnden Größe";
    const folded = foldForMatch(raw);
    const hit = folded.indexOf("grosse");
    expect(raw.slice(rawIndexAtFolded(raw, hit))).toBe("Größe");
    expect(rawIndexAtFolded(raw, 0)).toBe(0);
    expect(rawIndexAtFolded(raw, folded.length + 5)).toBe(raw.length);
  });
});

describe("foldForMatchWithMap", () => {
  it("maps every folded index back to the grapheme it came from", () => {
    const { folded, rawAt } = foldForMatchWithMap("Maß Bier");
    expect(folded).toBe(foldForMatch("Maß Bier"));
    expect(folded.indexOf("bier")).toBe(5);
    expect(rawAt[folded.indexOf("bier")]).toBe("Maß ".length);
    expect(rawAt[3]).toBe(2);
    expect(rawAt[folded.length]).toBe("Maß Bier".length);
  });

  it("is the identity map when folding keeps the length", () => {
    const { folded, rawAt } = foldForMatchWithMap("Plain");
    expect(folded).toBe("plain");
    expect([...rawAt]).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("line wrapping in any script", () => {
  const measure = (text: string): number => [...text].length;

  it("breaks unspaced and spaced scripts into lines that fit", () => {
    for (const text of [
      "東京は日本の首都です。人口は多いです。",
      "Москва большой город России",
      "مدينة كبيرة جدا في العالم العربي"
    ]) {
      const lines = wrapLines(text, 8, measure);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(8);
      expect(lines.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    }
  });

  it("keeps closing punctuation with the word before it", () => {
    expect(lineBreakUnits("日本語、中国語。")).toEqual(expect.arrayContaining(["日本語、"]));
    expect(lineBreakUnits("a  b")).toEqual(["a", "  ", "b"]);
  });

  it("cuts a piece wider than the line between graphemes", () => {
    const family = "👨‍👩‍👧";
    const fitted = fitUnits(
      [`${family}${family}${family}`],
      1,
      (text) => graphemeClusters(text).length
    );
    expect(fitted).toEqual([family, family, family]);
  });

  it("ellipsizes the last kept line to the width, never inside a grapheme", () => {
    expect(ellipsizeToWidth("東京は日本の首都", 4, measure)).toBe("東京は…");
    expect(
      ellipsizeToWidth("e\u0301e\u0301e\u0301e\u0301", 3, (t) => graphemeClusters(t).length)
    ).toBe("e\u0301e\u0301…");
  });
});

describe("unicodeSlug", () => {
  it("keeps letters and digits of every script", () => {
    expect(unicodeSlug("Brand Plan 2026!", "board")).toBe("brand-plan-2026");
    expect(unicodeSlug("東京 計画", "board")).toBe("東京-計画");
    expect(unicodeSlug("Планы на Год", "board")).toBe("планы-на-год");
    expect(unicodeSlug("خطة العمل", "board")).toBe("خطة-العمل");
    expect(unicodeSlug("Größe/Übung", "board")).toBe("größe-übung");
  });

  it("falls back to a stable hash when nothing remains, so names do not collide", () => {
    const a = unicodeSlug("???", "board");
    const b = unicodeSlug("!!!", "board");
    expect(a).toMatch(/^board-[0-9a-f]{8}$/);
    expect(a).toBe(unicodeSlug("???", "board"));
    expect(a).not.toBe(b);
    expect(unicodeSlug("  ", "board")).toBe("board");
  });

  it("cuts at the budget between graphemes and leaves no file-system-unsafe character", () => {
    const slug = unicodeSlug("日".repeat(100), "board", 10);
    expect(slug).toBe("日".repeat(10));
    expect(unicodeSlug('a/b\\c:d*e?"f<g>h|i', "x")).toBe("a-b-c-d-e-f-g-h-i");
  });
});
