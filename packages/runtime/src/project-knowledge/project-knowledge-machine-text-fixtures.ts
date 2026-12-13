/**
 * Invented corpora for the machine-text detector: readable text the detector
 * must leave alone (prose in nine scripts, unwrapped paragraphs, CSV / TSV,
 * JSON, logs, source, Markdown tables) and machine output it must catch.
 * Everything is generated from word lists and a seeded generator — nothing
 * here comes from a real file. Test support for `project-knowledge-machine-text`.
 */

import type { MachineTextKind } from "./project-knowledge-machine-text.js";

/** Small deterministic generator, so a failing fixture reproduces. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;
const pick = <T>(rng: Random, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
const between = (rng: Random, low: number, high: number): number =>
  low + Math.floor(rng() * (high - low + 1));

interface Language {
  words: readonly string[];
  /** Joins words of one clause: "" for scripts written without spaces. */
  glue: string;
  comma: string;
  stop: string;
}

const LANGUAGES: Record<string, Language> = {
  en: {
    words:
      "the project report describes budget planning for new office and explains why team moved review meeting to Thursday because several managers were travelling while finance checked every invoice twice".split(
        " "
      ),
    glue: " ",
    comma: ", ",
    stop: ". "
  },
  de: {
    words:
      "der Projektbericht beschreibt die Haushaltsplanung für das neue Büro und erklärt warum das Team die Besprechung auf Donnerstag verschoben hat weil mehrere Abteilungsleiter unterwegs waren und die Buchhaltung jede Rechnung zweimal prüfte".split(
        " "
      ),
    glue: " ",
    comma: ", ",
    stop: ". "
  },
  fr: {
    words:
      "le rapport du projet décrit la planification budgétaire du nouveau bureau et explique pourquoi l'équipe a reporté la réunion à jeudi parce que plusieurs responsables étaient en déplacement alors que la comptabilité vérifiait chaque facture".split(
        " "
      ),
    glue: " ",
    comma: ", ",
    stop: ". "
  },
  ru: {
    words:
      "отчёт о проекте описывает планирование бюджета нового офиса и объясняет почему команда перенесла совещание на четверг так как несколько руководителей были в командировке а бухгалтерия проверяла каждый счёт".split(
        " "
      ),
    glue: " ",
    comma: ", ",
    stop: ". "
  },
  zh: {
    words: [
      "项目",
      "报告",
      "说明",
      "新",
      "办公室",
      "的",
      "预算",
      "规划",
      "团队",
      "评审",
      "会议",
      "推迟",
      "星期四",
      "因为",
      "部门",
      "负责人",
      "正在",
      "出差",
      "并",
      "解释",
      "了",
      "财务",
      "核对",
      "每张",
      "发票"
    ],
    glue: "",
    comma: "，",
    stop: "。"
  },
  ja: {
    words: [
      "プロジェクト",
      "報告書",
      "は",
      "新しい",
      "オフィス",
      "の",
      "予算",
      "計画",
      "を",
      "説明",
      "し",
      "複数",
      "部門長",
      "が",
      "出張",
      "中",
      "だった",
      "ため",
      "チーム",
      "レビュー",
      "会議",
      "木曜日",
      "に",
      "延期",
      "経理",
      "請求書"
    ],
    glue: "",
    comma: "、",
    stop: "。"
  },
  th: {
    words: [
      "รายงาน",
      "โครงการ",
      "อธิบาย",
      "การวางแผน",
      "งบประมาณ",
      "สำหรับ",
      "สำนักงาน",
      "ใหม่",
      "ทีม",
      "เลื่อน",
      "การประชุม",
      "ทบทวน",
      "ไปเป็น",
      "วันพฤหัสบดี",
      "เพราะ",
      "ผู้จัดการ",
      "หลายคน",
      "เดินทาง",
      "ฝ่ายบัญชี",
      "ตรวจสอบ",
      "ใบแจ้งหนี้"
    ],
    glue: "",
    comma: " ",
    stop: " "
  },
  ar: {
    words:
      "يصف تقرير المشروع تخطيط الميزانية للمكتب الجديد ويشرح سبب تأجيل الفريق اجتماع المراجعة إلى يوم الخميس لأن عدة مديرين كانوا في سفر بينما راجع قسم المحاسبة كل فاتورة".split(
        " "
      ),
    glue: " ",
    comma: "، ",
    stop: ". "
  },
  he: {
    words:
      "דוח הפרויקט מתאר את תכנון התקציב למשרד החדש ומסביר מדוע הצוות דחה את ישיבת הסקירה ליום חמישי כיוון שמספר מנהלים היו בנסיעה בעוד הנהלת החשבונות בדקה כל חשבונית".split(
        " "
      ),
    glue: " ",
    comma: ", ",
    stop: ". "
  }
};

