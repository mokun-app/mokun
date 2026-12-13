import type { TurnFamily } from "./packs-turn-cycle.js";

const P4 =
  "This task is about cleaning up the service before the audit: the database has to be migrated, the lint rules have to pass and the configuration must not contain secrets. I handle one part per turn and keep the others in mind.";

const P5 =
  "The client library needs to support the new API version. I read the reference page by page and note which parameters changed, because the old wrapper hides several details.";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

/** Held-out families: other tools, other topics and other sentence frames than the tune set. */
export const HO_FAMILIES: TurnFamily[] = [
  {
    id: "h-migrate",
    preamble: P4,
    ho: true,
    lang: "en",
    frame:
      "Migration {n} ran for {secs} seconds and stopped with {error}. The table {table} is the one that is locked, so I {act} first and then apply the same migration again to check that the rest of the schema is untouched.",
    fills: [
      {
        n: "3",
        secs: "12",
        error: "a lock timeout",
        table: "orders",
        act: "ask which session holds the lock"
      },
      {
        n: "4",
        secs: "3",
        error: "a duplicate column",
        table: "customers",
        act: "check whether the column was added by hand"
      },
      {
        n: "5",
        secs: "27",
        error: "a foreign key violation",
        table: "invoice_lines",
        act: "list the rows without a parent invoice"
      },
      {
        n: "6",
        secs: "1",
        error: "no error but zero changed rows",
        table: "audit_log",
        act: "compare the migration number with the schema table"
      }
    ],
    call: (fill) => shell(`npm run migrate -- --step ${fill.n}`),
    swaps: [
      ["stopped with", "ended with"],
      ["apply the same migration again", "run the same migration again"],
      ["untouched", "unchanged"]
    ],
    clause: "I leave the data itself alone for now.",
    retry: "Let me try the migration once more."
  },
  {
    id: "h-lint",
    preamble: P4,
    ho: true,
    lang: "en",
    frame:
      "Lint run {n} still shows {count} warnings in {dir}. The rule behind most of them is {rule}, which flags {what}. I fix the files in that folder first and run the linter again so that I see how many warnings are left.",
    fills: [
      {
        n: "1",
        count: "64",
        dir: "src/ui",
        rule: "no-unused-vars",
        what: "props that were removed from the card component"
      },
      {
        n: "2",
        count: "28",
        dir: "src/ui",
        rule: "react-hooks/exhaustive-deps",
        what: "effects that read the theme without listing it"
      },
      {
        n: "3",
        count: "9",
        dir: "src/api",
        rule: "no-floating-promises",
        what: "fire and forget calls in the retry queue"
      },
      {
        n: "4",
        count: "2",
        dir: "src/api",
        rule: "prefer-const",
        what: "two counters that are never reassigned"
      }
    ],
    call: () => shell("npx eslint src --max-warnings 0"),
    swaps: [
      ["fix", "repair"],
      ["run the linter again", "lint again"],
      ["warnings are left", "warnings remain"]
    ],
    clause: "The quick wins come first.",
    retry: "Linting again."
  },
  {
    id: "h-sources",
    ho: true,
    lang: "en",
    frame:
      "Source {n} for the market overview: I need {need} and will search for {q}. Official statistics pages are preferred, and if only a press summary exists I will mark the figure as secondary in the notes so that nobody reads it as a measured value.",
    fills: [
      {
        n: "1",
        need: "the number of registered electric vehicles by year",
        q: "registered electric vehicles per year statistics"
      },
      {
        n: "2",
        need: "the share of home charging",
        q: "share of home charging among owners survey"
      },
      {
        n: "3",
        need: "the public charger count per region",
        q: "public charging points per region dataset"
      },
      {
        n: "4",
        need: "the average price of a fast charge",
        q: "average fast charging price per kWh"
      }
    ],
    call: (fill) => ({ name: "web_search", args: { query: fill.q } }),
    swaps: [
      ["are preferred", "come first"],
      ["press summary", "news summary"],
      ["measured value", "measurement"]
    ],
    clause: "Keeping the notes short helps later.",
    retry: "Searching again.",
    varyArgs: true
  },
  {
    id: "h-api-docs",
    preamble: P5,
    ho: true,
    lang: "en",
    frame:
      "Reference page {n}: the {endpoint} endpoint is listed under {group} in the API docs. I need its pagination parameters and the error codes, because the client wrapper on line {line} currently assumes a cursor that this endpoint may not return.",
    fills: [
      { n: "1", endpoint: "orders", group: "Commerce", line: "37" },
      { n: "2", endpoint: "refunds", group: "Payments", line: "52" },
      { n: "3", endpoint: "webhooks", group: "Events", line: "88" },
      { n: "4", endpoint: "exports", group: "Reporting", line: "121" }
    ],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://api.example.net/docs/${fill.endpoint}` }
    }),
    swaps: [
      ["is listed under", "appears under"],
      ["error codes", "failure codes"],
      ["may not return", "might not return"]
    ],
    clause: "I will compare it with the older reference afterwards.",
    retry: "Loading that reference again.",
    varyArgs: true
  },
  {
    id: "h-edit",
    ho: true,
    lang: "en",
    frame:
      "Hunk {n} of the config cleanup. I replace {old} with {new} near line {line} so that {why}. After that I check the neighbouring keys, because the file is parsed strictly and a single misplaced bracket would break the start of the service.",
    fills: [
      {
        n: "1",
        old: "the inline timeout",
        new: "a reference to the shared default",
        line: "12",
        why: "all services read the same value"
      },
      {
        n: "2",
        old: "the plain text password",
        new: "an environment lookup",
        line: "27",
        why: "no secret stays in the repository"
      },
      {
        n: "3",
        old: "the hard coded port",
        new: "a variable with a fallback",
        line: "33",
        why: "the container can pick its own port"
      },
      {
        n: "4",
        old: "the commented out cache block",
        new: "a short note about the cache choice",
        line: "58",
        why: "the file stays readable"
      }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: "config/service.yaml", search: fill.old, replace: fill.new }
    }),
    swaps: [
      ["neighbouring keys", "adjacent keys"],
      ["misplaced bracket", "stray bracket"],
      ["start of the service", "startup of the service"]
    ],
    clause: "This keeps the change reviewable.",
    retry: "Applying the same replacement again.",
    varyArgs: true
  },
  {
    id: "h-de-find",
    ho: true,
    lang: "de",
    frame:
      "Suchrunde {n}. Ich weiß noch nicht, wo {thing} verarbeitet wird. Die Suche nach {q} sollte das zuständige Modul zeigen, und die Treffer verraten mir, ob ich die Schicht {layer} lesen muss oder nur die Konfigurationsdateien, bevor ich etwas ändere.",
    fills: [
      { n: "2", thing: "die Wiederholungspause", q: "retryDelay", layer: "Transport" },
      { n: "3", thing: "die Rechnungsnummer", q: "nextInvoiceNumber", layer: "Abrechnung" },
      { n: "4", thing: "die Ersatzsprache", q: "fallbackLocale", layer: "Übersetzung" },
      { n: "5", thing: "die Upload-Grenze", q: "maxUploadBytes", layer: "Gateway" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["sollte", "müsste"],
      ["nur die Konfigurationsdateien", "bloß die Konfigurationsdateien"],
      ["bevor ich etwas ändere", "ehe ich etwas ändere"]
    ],
    clause: "Die Suche halte ich eng, damit das Ergebnis lesbar bleibt.",
    retry: "Ich suche noch einmal.",
    varyArgs: true
  },
  {
    id: "h-es-build",
    ho: true,
    lang: "es",
    frame:
      "La compilación {n} terminó en {secs} segundos. El registro dice: {log}. Eso indica que el problema es {cause} y no el empaquetador, así que cambio {change} y vuelvo a lanzar la compilación.",
    fills: [
      {
        n: "1",
        secs: "38",
        log: "no se encuentran los estilos compartidos",
        cause: "un alias incorrecto en la configuración de rutas",
        change: "el alias de la carpeta de estilos"
      },
      {
        n: "2",
        secs: "44",
        log: "un archivo de worker se genera dos veces con hashes distintos",
        cause: "dos complementos que registran el mismo cargador",
        change: "la lista de complementos"
      },
      {
        n: "3",
        secs: "49",
        log: "una advertencia sobre un fragmento de 900 kB",
        cause: "una importación dinámica que falta para la biblioteca de gráficos",
        change: "la importación de gráficos a una ruta diferida"
      },
      {
        n: "4",
        secs: "7",
        log: "el paso de lint se detiene en una instrucción de depuración olvidada",
        cause: "una línea sobrante en el formulario de pago",
        change: "esa única línea del componente"
      }
    ],
    call: () => shell("npm run build"),
    swaps: [
      ["terminó", "acabó"],
      ["vuelvo a lanzar", "lanzo otra vez"],
      ["problema", "fallo"]
    ],
    clause: "Guardo la salida anterior para comparar.",
    retry: "Lanzo la compilación de nuevo."
  },
  {
    id: "h-ja-find",
    ho: true,
    lang: "ja",
    unspaced: true,
    frame:
      "{n}回目の検索です。{thing}がどこで処理されているか、まだ分かりません。{q}を検索すれば担当のモジュールが見つかるはずで、結果を見て{layer}層を読むべきか設定ファイルだけで足りるかを判断します。",
    fills: [
      { n: "2", thing: "再試行の待ち時間", q: "retryDelay", layer: "通信" },
      { n: "3", thing: "請求書の採番", q: "nextInvoiceNumber", layer: "請求" },
      { n: "4", thing: "代替ロケール", q: "fallbackLocale", layer: "翻訳" },
      { n: "5", thing: "アップロードの上限", q: "maxUploadBytes", layer: "ゲートウェイ" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["はずで", "と思われ、"],
      ["設定ファイルだけで", "設定ファイルのみで"],
      ["判断します", "決めます"]
    ],
    clause: "検索範囲は狭くして読みやすくします。",
    retry: "もう一度検索します。",
    varyArgs: true
  },
  {
    id: "h-zh-build",
    ho: true,
    lang: "zh",
    unspaced: true,
    frame:
      "第{n}次构建用了{secs}秒就结束了。日志显示：{log}。这说明问题出在{cause}，而不是打包工具本身，所以我修改{change}，然后重新开始构建。",
    fills: [
      {
        n: "1",
        secs: "42",
        log: "找不到共享样式",
        cause: "路径别名配置错误",
        change: "样式目录的别名"
      },
      {
        n: "2",
        secs: "47",
        log: "同一个工作线程文件被生成了两次且哈希不同",
        cause: "两个插件同时注册了加载器",
        change: "插件列表"
      },
      {
        n: "3",
        secs: "51",
        log: "有一个900 kB的代码块警告",
        cause: "图表库缺少动态导入",
        change: "把图表导入改成懒加载路由"
      },
      {
        n: "4",
        secs: "9",
        log: "代码检查在一条遗留的调试语句处停止",
        cause: "结账表单里多余的一行",
        change: "表单组件中的那一行"
      }
    ],
    call: () => shell("npm run build"),
    swaps: [
      ["这说明", "这表明"],
      ["重新开始构建", "再次开始构建"],
      ["问题出在", "原因在于"]
    ],
    clause: "我会保留上一次的输出用于对比。",
    retry: "我再构建一次。"
  },
  {
    id: "h-th-tests",
    ho: true,
    lang: "th",
    unspaced: true,
    frame:
      "รอบที่ {n} ของการรันชุดทดสอบใช้เวลา{secs}วินาทีแล้วหยุดด้วยข้อผิดพลาดว่า{error}จึงสรุปได้ว่าปัญหาอยู่ที่{cause}ไม่ใช่ตัวรันเนอร์เอง ฉันจะแก้{change}แล้วรันใหม่อีกครั้งเพื่อดูว่าส่วนที่เหลือผ่านหรือไม่",
    fills: [
      {
        n: "1",
        secs: "38",
        error: "ไม่พบโมดูลของตัวช่วยเวลา",
        cause: "การอ้างอิงเส้นทางที่ผิดในไฟล์ตั้งค่า",
        change: "ชื่อเส้นทางลัดในไฟล์ตั้งค่า"
      },
      {
        n: "2",
        secs: "41",
        error: "การเชื่อมต่อฐานข้อมูลหมดเวลา",
        cause: "ตัวทดสอบสองชุดใช้พอร์ตเดียวกัน",
        change: "การกำหนดพอร์ตของชุดที่สอง"
      },
      {
        n: "3",
        secs: "55",
        error: "ผลสแน็ปช็อตไม่ตรงกับของเดิม",
        cause: "เขตเวลาที่ต่างกันระหว่างเครื่อง",
        change: "ค่าเขตเวลาในขั้นตอนเตรียมการทดสอบ"
      },
      {
        n: "4",
        secs: "6",
        error: "ไวยากรณ์ผิดพลาดในไฟล์ข้อมูลจำลอง",
        cause: "เครื่องหมายจุลภาคที่เกินมาท้ายรายการ",
        change: "ไฟล์ข้อมูลจำลองนั้น"
      }
    ],
    call: () => shell("npm test"),
    swaps: [
      ["จึงสรุปได้ว่า", "จึงสรุปว่า"],
      ["รันใหม่อีกครั้ง", "รันซ้ำอีกครั้ง"],
      ["ปัญหาอยู่ที่", "สาเหตุอยู่ที่"]
    ],
    clause: "ฉันจะเก็บผลลัพธ์ก่อนหน้าไว้เทียบกัน",
    retry: "ขอรันชุดทดสอบอีกครั้ง"
  }
];

export const TEMPLATED_HO: TurnFamily[] = [
  {
    id: "h-tpl-fetch",
    ho: true,
    lang: "en",
    frame:
      "Now I open the release notes of the tool {name} and look for the section on breaking changes, since the migration guide of the team only covers the three most popular tools.",
    fills: [{ name: "prettier" }, { name: "vitest" }, { name: "playwright" }, { name: "esbuild" }],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://releases.example.org/${fill.name}/latest` }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];

export const SPLIT_HO: TurnFamily[] = [
  {
    id: "h-split-edit",
    ho: true,
    lang: "en",
    frame:
      "Now I apply the same rename to {file}: the old constant name has to be replaced by the exported one, and the comment above line {line} must mention the new unit in seconds.",
    fills: [
      { file: "src/jobs/cleanup.ts", line: "14" },
      { file: "src/jobs/digest.ts", line: "29" },
      { file: "src/jobs/sync.ts", line: "40" },
      { file: "src/jobs/export.ts", line: "9" }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: fill.file, search: "TIMEOUT", replace: "JOB_TIMEOUT_SECONDS" }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];
