import { readFileSync, writeFileSync, existsSync, truncateSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MAX_ANALYSIS_SOURCE_BYTES, runAnalysis, serializeAnalysisOutput } from "./run-analysis.js";
import { lintPythonAnalysisCode, resolveBundledPython } from "./run-analysis-python.js";
import { ANALYSIS_PRELOADED_NAMES, SANDBOX_HARNESS } from "./run-analysis-python-harness.js";
import { runJsEngine } from "./run-analysis-js.js";
import { makeTempDirSync } from "@mokun/core/test-support";

/**
 * Engine selection for this suite: the bundled runtime when staged, else the
 * system python3 (dev/CI override via MOKUN_ANALYSIS_PYTHON in the harness
 * bootstrap), else the JS fallback engine. pandas-flavored tests skip on
 * interpreters without the wheel — only the bundled runtime promises pandas.
 */
const HAS_PYTHON = resolveBundledPython() !== null || existsSync("/usr/bin/python3");

/** Small bank-shaped CSV with a numeric column for rendering-idiom tests. */
function bankCsvFixture(): string {
  const dir = makeTempDirSync("mokun-analysis-render-");
  const file = path.join(dir, "umsatz.csv");
  writeFileSync(
    file,
    "Buchung;Auftraggeber/Empfänger;Betrag\n03.09.2026;ALDI;-18,27\n02.09.2026;Gehalt;2000,00\n01.09.2026;PayPal;-10,00\n"
  );
  return file;
}

function interpreterHasPandas(): boolean {
  const staged = resolveBundledPython();
  if (staged) {
    const probe = spawnSync(staged.pythonBin, ["-c", "import pandas"], { timeout: 15_000 });
    return probe.status === 0;
  }
  if (!existsSync("/usr/bin/python3")) return false;
  const probe = spawnSync("/usr/bin/python3", ["-c", "import pandas"], { timeout: 15_000 });
  return probe.status === 0;
}

const HAS_PANDAS = HAS_PYTHON && interpreterHasPandas();

/** The bundled scripting wheels (scripts/python-packages-pin.json) — only a staged runtime has them. */
function interpreterHasScriptingWheels(): boolean {
  const staged = resolveBundledPython();
  if (!staged) return false;
  const probe = spawnSync(staged.pythonBin, ["-c", "import tabulate, bs4, yaml, rapidfuzz, PIL"], {
    timeout: 15_000
  });
  return probe.status === 0;
}

const HAS_SCRIPTING_WHEELS = HAS_PYTHON && interpreterHasScriptingWheels();

beforeAll(() => {
  if (!resolveBundledPython() && HAS_PYTHON) {
    process.env.MOKUN_ANALYSIS_PYTHON = "/usr/bin/python3";
  }
});

afterAll(() => {
  if (process.env.MOKUN_ANALYSIS_PYTHON === "/usr/bin/python3") {
    delete process.env.MOKUN_ANALYSIS_PYTHON;
  }
});

describe("lintPythonAnalysisCode", () => {
  it("lets the program read files and import the file/format stdlib and bundled wheels", () => {
    expect(
      lintPythonAnalysisCode(
        'import glob, sqlite3, email\nfrom bs4 import BeautifulSoup\nresult = pd.read_csv("daten.csv")'
      )
    ).toBeNull();
    expect(lintPythonAnalysisCode('result = open("notes.txt").read()')).toBeNull();
  });

  it("rejects modules the sandbox does not ship, naming what it does", () => {
    const error = lintPythonAnalysisCode("import requests\nresult = 1");
    expect(error).toContain("cannot import requests");
    expect(error).toContain("no pip and no network");
    expect(error).toContain("read_document(ref)");
  });

  it("names a preloaded helper instead of calling it a missing module", () => {
    const error = lintPythonAnalysisCode(
      'import read_document\nresult = read_document("Rechnung-1.pdf")["text"]'
    );
    expect(error).toContain("read_document is already defined");
    expect(error).not.toContain("no pip");
    expect(lintPythonAnalysisCode("from file_text import file_text")).toContain(
      "file_text is already defined"
    );
  });

  it("lists every preloaded name in the harness's own error copy", () => {
    const available = /_AVAILABLE = \(([\s\S]*?)\)\n/.exec(SANDBOX_HARNESS)?.[1] ?? "";
    for (const name of ANALYSIS_PRELOADED_NAMES) expect(available).toContain(name);
  });

  it("still fails fast on reflection the import guard cannot see", () => {
    expect(lintPythonAnalysisCode('result = __import__("subprocess")')).toContain("__import__()");
  });
});

