import { describe, expect, it } from "vitest";
import { markdownToPlainText } from "./markdown-plain-text.js";

describe("markdownToPlainText", () => {
  it("projects a German mail the model wrote in markdown", () => {
    const source = [
      "## Angebot Wartungsvertrag",
      "",
      "Sehr geehrte Frau Beispiel,",
      "",
      "anbei die **drei Eckpunkte** unseres Angebots:",
      "",
      "* __Laufzeit__: 24 Monate",
      "+ Preis: *monatlich* 480 €",
      "- Reaktionszeit: ~~48~~ 24 Stunden",
      "",
      "Details unter [unserer Preisliste](https://example.com/preise) oder <https://example.com/kontakt>.  ",
      "Mit freundlichen Grüßen",
      "Max Muster"
    ].join("\n");
    expect(markdownToPlainText(source)).toBe(
      [
        "Angebot Wartungsvertrag",
        "",
        "Sehr geehrte Frau Beispiel,",
        "",
        "anbei die drei Eckpunkte unseres Angebots:",
        "",
        "- Laufzeit: 24 Monate",
        "- Preis: monatlich 480 €",
        "- Reaktionszeit: 48 24 Stunden",
        "",
        "Details unter unserer Preisliste (https://example.com/preise) oder https://example.com/kontakt.",
        "Mit freundlichen Grüßen",
        "Max Muster"
      ].join("\n")
    );
  });

  it("projects an English mail with nesting, ordered lists, quotes and images", () => {
    const source = [
      "# Release notes",
      "1. **Fixed** the `retry` loop",
      "   * nested _item_ with [docs](https://example.org/docs)",
      "2. See ![diagram](https://example.org/d.png)",
      "> quoted *text*",
      "[https://example.org](https://example.org)"
    ].join("\n");
    expect(markdownToPlainText(source)).toBe(
      [
        "Release notes",
        "1. Fixed the retry loop",
        "   - nested item with docs (https://example.org/docs)",
        "2. See diagram (https://example.org/d.png)",
        "> quoted text",
        "https://example.org"
      ].join("\n")
    );
  });

  it("works for Japanese and Russian text without spaces or Latin words", () => {
    expect(
      markdownToPlainText(
        "### 件名\n\nお世話になっております。**重要**な点は以下です。\n- 納期は*来週*です"
      )
    ).toBe("件名\n\nお世話になっております。重要な点は以下です。\n- 納期は来週です");
    expect(markdownToPlainText("Здравствуйте! **Срок** — _пять дней_.")).toBe(
      "Здравствуйте! Срок — пять дней."
    );
  });

  it("keeps code content verbatim and drops only the fence lines", () => {
    const source = [
      "Run:",
      "```bash",
      "echo **not bold** > out_file_name.txt",
      "* item_like_line",
      "```",
      "~~~",
      "a_b_c",
      "~~~"
    ].join("\n");
    expect(markdownToPlainText(source)).toBe(
      "Run:\necho **not bold** > out_file_name.txt\n* item_like_line\na_b_c"
    );
  });

  it("does not treat a shorter or labelled fence as the closer", () => {
    expect(markdownToPlainText("````\n```js\n**x**\n````\n**y**")).toBe("```js\n**x**\ny");
  });

  it("leaves intra-word underscores and asterisks, arithmetic and globs alone", () => {
    const source =
      "Datei snake_case_name.ts und __init__py, 2*3*4 = 24, 2 * 3 * 4, *.ts und *.js, a_b";
    expect(markdownToPlainText(source)).toBe(source);
  });

  it("keeps urls with underscores and asterisks intact", () => {
    const source = "Siehe [Doku](https://example.com/a/_b_/c) und https://example.com/x_y_/z*.";
    expect(markdownToPlainText(source)).toBe(
      "Siehe Doku (https://example.com/a/_b_/c) und https://example.com/x_y_/z*."
    );
  });

  it("resolves backslash escapes and inline code containing markers", () => {
    expect(markdownToPlainText("Preis \\*netto\\* und `**roh**` sowie \\# kein Titel")).toBe(
      "Preis *netto* und **roh** sowie # kein Titel"
    );
  });

  it("removes setext underlines but keeps rules and tables", () => {
    expect(
      markdownToPlainText(
        "Titel\n=====\n\nUntertitel\n--\n\n---\n\n| a | b |\n|---|---|\n| **1** | 2 |"
      )
    ).toBe("Titel\n\nUntertitel\n\n---\n\n| a | b |\n|---|---|\n| **1** | 2 |");
  });

  it("keeps hashtags, unmatched markers and plain text untouched", () => {
    const source = "#hashtag und 5 * 3, **offen und _ einzeln\nZeile mit Umlauten: äöü";
    expect(markdownToPlainText(source)).toBe(source);
  });

  it("turns two trailing spaces into a plain newline and normalizes CRLF", () => {
    expect(markdownToPlainText("eins  \r\nzwei\r\ndrei")).toBe("eins\nzwei\ndrei");
  });

  it("nests emphasis and keeps bold-italic text", () => {
    expect(markdownToPlainText("***wichtig*** und **fett _und kursiv_**")).toBe(
      "wichtig und fett und kursiv"
    );
  });

  it("ignores private-use sentinels in the input", () => {
    expect(markdownToPlainText("a0 `x`")).toBe("a0 x");
  });
});
