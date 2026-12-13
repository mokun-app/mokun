import { describe, expect, it } from "vitest";

import {
  decodeDelimitedBytes,
  normalizeDelimitedText,
  stripLeadingCommentLines,
  takeExcelSepDirective
} from "./run-analysis-delimited-text.js";

describe("decodeDelimitedBytes", () => {
  it("strips UTF-8 BOM", () => {
    const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("a,b\n1,2\n", "utf8")]);
    const { text, encoding } = decodeDelimitedBytes(buf);
    expect(encoding).toBe("utf-8-bom");
    expect(text.startsWith("a,b")).toBe(true);
  });

  it("decodes UTF-16LE with BOM", () => {
    const payload = Buffer.from("x,y\n1,2\n", "utf16le");
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), payload]);
    const { text, encoding } = decodeDelimitedBytes(buf);
    expect(encoding).toBe("utf-16le");
    expect(text).toContain("x,y");
  });

  it("falls back to windows-1252 for European bank bytes", () => {
    // "Überweisung" in windows-1252: Ü=0xDC
    const buf = Buffer.from([0xdc, 0x62, 0x65, 0x72, 0x77, 0x65, 0x69, 0x73, 0x75, 0x6e, 0x67]);
    const { text, encoding } = decodeDelimitedBytes(buf);
    expect(encoding).toBe("windows-1252");
    expect(text).toBe("Überweisung");
  });
});

describe("decodeDelimitedBytes — legacy charsets in any script", () => {
  const cases: Array<[string, string, string]> = [
    [
      "shift_jis",
      "93fa95742c8ee688f890e62c956996da2c909497ca0a323032352f30312c8a948eae89ef8ed08e5293638fa48e962c8e9696b1977095698169837b815b838b83798393816a2c330a",
      "株式会社山田商事"
    ],
    [
      "gb18030",
      "c8d5c6da2cbfcdbba72cb2fac6b72ccafdc1bf0a323032352d30312cb1b1bea9bbaad0c5bfc6bcbcd3d0cfdeb9abcbbe2cb0ecb9abd3c3c6b7a3a8d4b2d6e9b1caa3a92c330a",
      "北京华信科技有限公司"
    ],
    [
      "euc-kr",
      "b3afc2a52cb0c5b7a1c3b32cc7b0b8f12cbcf6b7ae0a323032352d30312cbcadbfefbbf3bbe720c1d6bdc4c8b8bbe72cbbe7b9abbfebc7b028babcc6e6292c330a",
      "서울상사 주식회사"
    ],
    [
      "windows-1251",
      "c4e0f2e03bcaebe8e5edf23bd2eee2e0f03bd1f3ecece00a30312e31302e323032353bcecece20d0eeece0f8eae03bcae0edf6f2eee2e0f0fb2028f0f3f7eae8293b313230300a30322e31302e323032353bcecece20c2e0f1e8ebb8ea3bc1f3ece0e3e020e4ebff20eff0e8edf2e5f0e03b3830300a",
      "ООО Ромашка"
    ]
  ];

  for (const [encoding, hex, expected] of cases) {
    it(`reads ${encoding} exports instead of windows-1252 mojibake`, () => {
      const decoded = decodeDelimitedBytes(Buffer.from(hex, "hex"));
      expect(decoded.encoding).toBe(encoding);
      expect(decoded.text).toContain(expected);
    });
  }
});

describe("takeExcelSepDirective", () => {
  it("honors SEP=; and drops the control line", () => {
    const { text, forcedDelimiter } = takeExcelSepDirective("SEP=;\na;b\n1;2\n");
    expect(forcedDelimiter).toBe(";");
    expect(text).toBe("a;b\n1;2\n");
  });

  it("is case-insensitive", () => {
    expect(takeExcelSepDirective("sep=,\nx,y\n").forcedDelimiter).toBe(",");
  });
});

describe("stripLeadingCommentLines", () => {
  it("drops leading # and // comments", () => {
    const text = stripLeadingCommentLines("# meta\n// note\n\na,b\n1,2\n");
    expect(text.startsWith("a,b")).toBe(true);
  });
});

describe("normalizeDelimitedText", () => {
  it("chains BOM + SEP + comments", () => {
    const { text, forcedDelimiter } = normalizeDelimitedText(
      "\uFEFFSEP=|\n# ignore\nname|amt\nAda|3\n"
    );
    expect(forcedDelimiter).toBe("|");
    expect(text).toBe("name|amt\nAda|3\n");
  });
});