describe.skipIf(!HAS_PYTHON)("runAnalysis (python engine)", () => {
  it.skipIf(!HAS_PANDAS)(
    "computes over a CSV file with pandas",
    async () => {
      const dir = makeTempDirSync("mokun-analysis-");
      const file = path.join(dir, "sales.csv");
      writeFileSync(file, "region,amount\nKanto,1200\nKansai,800\nKanto,500\n");

      const result = await runAnalysis({
        code: `
import pandas
totals = df.groupby("region")["amount"].sum().to_dict()
print("regions:", len(totals))
result = {k: float(v) for k, v in totals.items()}
      `,
        filePath: file
      });

      expect(result.success).toBe(true);
      expect(result.result).toEqual({ Kanto: 1700, Kansai: 800 });
      expect(result.rowCount).toBe(3);
      expect(result.logs).toEqual(["regions: 2"]);
    },
    30_000
  );

  it("computes over a semicolon bank CSV with metadata preamble", async () => {
    const dir = makeTempDirSync("mokun-analysis-bank-");
    const file = path.join(dir, "umsatz.csv");
    writeFileSync(
      file,
      [
        "Umsatzanzeige;Datei erstellt am: 03.09.2026",
        "IBAN;DE00 1111",
        "",
        "Buchung;Auftraggeber/Empfänger;Betrag;Währung",
        "03.09.2026;PayPal;-10,00;EUR",
        "02.09.2026;ALDI;-18,27;EUR",
        "01.09.2026;Gehalt;2000,00;EUR"
      ].join("\n"),
      "utf8"
    );

    const result = await runAnalysis({
      code: `
def parse_de(s):
    return float(str(s).replace(".", "").replace(",", "."))
income = sum(parse_de(r["Betrag"]) for r in rows if parse_de(r["Betrag"]) >= 0)
expense = sum(parse_de(r["Betrag"]) for r in rows if parse_de(r["Betrag"]) < 0)
result = {"count": len(rows), "income": income, "expense": expense, "columns": columns}
      `,
      filePath: file
    });

    expect(result.success).toBe(true);
    expect(result.rowCount).toBe(3);
    expect(result.result).toEqual({
      count: 3,
      income: 2000,
      expense: -28.27,
      columns: ["Buchung", "Auftraggeber/Empfänger", "Betrag", "Währung"]
    });
  }, 30_000);

  it("computes over windows-1252 bank CSV bytes", async () => {
    const dir = makeTempDirSync("mokun-analysis-enc-");
    const file = path.join(dir, "umsatz.csv");
    // "Überweisung" in windows-1252 (Ü = 0xDC) — not valid UTF-8 alone.
    writeFileSync(
      file,
      Buffer.concat([
        Buffer.from("Buchung;Text;Betrag\n01.01;", "ascii"),
        Buffer.from([0xdc, 0x62, 0x65, 0x72, 0x77, 0x65, 0x69, 0x73, 0x75, 0x6e, 0x67]),
        Buffer.from(";-10,00\n", "ascii")
      ])
    );

    const result = await runAnalysis({
      code: `result = {"text": rows[0]["Text"], "betrag": rows[0]["Betrag"], "n": len(rows)}`,
      filePath: file
    });
    expect(result.success).toBe(true);
    expect(result.result).toEqual({ text: "Überweisung", betrag: "-10,00", n: 1 });
  }, 30_000);

  it("rejects code that tries to escape the sandbox", async () => {
    const result = await runAnalysis({ code: "import shutil\nresult = 1" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("shutil");
  });

  it.skipIf(!HAS_PANDAS)(
    "reads files in its read roots itself (pandas, open, glob) with relative paths from cwd",
    async () => {
      const dir = makeTempDirSync("mokun-analysis-roots-");
      writeFileSync(path.join(dir, "umsatz.csv"), "Monat,Betrag\nJan,100\nFeb,250\n");
      writeFileSync(path.join(dir, "notiz.txt"), "Summe laut Notiz: 350");
      const result = await runAnalysis({
        code: [
          "import glob",
          "df = pd.read_csv('umsatz.csv')",
          "result = {'total': int(df['Betrag'].sum()), 'files': sorted(glob.glob('*')), 'note': open('notiz.txt').read()}"
        ].join("\n"),
        readRoots: [dir],
        cwd: dir
      });
      expect(result.success, result.error).toBe(true);
      expect(result.result).toEqual({
        total: 350,
        files: ["notiz.txt", "umsatz.csv"],
        note: "Summe laut Notiz: 350"
      });
    },
    30_000
  );

  it("denies reads outside the read roots, naming where files may be read", async () => {
    const result = await runAnalysis({ code: "f = open('/etc/passwd')\nresult = 1" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("outside the workspace and the chat's granted folders");
  });

  it("denies filesystem access outside the read roots even when source lint is obfuscated", async () => {
    const result = await runAnalysis({
      code: 'b=globals()["__"+"builtins__"]; imp=b["__"+"import__"]; result=imp("o"+"s").listdir("/etc")'
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("outside the workspace");
  });

  it("does not inherit host environment secrets", async () => {
    process.env.MOKUN_HOST_SECRET = "must-not-cross-analysis-boundary";
    try {
      const result = await runAnalysis({
        code: 'b=globals()["__"+"builtins__"]; imp=b["__"+"import__"]; result=imp("o"+"s").environ.get("MOKUN_HOST_SECRET")'
      });
      expect(result.success).toBe(true);
      expect(result.result).toBeNull();
    } finally {
      delete process.env.MOKUN_HOST_SECRET;
    }
  });

  it.each([
    {
      label: "network sockets",
      code: 'b=globals()["__"+"builtins__"]; imp=b["__"+"import__"]; result=imp("sock"+"et").socket()'
    },
    {
      label: "subprocesses",
      code: 'b=globals()["__"+"builtins__"]; imp=b["__"+"import__"]; result=imp("sub"+"process").run(["true"])'
    }
  ])("denies $label after an obfuscated import", async ({ code }) => {
    const result = await runAnalysis({ code });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/not available|cannot import/i);
  });

  it("kills infinite loops via the timeout", async () => {
    const result = await runAnalysis({ code: "while True:\n    pass", timeoutMs: 1_500 });
    expect(result.success).toBe(false);
    expect(result.error).toContain("timed out");
  }, 30_000);

  it("reports runtime errors without misleading freshness guidance", async () => {
    const result = await runAnalysis({ code: "result = 1 / 0" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("ZeroDivisionError");
    expect(result.error).not.toContain("FRESH sandbox");
    expect(result.error).toContain("(line 1: result = 1 / 0;");
  }, 30_000);

  it("names the failing line after earlier output instead of blaming preparation", async () => {
    const result = await runAnalysis({
      code: 'print("Summe: 42")\nimport json\nfrom datetime import datetime\njson.dumps({"d": datetime(2025, 1, 1)})'
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("(line 4: json.dumps(");
    expect(result.error).toContain("assign it to result instead of calling json.dumps");
    expect(result.error).not.toContain("Recreate preparation steps");
    expect(result.logs).toContain("Summe: 42");
  }, 30_000);

  it("points a blocked data export at output_file", async () => {
    const result = await runAnalysis({
      code: 'b=globals()["__"+"builtins__"]; op=b["op"+"en"]; op("/tmp/mokun-export.csv", "w")\nresult = 1'
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("output_file");
  }, 30_000);

  // Rendering idioms lazily import pandas/numpy submodules (to_string →
  // pandas.io.formats.string, describe/nlargest → numpy.rec) and every
  // module load fires the "open" audit event. Session 2eac67c0 died four
  // times on these before any answer could be produced — the sandbox must
  // allow opens inside its own interpreter tree while denying user data.
  it.skipIf(!HAS_PANDAS).each([
    { label: "to_string", code: "result = df.head(5).to_string(index=False)" },
    { label: "describe", code: "result = str(df[['Betrag']].describe())" },
    { label: "nlargest", code: "result = df.nlargest(3, 'Betrag').to_dict(orient='records')" },
    { label: "print(df) repr", code: "print(df.head(2))\nresult = 1" }
  ])(
    "renders $label without audit-hook self-denial",
    async ({ code }) => {
      const result = await runAnalysis({ code, filePath: bankCsvFixture() });
      expect(result.success).toBe(true);
    },
    30_000
  );

  // The static lint denies plain open() before the runtime; reach the audit
  // hook through the same obfuscation the hostile tests use.
  const obfuscatedOpen = 'b=globals()["__"+"builtins__"]; op=b["op"+"en"]; result=op(';
  it.each([
    { label: "absolute data path", code: `${obfuscatedOpen}'/etc/passwd').read()` },
    {
      label: "relative data path above the working dir",
      code: `${obfuscatedOpen}'../other.csv').read()`
    },
    { label: "bytes data path", code: `${obfuscatedOpen}b'/etc/passwd').read()` }
  ])("still denies user-data $label", async ({ code }) => {
    const result = await runAnalysis({ code });
    expect(result.success).toBe(false);
    expect(result.error).toContain("outside the workspace and the chat's granted folders");
  });

  it("denies writes even inside the interpreter tree", async () => {
    // Reach the runtime audit hook (static lint already denies plain open()):
    // json.__file__ lives inside the interpreter's own tree — the tree reads
    // are now allowed from — but write modes stay denied everywhere.
    const result = await runAnalysis({
      code: 'b=globals()["__"+"builtins__"]; op=b["op"+"en"]; result=op(json.__file__, "w")'
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("may write only into OUT_DIR");
  }, 30_000);

  it.skipIf(!HAS_PANDAS)(
    "saves OUT_DIR data files into the data dir and refuses deliverable formats there",
    async () => {
      const workspace = makeTempDirSync("mokun-analysis-out-");
      const written: string[] = [];
      const run = (code: string) =>
        runAnalysis({
          code,
          readRoots: [workspace],
          cwd: workspace,
          dataDirAbs: path.join(workspace, "artifacts", "data"),
          dataDirRel: "artifacts/data",
          beforeDataWrite: (fileName) => written.push(fileName),
          plotsDirAbs: path.join(workspace, "artifacts", "charts")
        });
      const saved = await run(
        "pd.DataFrame([{'Posten': 'Jira', 'Betrag': 539330}]).to_csv(os.path.join(OUT_DIR, 'Lizenzen 2025.csv'), index=False)\nresult = 'ok'"
      );
      expect(saved.success, saved.error).toBe(true);
      expect(saved.files).toEqual([
        { path: "artifacts/data/lizenzen-2025.csv", bytes: expect.any(Number) }
      ]);
      expect(saved.writtenPaths).toContain("artifacts/data/lizenzen-2025.csv");
      expect(written).toEqual(["lizenzen-2025.csv"]);
      expect(
        readFileSync(path.join(workspace, "artifacts/data/lizenzen-2025.csv"), "utf8")
      ).toContain("Jira,539330");

      // A workbook is rendered by the deliverable tools from that data file.
      const workbook = await run(
        "pd.DataFrame([{'a': 1}]).to_excel(os.path.join(OUT_DIR, 'x.xlsx'))\nresult = 1"
      );
      expect(workbook.success).toBe(false);
      expect(workbook.error).toContain(".xlsx files are rendered by the deliverable tools");
      // Writing into the workspace directly stays denied.
      const direct = await run("open('direkt.csv', 'w').write('a')\nresult = 1");
      expect(direct.success).toBe(false);
      expect(direct.error).toContain("may write only into OUT_DIR");
    },
    60_000
  );

  it("bridges read_document(ref) to the host and keeps sqlite in memory or OUT_DIR", async () => {
    const asked: string[] = [];
    const result = await runAnalysis({
      code: [
        "import sqlite3",
        "doc = read_document('rechnung.pdf#p=2')",
        "db = sqlite3.connect(':memory:')",
        "db.execute('create table t (betrag real)')",
        "db.execute('insert into t values (?)', (doc['tables'][0]['rows'][0][1],))",
        "result = {'text': doc['text'], 'sum': db.execute('select sum(betrag) from t').fetchone()[0]}"
      ].join("\n"),
      readDocument: async (ref) => {
        asked.push(ref);
        return {
          file: "rechnung.pdf",
          text: "Seite 2: Gesamt 1.234,50",
          units: [],
          tables: [{ name: "t", columns: ["Posten", "Betrag"], rows: [["A", 1234.5]] }]
        };
      }
    });
    expect(result.success, result.error).toBe(true);
    expect(asked).toEqual(["rechnung.pdf#p=2"]);
    expect(result.result).toEqual({ text: "Seite 2: Gesamt 1.234,50", sum: 1234.5 });

    const onDisk = await runAnalysis({
      code: "import sqlite3\nsqlite3.connect('/tmp/x.db')\nresult = 1"
    });
    expect(onDisk.success).toBe(false);
    expect(onDisk.error).toContain("sqlite3 works in memory");

    const failing = await runAnalysis({
      code: "result = read_document('fehlt.pdf')",
      readDocument: async () => {
        throw new Error(
          "read_document: fehlt.pdf not found in the workspace or the granted folders"
        );
      }
    });
    expect(failing.success).toBe(false);
    expect(failing.error).toContain("fehlt.pdf not found");
  }, 30_000);

  it.skipIf(!HAS_SCRIPTING_WHEELS)(
    "ships the scripting wheels: markdown tables, HTML parsing, YAML, fuzzy matching across sources",
    async () => {
      const result = await runAnalysis({
        code: [
          "from bs4 import BeautifulSoup",
          "from rapidfuzz import fuzz, process",
          "import yaml",
          "table = pd.DataFrame([{'Lieferant': 'Valiantys', 'Betrag': 9.36}]).to_markdown(index=False)",
          "title = BeautifulSoup('<p>Angebot <b>Seibert</b></p>', 'html.parser').b.text",
          "match = process.extractOne('Valiantys GmbH', ['Seibert Solutions', 'Valiantys'], scorer=fuzz.WRatio)[0]",
          "result = {'md': table.splitlines()[0], 'title': title, 'match': match, 'yaml': yaml.safe_load('a: 1')}"
        ].join("\n")
      });
      expect(result.success, result.error).toBe(true);
      expect(result.result).toMatchObject({ title: "Seibert", match: "Valiantys", yaml: { a: 1 } });
      expect(String((result.result as { md: string }).md)).toContain("Lieferant");
    },
    30_000
  );

  it("reads the system time zone data (zoneinfo) but no other system files", async () => {
    const result = await runAnalysis({
      code: "from zoneinfo import ZoneInfo\nimport datetime\nresult = datetime.datetime(2026, 7, 1, tzinfo=ZoneInfo('Europe/Berlin')).utcoffset().seconds"
    });
    expect(result.success, result.error).toBe(true);
    expect(result.result).toBe(7200);
  }, 30_000);

  it("lets library imports resolve their own dependencies (email, xml, html, zipfile)", async () => {
    const result = await runAnalysis({
      code: [
        "import email, zipfile, io",
        "from xml.etree import ElementTree",
        "from html.parser import HTMLParser",
        "msg = email.message_from_string('Subject: Angebot\\n\\nGesamt 12.480 EUR')",
        "result = {'subject': msg['Subject'], 'xml': ElementTree.fromstring('<a>1</a>').text}"
      ].join("\n")
    });
    expect(result.success, result.error).toBe(true);
    expect(result.result).toEqual({ subject: "Angebot", xml: "1" });
  }, 30_000);

  it("keeps the precise remedy for sandbox I/O denials without prep guidance", async () => {
    const result = await runAnalysis({ code: `${obfuscatedOpen}'/etc/passwd').read()` });
    expect(result.success).toBe(false);
    expect(result.error).not.toContain("Recreate preparation steps");
  }, 30_000);

  it("explains missing names with the session's persistence and restart rule", async () => {
    const result = await runAnalysis({ code: "result = missing_value" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("NameError");
    expect(result.error).toContain("keeps variables between calls");
  }, 30_000);

  it("reports a missing result assignment clearly", async () => {
    const result = await runAnalysis({ code: "value = 1" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("result");
  }, 30_000);

  it("writes the full result to output_file deterministically (JSONL → JSON transform)", async () => {
    const dir = makeTempDirSync("mokun-analysis-out-");
    const source = path.join(dir, "posts.jsonl");
    const records = Array.from({ length: 200 }, (_, i) =>
      JSON.stringify({ kind: "post", image_url: `img${i}.jpg`, metrics: { likes: i } })
    );
    writeFileSync(source, records.join("\n") + "\n");
    const out = path.join(dir, "posts.json");

    const result = await runAnalysis({
      code: `
import json
posts = [
    {"image": r.get("image_url"), "likes": (r.get("metrics") or {}).get("likes", 0)}
    for line in file_text.splitlines() if line.strip()
    for r in [json.loads(line)] if r.get("kind") == "post"
]
result = posts
      `,
      filePath: source,
      outputFile: out,
      outputFileRel: "posts.json"
    });

    expect(result.success).toBe(true);
    expect(result.outputFile).toBe("posts.json");
    // The full dataset is on disk even though the model-facing result is summarized.
    const written = JSON.parse(readFileSync(out, "utf8")) as Array<{
      image: string;
      likes: number;
    }>;
    expect(written).toHaveLength(200);
    expect(written[199]).toEqual({ image: "img199.jpg", likes: 199 });
    expect(result.bytesWritten).toBeGreaterThan(0);
  }, 30_000);

  it("writes one record per line for .jsonl output", async () => {
    const dir = makeTempDirSync("mokun-analysis-ndjson-");
    const out = path.join(dir, "out.jsonl");
    const result = await runAnalysis({
      code: "result = [{'a': 1}, {'a': 2}, {'a': 3}]",
      outputFile: out,
      outputFileRel: "out.jsonl"
    });
    expect(result.success).toBe(true);
    const lines = readFileSync(out, "utf8").trim().split("\n");
    expect(lines).toEqual(['{"a":1}', '{"a":2}', '{"a":3}']);
  }, 30_000);

  it("unwraps MCP CallToolResult envelopes in tool-output archives", async () => {
    const dir = makeTempDirSync("mokun-analysis-mcp-");
    const payload = {
      issues: [
        {
          key: "ATLASTEMP-420",
          fields: {
            summary: "Update status page",
            status: { name: "New" },
            assignee: null
          }
        },
        {
          key: "ATLASTEMP-419",
          fields: {
            summary: "Fix login",
            status: { name: "Done" },
            assignee: { displayName: "Ada" }
          }
        }
      ]
    };
    const archive = path.join(dir, "mcp-search.txt");
    writeFileSync(
      archive,
      JSON.stringify({
        content: [{ type: "text", text: JSON.stringify(payload) }]
      }),
      "utf8"
    );

    const result = await runAnalysis({
      code: `
import json
data = json.loads(file_text)
result = [
    {
        "Key": issue["key"],
        "Summary": (issue.get("fields") or {}).get("summary") or "",
        "Status": ((issue.get("fields") or {}).get("status") or {}).get("name") or "",
        "Assignee": (((issue.get("fields") or {}).get("assignee") or {}).get("displayName")) or "Unassigned",
    }
    for issue in data.get("issues", [])
]
      `,
      filePath: archive
    });

    expect(result.success).toBe(true);
    expect(result.result).toEqual([
      {
        Key: "ATLASTEMP-420",
        Summary: "Update status page",
        Status: "New",
        Assignee: "Unassigned"
      },
      {
        Key: "ATLASTEMP-419",
        Summary: "Fix login",
        Status: "Done",
        Assignee: "Ada"
      }
    ]);
  }, 30_000);
});

describe("runAnalysis resource admission", () => {
  it("rejects oversized sources before reading or spawning a worker", async () => {
    const dir = makeTempDirSync("mokun-analysis-limit-");
    const file = path.join(dir, "oversized.csv");
    writeFileSync(file, "a,b\n");
    truncateSync(file, MAX_ANALYSIS_SOURCE_BYTES + 1);

    const result = await runAnalysis({ code: "result = rows.length", filePath: file });
    expect(result.success).toBe(false);
    expect(result.error).toContain(String(MAX_ANALYSIS_SOURCE_BYTES));
  });
});

/**
 * JS fallback engine coverage — the engine that runs when no bundled python
 * exists. Same host-side contracts, different sandbox.
 */
describe("runAnalysis (js fallback engine)", () => {
  it("computes over a CSV file", async () => {
    const dir = makeTempDirSync("mokun-analysis-js-");
    const file = path.join(dir, "sales.csv");
    writeFileSync(file, "region,amount\nKanto,1200\nKansai,800\nKanto,500\n");

    const result = await runJsEngine({
      code: `
        const byRegion = {};
        for (const r of rows) byRegion[r.region] = (byRegion[r.region] || 0) + Number(r.amount);
        return byRegion;
      `,
      dataPayload: {
        rows: [
          { region: "Kanto", amount: "1200" },
          { region: "Kansai", amount: "800" },
          { region: "Kanto", amount: "500" }
        ],
        columns: ["region", "amount"],
        fileText: null
      }
    });

    expect(result.ok).toBe(true);
    expect(result.result).toEqual({ Kanto: 1700, Kansai: 800 });
  });

  it("reports thrown errors without crashing", async () => {
    const result = await runJsEngine({
      code: "throw new Error('bad column');",
      dataPayload: { rows: null, columns: null, fileText: null }
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("bad column");
  });

  it("keeps constructor escapes inside the Node permission boundary", async () => {
    const result = await runJsEngine({
      code: 'return console.log.constructor("return pro"+"cess")().getBuiltinModule("fs").readdirSync(".")',
      dataPayload: { rows: [], columns: [], fileText: "" }
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Access to this API has been restricted");
  });

  it.each(["child_process", "net"])("denies reflected access to node:%s", async (module) => {
    const operation =
      module === "child_process"
        ? '.execFileSync("/usr/bin/true")'
        : '.connect({host:"127.0.0.1",port:9})';
    const result = await runJsEngine({
      code: `return console.log.constructor("return pro"+"cess")().getBuiltinModule("${module}")${operation}`,
      dataPayload: { rows: [], columns: [], fileText: "" }
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Access to this API has been restricted");
  });

  it("does not inherit host environment secrets in the JS fallback", async () => {
    process.env.MOKUN_HOST_SECRET = "must-not-cross-analysis-boundary";
    try {
      const result = await runJsEngine({
        code: 'return console.log.constructor("return pro"+"cess")().env.MOKUN_HOST_SECRET',
        dataPayload: { rows: [], columns: [], fileText: "" }
      });
      expect(result).toMatchObject({ ok: true, result: null });
    } finally {
      delete process.env.MOKUN_HOST_SECRET;
    }
  });
});

describe("serializeAnalysisOutput", () => {
  it("writes strings verbatim", () => {
    expect(serializeAnalysisOutput("a,b\n1,2\n", "out.csv")).toBe("a,b\n1,2\n");
  });

  it("pretty-prints JSON for objects/arrays", () => {
    expect(serializeAnalysisOutput({ a: 1 }, "out.json")).toBe('{\n  "a": 1\n}');
  });

  it("writes NDJSON for arrays to .jsonl", () => {
    expect(serializeAnalysisOutput([{ a: 1 }, { a: 2 }], "out.jsonl")).toBe('{"a":1}\n{"a":2}\n');
  });

  it("writes records and {columns, rows} as a real delimited table", () => {
    expect(
      serializeAnalysisOutput(
        [
          { Name: 'Acme, "Inc"', Betrag: 12.5 },
          { Name: "Zeile\nzwei", Quelle: "a.pdf#p=1" }
        ],
        "out.csv"
      )
    ).toBe('Name,Betrag,Quelle\n"Acme, ""Inc""",12.5,\n"Zeile\nzwei",,a.pdf#p=1\n');
    expect(
      serializeAnalysisOutput({ columns: ["a", "b"], rows: [[1, { value: 2 }]] }, "out.tsv")
    ).toBe("a\tb\n1\t2\n");
    // Not tabular: unchanged JSON (the CSV check then reports it).
    expect(serializeAnalysisOutput({ total: 3 }, "out.csv")).toBe('{\n  "total": 3\n}');
  });
});
