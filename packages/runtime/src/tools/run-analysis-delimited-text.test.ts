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

describe("decodeDelimitedBytes — a multi-byte guess needs the bytes to carry it", () => {
  const latin1 = (text: string) => Buffer.from(text, "latin1");

  it.each([
    ["one umlaut in a long ASCII text", `${"x".repeat(5000)}f\u00fcr${"y".repeat(5000)}`],
    [
      "umlauts inside words",
      "M\u00fcller f\u00e4hrt \u00fcber K\u00f6ln nach Z\u00fcrich und gr\u00fc\u00dft J\u00f6rg.\n"
    ],
    [
      "umlauts beside sharp s",
      "Stra\u00dfenbahn\u00fcberf\u00fchrung, Fu\u00dfg\u00e4nger\u00fcbergang, Gr\u00f6\u00dfenma\u00dfst\u00e4be\n"
    ]
  ])("reads %s as windows-1252", (_name, text) => {
    expect(decodeDelimitedBytes(latin1(text))).toEqual({ text, encoding: "windows-1252" });
  });

  it("leaves bytes that are valid UTF-8 alone", () => {
    const bytes = latin1("CAF\u00c9\u00a0NOIR\n");
    expect(decodeDelimitedBytes(bytes)).toEqual({
      text: bytes.toString("utf8"),
      encoding: "utf-8"
    });
  });

  it.each([
    [
      "big5",
      "a4b5a4d1a4d1aef0abdca66ea141a7daadcca440b05fa568a4bdb6e9b4b2a842a1430ab9cfaed1c05daabab773aed1a477b867bee3b27aa7b9b2a6a1430a",
      "今天天氣很好"
    ],
    [
      "shift_jis",
      "8365835883672c8366815b835e2c835483938376838b0a838a839383532c836f836983692c8381838d83930a",
      "テスト,データ"
    ],
    [
      "gb18030",
      "bdf1ccecccecc6f8badcbac3a3acced2c3c7d2bbc6f0c8a5b9abd4b0c9a2b2bda1a30acdbccae9b9ddb5c4d0c2cae9d2d1beadd5fbc0edcdeab1cfa1a30a",
      "今天天气很好"
    ],
    [
      "euc-kr",
      "bfc0b4c3c0ba20b3afbebeb0a120bec6c1d620c1c1bec6bcad20b0f8bff8c0bb20bbeac3a5c7dfbdc0b4cfb4d92e0ab5b5bcadb0fcbfa1bcad20c3a5c0bb20baf4b7c8bdc0b4cfb4d92e0a",
      "오늘은 날씨가"
    ]
  ])("still reads %s prose and lists", (encoding, hex, expected) => {
    const decoded = decodeDelimitedBytes(Buffer.from(hex, "hex"));
    expect(decoded.encoding).toBe(encoding);
    expect(decoded.text).toContain(expected);
  });
});

/** Bytes of `text` in a double-byte charset, by inverting the platform decoder. */
function encoderFor(label: string): (text: string) => Buffer {
  const decoder = new TextDecoder(label as ConstructorParameters<typeof TextDecoder>[0], {
    fatal: true
  });
  const bytes = new Map<string, number[]>();
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let tail = 0x40; tail <= 0xfe; tail++) {
      try {
        const char = decoder.decode(Uint8Array.of(lead, tail));
        if (char.length === 1 && !bytes.has(char)) bytes.set(char, [lead, tail]);
      } catch {
        // Not a character in this charset.
      }
    }
  }
  return (text) =>
    Buffer.from([...text].flatMap((c) => (c < "\x80" ? [c.charCodeAt(0)] : bytes.get(c)!)));
}

describe("decodeDelimitedBytes — East Asian table data", () => {
  it.each([
    ["big5", "id,unit\n" + "1,\u5143\n2,\u5927\n3,\u5143\n4,\u5927\n".repeat(8)],
    ["shift_jis", "id,name\n" + "1,\u6797\n2,\u68ee\n3,\u6771\n4,\u539f\n".repeat(8)]
  ])("reads one-character %s cells", (label, text) => {
    expect(decodeDelimitedBytes(encoderFor(label)(text))).toEqual({ text, encoding: label });
  });

  /**
   * Random tables of common characters from a fixed seed. Each floor is what the
   * statistical guess alone reads correctly: short Japanese and Chinese samples
   * are partly beyond it, and nothing here may read worse.
   */
  const corpus: Array<[string, string, [number, number, number]]> = [
    [
      "gb18030",
      "的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经男女元件台张",
      [266, 294, 299]
    ],
    [
      "big5",
      "的一是在不了有和人這中大為上個國我以要他時來用們生到作地於出就分對成會可主發年動同工也能下過子說產種面而方後多定行學法所民得經男女元件臺張",
      [298, 300, 300]
    ],
    [
      "shift_jis",
      "日本人大年中会事社者地業方新場員立開手力問代明動京目通言理体田主題意不作用度強公持野以思家世多正安院心界教文元重近考画海",
      [107, 138, 149]
    ],
    ["euc-kr", "가나다라마바사아자차카타파하남여원개명", [299, 300, 300]]
  ];

  it("reads every random table the statistical guess gets right", () => {
    let seed = 1;
    const pick = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (const [label, pool, floors] of corpus) {
      const encode = encoderFor(label);
      floors.forEach((floor, index) => {
        let correct = 0;
        for (let file = 0; file < 300; file++) {
          const cells = Array.from({ length: 6 }, () =>
            Array.from({ length: index + 1 }, () => pool[pick(pool.length)]).join("")
          );
          const rows = Array.from({ length: 25 }, (_, i) => `${i},${cells[pick(6)]},${i * 7}\n`);
          const text = `id,v,qty\n${rows.join("")}`;
          if (decodeDelimitedBytes(encode(text)).text === text) correct++;
        }
        expect([label, index + 1, correct]).toEqual([label, index + 1, floor]);
      });
    }
  }, 60_000);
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