function sentence(rng: Random, language: Language): string {
  const clauses = between(rng, 1, 3);
  let out = "";
  for (let clause = 0; clause < clauses; clause++) {
    const words = Array.from({ length: between(rng, 4, 9) }, () => pick(rng, language.words));
    out += words.join(language.glue);
    out += clause === clauses - 1 ? language.stop : language.comma;
  }
  return out;
}

/** Prose of about `chars` characters in `lang`, sentences joined by the script's own space. */
export function prose(lang: keyof typeof LANGUAGES, chars: number, seed = 1): string {
  const language = LANGUAGES[lang]!;
  const rng = seeded(seed);
  let out = "";
  while (out.length < chars) out += sentence(rng, language);
  return out.trim();
}

/** Paragraphs of prose separated by blank lines. */
function paragraphs(lang: string, count: number, chars: number, seed: number): string {
  return Array.from({ length: count }, (_, i) => prose(lang, chars, seed + i)).join("\n\n");
}

const FIRST_NAMES = ["Anna", "Jonas", "Mira", "Tobias", "Lea", "Karim", "Sofia", "Niklas", "Yuki"];
const LAST_NAMES = ["Beispiel", "Muster", "Falk", "Ruder", "Wendt", "Okafor", "Lind", "Brandt"];
const CITIES = ["Lindau", "Bremen", "Torgau", "Kiel", "Passau", "Zwickau"];
const PRODUCTS = ["Netzteil", "Tastatur", "Monitorarm", "Dockingstation", "Headset", "Webcam"];

