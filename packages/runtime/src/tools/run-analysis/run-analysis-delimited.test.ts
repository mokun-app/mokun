import { describe, expect, it } from "vitest";

import {
  findDelimitedHeaderIndex,
  looksLikeHeaderlessDataRow,
  parseDelimitedAuto,
  sniffDelimitedDelimiter,
  splitDelimitedLines,
  uniquifyColumnNames
} from "./run-analysis-delimited.js";

describe("parseDelimitedAuto with an explicit delimiter", () => {
  it("parses headers, quoted cells, and embedded delimiters", () => {
    const { rows, columns } = parseDelimitedAuto(
      'name,amount,note\n"Sato, Yuki",1200,"said ""hi"""\nTanaka,800,ok\n',
      { delimiter: "," }
    );
    expect(columns).toEqual(["name", "amount", "note"]);
    expect(rows).toEqual([
      { name: "Sato, Yuki", amount: "1200", note: 'said "hi"' },
      { name: "Tanaka", amount: "800", note: "ok" }
    ]);
  });

  it("handles CRLF and empty trailing lines", () => {
    const { rows } = parseDelimitedAuto("a,b\r\n1,2\r\n\r\n", { delimiter: "," });
    expect(rows).toEqual([{ a: "1", b: "2" }]);
  });

  it("keeps multiline quoted fields as one cell", () => {
    const { rows } = parseDelimitedAuto('a,b\n"line1\nline2",3\n', { delimiter: "," });
    expect(rows).toEqual([{ a: "line1\nline2", b: "3" }]);
  });
});

describe("sniffDelimitedDelimiter", () => {
  it("prefers semicolon for DE-locale bank-style exports", () => {
    const text = [
      "Umsatzanzeige;Datei erstellt am: 03.09.2026",
      "IBAN;DE00",
      "",
      "Buchung;Betrag;Währung",
      "01.01.2026;-10,00;EUR",
      "02.01.2026;20,00;EUR"
    ].join("\n");
    expect(sniffDelimitedDelimiter(text)).toBe(";");
  });

  it("keeps comma for ordinary CSV", () => {
    expect(sniffDelimitedDelimiter("a,b\n1,2\n3,4\n")).toBe(",");
  });

  it("detects pipe-delimited tables", () => {
    expect(sniffDelimitedDelimiter("a|b|c\n1|2|3\n4|5|6\n")).toBe("|");
  });

  it("does not mistake DE decimal commas for the delimiter", () => {
    const text = [
      "Buchung;Betrag;Währung",
      "01.01.2026;-10,00;EUR",
      "02.01.2026;1.234,56;EUR",
      "03.01.2026;20,00;EUR"
    ].join("\n");
    expect(sniffDelimitedDelimiter(text)).toBe(";");
  });

  it("detects tab-delimited tables", () => {
    expect(sniffDelimitedDelimiter("a\tb\tc\n1\t2\t3\n")).toBe("\t");
  });
});

describe("findDelimitedHeaderIndex", () => {
  it("skips metadata preamble before a stable-width table", () => {
    const text = [
      "Umsatzanzeige;Datei erstellt am: 03.09.2026",
      "IBAN;DE00",
      "Kontoname;Girokonto",
      "Hinweis;nur gebuchte Umsätze",
      "Buchung;Betrag;Währung",
      "01.01.2026;-10,00;EUR",
      "02.01.2026;20,00;EUR",
      "03.01.2026;5,00;EUR"
    ].join("\n");
    const lines = splitDelimitedLines(text, ";");
    expect(findDelimitedHeaderIndex(lines)).toBe(4);
  });

  it("prefers the longer 2-col data block after a short 2-col preamble", () => {
    const lines = splitDelimitedLines(
      ["Buchung;Betrag", "01.01;-10", "02.01;20", "03.01;5"].join("\n"),
      ";"
    );
    expect(findDelimitedHeaderIndex(lines)).toBe(0);
  });
});

describe("parseDelimitedAuto", () => {
  it("loads semicolon bank CSV with preamble into usable rows", () => {
    const text = [
      "Umsatzanzeige;Datei erstellt am: 03.09.2026 21:14",
      "IBAN;DE00 0000 0000 0000 0000 00",
      "Kontoname;Girokonto",
      "Saldo;338,52;EUR",
      "",
      "Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung",
      "03.09.2026;03.09.2026;PayPal;Lastschrift;Foo;100,00;EUR;-10,00;EUR",
      "02.09.2026;02.09.2026;ALDI;Lastschrift;Bar;110,00;EUR;-18,27;EUR"
    ].join("\n");
    const parsed = parseDelimitedAuto(text);
    expect(parsed.delimiter).toBe(";");
    expect(parsed.columns[0]).toBe("Buchung");
    expect(parsed.columns).toContain("Betrag");
    expect(parsed.columns.filter((c) => c.startsWith("Währung")).length).toBe(2);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.Betrag).toBe("-10,00");
    expect(parsed.rows[0]?.["Auftraggeber/Empfänger"]).toBe("PayPal");
  });

  it("picks the blank-separated table block when preamble is also 2-col", () => {
    const text = [
      "IBAN;DE00",
      "Bank;ING",
      "",
      "Buchung;Betrag",
      "01.01;-10",
      "02.01;20",
      "03.01;5"
    ].join("\n");
    const parsed = parseDelimitedAuto(text);
    expect(parsed.columns).toEqual(["Buchung", "Betrag"]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]?.Betrag).toBe("-10");
  });

  it("still works for first-line comma CSV", () => {
    const parsed = parseDelimitedAuto("region,amount\nKanto,1200\nKansai,800\n");
    expect(parsed.delimiter).toBe(",");
    expect(parsed.headerIndex).toBe(0);
    expect(parsed.rows).toEqual([
      { region: "Kanto", amount: "1200" },
      { region: "Kansai", amount: "800" }
    ]);
  });

  it("honors Excel SEP=; directive even when commas appear in cells", () => {
    const parsed = parseDelimitedAuto('SEP=;\nname;note\n"Ada, Inc.";ok\n');
    expect(parsed.delimiter).toBe(";");
    expect(parsed.rows[0]).toEqual({ name: "Ada, Inc.", note: "ok" });
  });

  it("skips leading comment lines", () => {
    const parsed = parseDelimitedAuto("# exported\n// v2\na,b\n1,2\n");
    expect(parsed.columns).toEqual(["a", "b"]);
    expect(parsed.rows).toEqual([{ a: "1", b: "2" }]);
  });

  it("synthesizes columns for headerless numeric CSV", () => {
    const parsed = parseDelimitedAuto("1,2,3\n4,5,6\n7,8,9\n");
    expect(parsed.columns).toEqual(["col1", "col2", "col3"]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toEqual({ col1: "1", col2: "2", col3: "3" });
  });

  it("parses pipe tables", () => {
    const parsed = parseDelimitedAuto("city|pop\nBerlin|3.7\n");
    expect(parsed.delimiter).toBe("|");
    expect(parsed.rows[0]).toEqual({ city: "Berlin", pop: "3.7" });
  });
});

describe("looksLikeHeaderlessDataRow", () => {
  it("detects numeric rows including DE decimals", () => {
    expect(looksLikeHeaderlessDataRow(["1.234,56", "-2", "3"])).toBe(true);
    expect(looksLikeHeaderlessDataRow(["name", "1"])).toBe(false);
  });
});

describe("uniquifyColumnNames", () => {
  it("suffixes duplicate headers", () => {
    expect(uniquifyColumnNames(["Währung", "Betrag", "Währung"])).toEqual([
      "Währung",
      "Betrag",
      "Währung_2"
    ]);
  });
});
