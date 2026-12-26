import type { TurnFamily } from "./packs-turn-cycle.js";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

/** Held-out families in other languages; the last three are written without spaces between words. */
export const HO_LANG_FAMILIES: TurnFamily[] = [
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