function person(rng: Random): string {
  return `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
}

function csv(rows: number, delimiter: string, seed: number): string {
  const rng = seeded(seed);
  const lines = [["id", "name", "city", "product", "qty", "price", "date"].join(delimiter)];
  for (let i = 0; i < rows; i++) {
    lines.push(
      [
        1000 + i,
        person(rng),
        pick(rng, CITIES),
        pick(rng, PRODUCTS),
        between(rng, 1, 20),
        (between(rng, 500, 25_000) / 100).toFixed(2),
        `2025-${String(between(rng, 1, 12)).padStart(2, "0")}-${String(between(rng, 1, 28)).padStart(2, "0")}`
      ].join(delimiter)
    );
  }
  return lines.join("\n");
}

/** Monthly figures, twelve numeric columns per row: the widest table a person writes by hand. */
function figuresCsv(rows: number, seed: number): string {
  const rng = seeded(seed);
  const header = ["kostenstelle", ...Array.from({ length: 12 }, (_, i) => `m${i + 1}`)];
  const lines = [header.join(",")];
  for (let i = 0; i < rows; i++) {
    lines.push(
      [
        `KST-${4000 + i}`,
        ...Array.from({ length: 12 }, () => (between(rng, 10_000, 990_000) / 100).toFixed(2))
      ].join(",")
    );
  }
  return lines.join("\n");
}

function json(records: number, seed: number, indent: number | undefined): string {
  const rng = seeded(seed);
  const language = LANGUAGES.en!;
  const data = Array.from({ length: records }, (_, i) => ({
    id: i + 1,
    name: person(rng),
    email: `${pick(rng, FIRST_NAMES).toLowerCase()}.${i}@example.com`,
    active: rng() > 0.3,
    score: between(rng, 0, 1_000) / 10,
    tags: [pick(rng, PRODUCTS), pick(rng, CITIES)],
    note: sentence(rng, language).trim()
  }));
  return JSON.stringify(data, null, indent);
}

function logs(lines: number, seed: number, tokens: boolean): string {
  const rng = seeded(seed);
  const levels = ["INFO", "INFO", "INFO", "WARN", "ERROR", "DEBUG"];
  const out: string[] = [];
  for (let i = 0; i < lines; i++) {
    const at = `2026-03-04T12:${String(i % 60).padStart(2, "0")}:${String(between(rng, 0, 59)).padStart(2, "0")}.${String(between(rng, 0, 999)).padStart(3, "0")}Z`;
    const id = between(rng, 1000, 9999);
    const kind = between(rng, 0, 11);
    if (kind <= 3) {
      out.push(
        `${at} ${pick(rng, levels)} [worker-${between(rng, 1, 8)}] GET /api/orders/${id} completed in ${between(rng, 3, 400)} ms status=200`
      );
    } else if (kind === 4 && tokens) {
      out.push(
        `${at} ${pick(rng, levels)} [auth] token refreshed bearer=${randomToken(rng, 36)}.${randomToken(rng, 170)}.${randomToken(rng, 43)}`
      );
    } else if (kind <= 7) {
      out.push(
        `${at} ${pick(rng, levels)} [queue] payload ${JSON.stringify({ order: id, items: [1, 2, 3], customer: person(rng), note: sentence(rng, LANGUAGES.de!).trim() })}`
      );
    } else if (kind <= 9) {
      out.push(
        `${at} ERROR [db] connection reset by peer`,
        `    at Pool.query (/srv/app/db/pool.js:${between(rng, 10, 400)}:${between(rng, 1, 40)})`,
        `    at async Orders.load (/srv/app/orders.js:${between(rng, 10, 400)}:${between(rng, 1, 40)})`
      );
    } else {
      out.push(
        `${at} ${pick(rng, levels)} [git] checked out ${randomHex(rng, 40)} on branch release/${between(rng, 1, 9)}.${between(rng, 0, 9)}`
      );
    }
  }
  return out.join("\n");
}

function randomToken(rng: Random, length: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  return Array.from({ length }, () => alphabet[Math.floor(rng() * alphabet.length)]).join("");
}

function randomHex(rng: Random, length: number): string {
  return Array.from({ length }, () => "0123456789abcdef"[Math.floor(rng() * 16)]).join("");
}

function typescriptSource(functions: number, seed: number): string {
  const rng = seeded(seed);
  const out = ['import { readFile } from "node:fs/promises";', ""];
  for (let i = 0; i < functions; i++) {
    const name = `load${pick(rng, PRODUCTS)}${i}`;
    out.push(
      `/** Reads the ${pick(rng, PRODUCTS).toLowerCase()} list for cost centre ${between(rng, 1000, 9999)} and sums it up. */`,
      `export async function ${name}(path: string, limit = ${between(rng, 5, 500)}): Promise<number> {`,
      `  const raw = await readFile(path, "utf8");`,
      `  const rows = raw.split("\\n").filter((line) => line.trim().length > 0);`,
      `  let total = 0;`,
      `  for (const row of rows.slice(0, limit)) {`,
      `    const [, amount] = row.split(",");`,
      `    if (amount !== undefined && !Number.isNaN(Number(amount))) total += Number(amount);`,
      `  }`,
      `  return total;`,
      `}`,
      ""
    );
  }
  return out.join("\n");
}

function pythonSource(functions: number, seed: number): string {
  const rng = seeded(seed);
  const out = ["import csv", "from pathlib import Path", ""];
  for (let i = 0; i < functions; i++) {
    out.push(
      `def summarize_${pick(rng, PRODUCTS).toLowerCase()}_${i}(path: Path, threshold: float = ${between(rng, 1, 90)}.5) -> dict[str, float]:`,
      `    """Group the rows of one export by city and keep the sums above a threshold."""`,
      `    sums: dict[str, float] = {}`,
      `    with path.open(newline="", encoding="utf-8") as handle:`,
      `        for row in csv.DictReader(handle):`,
      `            sums[row["city"]] = sums.get(row["city"], 0.0) + float(row["price"])`,
      `    return {city: total for city, total in sums.items() if total >= threshold}`,
      ""
    );
  }
  return out.join("\n");
}

function markdownTables(rows: number, seed: number): string {
  const rng = seeded(seed);
  const lines = [
    "# Bestellübersicht",
    "",
    "| Nr | Kunde | Artikel | Menge | Preis |",
    "|----|-------|---------|------:|------:|"
  ];
  for (let i = 0; i < rows; i++) {
    lines.push(
      `| ${i + 1} | ${person(rng)} | ${pick(rng, PRODUCTS)} | ${between(rng, 1, 20)} | ${(between(rng, 500, 25_000) / 100).toFixed(2)} |`
    );
  }
  return lines.join("\n");
}

/** Text produced by people or ordinary tools that no machine-text rule may touch. */
export function readableFixtures(): Record<string, string> {
  const fixtures: Record<string, string> = {};
  for (const lang of Object.keys(LANGUAGES)) {
    fixtures[`prose-${lang}`] = paragraphs(lang, 40, 600, 11);
    fixtures[`unwrapped-${lang}`] = prose(lang, 12_000, 21);
  }
  fixtures["pdf-text-layer-de"] = Array.from(
    { length: 12 },
    (_, page) => `--- Seite ${page + 1} ---\n${prose("de", 4_000, 100 + page)}`
  ).join("\n\n");
  fixtures["unwrapped-markdown-zh"] = Array.from(
    { length: 30 },
    (_, i) => `- ${prose("zh", 1_500, 300 + i)}`
  ).join("\n");
  fixtures["csv"] = csv(400, ",", 31);
  fixtures["tsv"] = csv(400, "\t", 32);
  fixtures["csv-monthly-figures"] = figuresCsv(200, 33);
  fixtures["json-pretty"] = json(300, 41, 2);
  fixtures["json-compact-200k"] = json(1_100, 42, undefined);
  fixtures["logs"] = logs(1_500, 51, false);
  fixtures["logs-with-tokens"] = logs(1_500, 52, true);
  fixtures["typescript"] = typescriptSource(150, 61);
  fixtures["python"] = pythonSource(150, 62);
  fixtures["markdown-tables"] = markdownTables(300, 71);
  fixtures["markdown-rules"] =
    `${"-".repeat(300)}\n\n${"=".repeat(300)}\n\n${prose("en", 2_000, 5)}\n\n${"_".repeat(300)}`;
  fixtures["slug-list"] = Array.from({ length: 60 }, (_, i) => {
    const rng = seeded(700 + i);
    return `/blog/2025/${Array.from({ length: 7 }, () => pick(rng, LANGUAGES.en!.words)).join("-")}-edition-${between(rng, 2, 40)}-final-review-notes-for-the-board`;
  }).join("\n");
  fixtures["html-long-line"] = `<p>${Array.from(
    { length: 120 },
    (_, i) =>
      `<a href="/docs/${i}" title="Seite ${i}">${prose("de", 40, 800 + i)}</a> (siehe auch Abschnitt ${i + 1}; Stand=2025)`
  ).join(" ")}</p>`;
  fixtures["git-log"] = Array.from({ length: 80 }, (_, i) => {
    const rng = seeded(500 + i);
    return `commit ${randomHex(rng, 40)}\nAuthor: ${person(rng)} <dev@example.com>\nDate:   Tue Mar 4 12:${String(i % 60).padStart(2, "0")}:00 2026\n\n    ${sentence(rng, LANGUAGES.en!).trim()}\n`;
  }).join("\n");
  return fixtures;
}

/** Uniform bytes from `seeded`, so payload fixtures are the same on every run. */
function seededBytes(bytes: number, seed: number): Buffer {
  const rng = seeded(seed);
  const out = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) out[i] = Math.floor(rng() * 256);
  return out;
}

function base64Of(bytes: number, seed: number): string {
  return seededBytes(bytes, seed).toString("base64");
}

function wrapped(text: string, width: number): string {
  const lines: string[] = [];
  for (let at = 0; at < text.length; at += width) lines.push(text.slice(at, at + width));
  return lines.join("\n");
}

const MINIFIED_PROPERTIES = [
  "length",
  "push",
  "map",
  "filter",
  "value",
  "name",
  "type",
  "render",
  "state",
  "props",
  "children",
  "apply",
  "call",
  "bind",
  "prototype",
  "hasOwnProperty",
  "toString",
  "forEach",
  "indexOf",
  "slice"
];

/** One line of a bundler's output: short identifiers, no whitespace, operator-dense. */
function minifiedBundle(chars: number, seed: number): string {
  const rng = seeded(seed);
  const id = () =>
    `${pick(rng, "abcdefghijklmnopqrstuvwxyz$_".split(""))}${rng() > 0.6 ? pick(rng, "abcdefghijklmnopqrstuvwxyz0123456789".split("")) : ""}`;
  const prop = () => pick(rng, MINIFIED_PROPERTIES);
  const templates: Array<() => string> = [
    () =>
      `function ${id()}(${id()},${id()}){return ${id()}.${prop()}(${id()})+${between(rng, 1, 99)}}`,
    () => `var ${id()}=${id()}.${prop()}||{};`,
    () =>
      `${id()}.prototype.${prop()}=function(${id()}){if(!${id()})throw new Error("bad state");return this.${prop()}=${id()},this};`,
    () =>
      `for(var ${id()}=0;${id()}<${id()}.${prop()};${id()}++){${id()}[${id()}]&&${id()}(${id()}[${id()}])}`,
    () => `switch(${id()}){case ${between(rng, 0, 40)}:return!0;default:return!1}`,
    () => `${id()}=${id()}?${id()}.${prop()}:${between(rng, 0, 9)};`,
    () => `${id()}.${prop()}(function(${id()}){return ${id()}.${prop()}()}).then(${id()});`
  ];
  let out = '"use strict";';
  while (out.length < chars) out += pick(rng, templates)();
  return out;
}

/** SVG path data of a map: M, L and C commands with two-decimal coordinates. */
function svgPaths(paths: number, seed: number, oneLine: boolean): string {
  const rng = seeded(seed);
  const num = () => (between(rng, -50_000, 50_000) / 100).toFixed(2);
  const elements = Array.from({ length: paths }, (_, i) => {
    let d = `M${num()} ${num()}`;
    for (let segment = between(rng, 6, 20); segment > 0; segment--) {
      d +=
        rng() > 0.5
          ? `L${num()} ${num()}`
          : `C${num()} ${num()} ${num()} ${num()} ${num()} ${num()}`;
    }
    return `<path id="p${i}" d="${d}z" fill="#${randomHex(rng, 6)}"/>`;
  });
  const body = elements.join(oneLine ? "" : "\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">${oneLine ? "" : "\n"}${body}\n</svg>`;
}

function xxdDump(bytes: number, seed: number): string {
  const data = seededBytes(bytes, seed);
  const lines: string[] = [];
  for (let at = 0; at < data.length; at += 16) {
    const row = data.subarray(at, at + 16);
    const groups: string[] = [];
    for (let i = 0; i < row.length; i += 2) groups.push(row.subarray(i, i + 2).toString("hex"));
    const ascii = [...row].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${at.toString(16).padStart(8, "0")}: ${groups.join(" ")}  ${ascii}`);
  }
  return lines.join("\n");
}

/** Machine output with the kind the detector must name for it. */
export function machineFixtures(): Record<string, { text: string; kind: MachineTextKind }> {
  const blob = base64Of(300_000, 101);
  return {
    "base64-json-compact": {
      text: JSON.stringify({ name: "scan-0042.png", mime: "image/png", data: blob }),
      kind: "encoded"
    },
    "base64-json-pretty": {
      text: JSON.stringify({ name: "scan-0042.png", mime: "image/png", data: blob }, null, 2),
      kind: "encoded"
    },
    "base64-single-line": { text: blob, kind: "encoded" },
    "base64-mime-wrapped": { text: wrapped(blob, 76), kind: "encoded" },
    "base64-pem-wrapped": {
      text: `-----BEGIN CERTIFICATE-----\n${wrapped(base64Of(30_000, 102), 64)}\n-----END CERTIFICATE-----`,
      kind: "encoded"
    },
    "hex-single-line": { text: seededBytes(150_000, 103).toString("hex"), kind: "encoded" },
    "hex-wrapped": {
      text: wrapped(seededBytes(100_000, 104).toString("hex"), 64),
      kind: "encoded"
    },
    "hex-dump-xxd": { text: xxdDump(60_000, 105), kind: "encoded" },
    "data-uri-html": {
      text: `<!doctype html>\n<html><head><title>Export</title><style>body{margin:0}</style></head>\n<body><h1>Scan</h1><img alt="scan" src="data:image/png;base64,${blob}"></body></html>`,
      kind: "encoded"
    },
    "minified-js-200k": { text: minifiedBundle(200_000, 81), kind: "minified" },
    "svg-paths-lines": { text: svgPaths(1_200, 91, false), kind: "numeric" },
    "svg-paths-one-line": { text: svgPaths(1_200, 92, true), kind: "numeric" }
  };
}

/** A Markdown note with prose around one embedded picture. */
export function markdownWithImage(imageBytes: number): {
  text: string;
  proseBefore: string;
  proseAfter: string;
} {
  const proseBefore = prose("de", 2_500, 901);
  const proseAfter = prose("de", 2_500, 902);
  return {
    text: `# Protokoll Serverraum\n\n${proseBefore}\n\n![Grundriss](data:image/png;base64,${base64Of(imageBytes, 106)})\n\n${proseAfter}\n`,
    proseBefore,
    proseAfter
  };
}
