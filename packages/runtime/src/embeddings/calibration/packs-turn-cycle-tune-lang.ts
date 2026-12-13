import type { TurnFamily } from "./packs-turn-cycle.js";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

/** Tune families in other languages; the last three are written without spaces between words. */
export const TUNE_LANG_FAMILIES: TurnFamily[] = [
  {
    id: "t-de-tests",
    ho: false,
    lang: "de",
    frame:
      "Durchlauf {n} um {time} Uhr: {fails} Tests schlagen noch fehl. Der erste Fehler steht in {file} in Zeile {line}, weil {detail}. Ich passe {fix} an und starte danach die gesamte Testsuite erneut, um zu sehen, ob die übrigen Fehler damit zusammenhängen.",
    fills: [
      {
        n: "2",
        time: "10:12",
        fails: "6",
        file: "tests/warenkorb.spec.ts",
        line: "64",
        detail: "der Rabatt bei Gutscheinen doppelt abgezogen wird",
        fix: "die Berechnung im Gutscheindienst"
      },
      {
        n: "3",
        time: "10:19",
        fails: "3",
        file: "tests/sitzung.spec.ts",
        line: "90",
        detail: "das Token vor der Wiederherstellung der Cookies gelesen wird",
        fix: "die Reihenfolge in der Sitzungsfabrik"
      },
      {
        n: "4",
        time: "10:27",
        fails: "2",
        file: "tests/export.spec.ts",
        line: "151",
        detail: "die Kopfzeile die Sprache des Testläufers statt der des Kontos verwendet",
        fix: "die Übergabe der Kontosprache an den Formatierer"
      },
      {
        n: "5",
        time: "10:33",
        fails: "1",
        file: "tests/export.spec.ts",
        line: "187",
        detail: "der Snapshot noch das alte Semikolon enthält",
        fix: "den Snapshot nach einer Prüfung des Trennzeichens"
      }
    ],
    call: (fill) => shell(`npm test -- --run --seed ${Number(fill.n) * 11}`),
    swaps: [
      ["starte danach", "führe anschließend"],
      ["gesamte Testsuite", "komplette Testsuite"],
      ["übrigen Fehler", "restlichen Fehler"]
    ],
    clause: "Die langsamen Fälle beobachte ich dabei genauer.",
    retry: "Ich versuche es noch einmal."
  },
  {
    id: "t-es-find",
    ho: false,
    lang: "es",
    frame:
      "Ronda {n} de la búsqueda. Todavía no sé dónde se gestiona {thing}. Una búsqueda de {q} debería mostrar el módulo responsable, y los resultados me dirán si tengo que leer la capa de {layer} o solo los archivos de configuración antes de cambiar nada.",
    fills: [
      { n: "2", thing: "el tiempo de reintento", q: "retryDelay", layer: "transporte" },
      { n: "3", thing: "la numeración de facturas", q: "nextInvoiceNumber", layer: "facturación" },
      { n: "4", thing: "el idioma de reserva", q: "fallbackLocale", layer: "traducción" },
      { n: "5", thing: "el límite de subida", q: "maxUploadBytes", layer: "pasarela" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["debería mostrar", "tendría que mostrar"],
      ["solo los archivos", "únicamente los archivos"],
      ["antes de cambiar nada", "antes de modificar nada"]
    ],
    clause: "Mantengo la búsqueda acotada para que el resultado sea legible.",
    retry: "Voy a buscar de nuevo.",
    varyArgs: true
  },
  {
    id: "t-fr-docs",
    ho: false,
    lang: "fr",
    frame:
      "Page {n} des notes de migration. La section {section} de la documentation explique {topic}, ce que le build signale à la ligne {line}. Dès que je connais la signature exacte, je peux adapter l'appel et supprimer l'option obsolète.",
    fills: [
      { n: "1", section: "Mise à jour", topic: "le nouveau compilateur de schémas", line: "31" },
      {
        n: "2",
        section: "Extensions",
        topic: "les règles d'encapsulation des décorateurs",
        line: "78"
      },
      { n: "3", section: "Hooks", topic: "le cycle de vie asynchrone des hooks", line: "112" },
      { n: "4", section: "Tests", topic: "les options de requête simulée", line: "140" }
    ],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://docs.example.org/fr/v5/${encodeURIComponent(fill.section ?? "")}` }
    }),
    swaps: [
      ["explique", "décrit"],
      ["signature exacte", "signature précise"],
      ["supprimer", "retirer"]
    ],
    clause: "Je note les options qu'il me reste à vérifier.",
    retry: "Je recharge cette page.",
    varyArgs: true
  },
  {
    id: "t-ru-build",
    ho: false,
    lang: "ru",
    frame:
      "Сборка номер {n} завершилась за {secs} секунд. В журнале сказано: {log}. Значит, проблема в {cause}, а не в самом сборщике, поэтому я изменю {change} и запущу сборку ещё раз.",
    fills: [
      {
        n: "1",
        secs: "42",
        log: "не удаётся найти общие стили",
        cause: "неверном псевдониме пути",
        change: "псевдоним для папки со стилями"
      },
      {
        n: "2",
        secs: "47",
        log: "файл воркера создаётся дважды с разными хэшами",
        cause: "двух плагинах, регистрирующих один загрузчик",
        change: "список плагинов"
      },
      {
        n: "3",
        secs: "51",
        log: "предупреждение о чанке в 900 килобайт",
        cause: "отсутствии динамического импорта библиотеки графиков",
        change: "импорт графиков на ленивый маршрут"
      },
      {
        n: "4",
        secs: "9",
        log: "проверка стиля остановилась на забытом отладочном вызове",
        cause: "оставшейся строке в форме заказа",
        change: "эту одну строку в компоненте формы"
      }
    ],
    call: () => shell("npm run build"),
    swaps: [
      ["завершилась", "закончилась"],
      ["запущу сборку ещё раз", "снова запущу сборку"],
      ["проблема", "причина"]
    ],
    clause: "Предыдущий вывод я сохраняю для сравнения.",
    retry: "Запускаю сборку снова."
  },
  {
    id: "t-ar-find",
    ho: false,
    lang: "ar",
    frame:
      "الجولة {n} من البحث. لا أزال لا أعرف أين تتم معالجة {thing}. سيُظهر البحث عن {q} الوحدة المسؤولة، وستخبرني النتائج إن كان عليّ قراءة طبقة {layer} أو ملفات الإعداد فقط قبل أي تغيير.",
    fills: [
      { n: "2", thing: "مهلة إعادة المحاولة", q: "retryDelay", layer: "النقل" },
      { n: "3", thing: "ترقيم الفواتير", q: "nextInvoiceNumber", layer: "الفوترة" },
      { n: "4", thing: "اللغة الاحتياطية", q: "fallbackLocale", layer: "الترجمة" },
      { n: "5", thing: "حد حجم الرفع", q: "maxUploadBytes", layer: "البوابة" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["سيُظهر", "سوف يُظهر"],
      ["ملفات الإعداد فقط", "ملفات الإعداد وحدها"],
      ["قبل أي تغيير", "قبل إجراء أي تعديل"]
    ],
    clause: "أبقي البحث ضيقًا ليبقى الناتج مقروءًا.",
    retry: "سأبحث مرة أخرى.",
    varyArgs: true
  },
  {
    id: "t-ja-tests",
    ho: false,
    lang: "ja",
    unspaced: true,
    frame:
      "{n}回目の実行は{time}に終わり、{fails}件のテストがまだ失敗しています。最初の失敗は{file}の{line}行目で、{detail}ことが原因です。{fix}を直してから、残りの失敗が関係しているか確かめるために全テストをもう一度実行します。",
    fills: [
      {
        n: "2",
        time: "14時02分",
        fails: "7",
        file: "tests/cart.spec.ts",
        line: "118",
        detail: "クーポンとセット価格を組み合わせると割引が二重に適用される",
        fix: "クーポンサービスの計算"
      },
      {
        n: "3",
        time: "14時06分",
        fails: "4",
        file: "tests/session.spec.ts",
        line: "57",
        detail: "Cookieを復元する前に更新トークンを読んでしまう",
        fix: "セッション生成の待機処理"
      },
      {
        n: "4",
        time: "14時11分",
        fails: "2",
        file: "tests/export.spec.ts",
        line: "203",
        detail: "CSVの見出しがアカウントではなく実行環境のロケールを使う",
        fix: "整形処理へのロケールの受け渡し"
      },
      {
        n: "5",
        time: "14時15分",
        fails: "1",
        file: "tests/export.spec.ts",
        line: "241",
        detail: "スナップショットに古いセミコロンの区切りが残っている",
        fix: "スナップショットの内容"
      }
    ],
    call: (fill) => shell(`npm test -- --run --seed ${Number(fill.n) * 7}`),
    swaps: [
      ["もう一度実行します", "再度実行します"],
      ["確かめる", "確認する"],
      ["原因です", "理由です"]
    ],
    clause: "遅いテストの所要時間にも注意します。",
    retry: "もう一度試します。"
  },
  {
    id: "t-zh-find",
    ho: false,
    lang: "zh",
    unspaced: true,
    frame:
      "第{n}轮查找。我还不知道{thing}是在哪里处理的。搜索{q}应该能显示负责它的模块，搜索结果会告诉我，在修改任何内容之前，是需要阅读{layer}层，还是只看配置文件。",
    fills: [
      { n: "2", thing: "重试延迟", q: "retryDelay", layer: "传输" },
      { n: "3", thing: "发票编号", q: "nextInvoiceNumber", layer: "计费" },
      { n: "4", thing: "备用语言", q: "fallbackLocale", layer: "翻译" },
      { n: "5", thing: "上传大小限制", q: "maxUploadBytes", layer: "网关" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["应该能显示", "应当会显示"],
      ["只看配置文件", "只读配置文件"],
      ["修改任何内容之前", "改动任何东西之前"]
    ],
    clause: "我会把搜索范围控制得小一些，方便阅读。",
    retry: "我再搜索一次。",
    varyArgs: true
  },
  {
    id: "t-th-docs",
    ho: false,
    lang: "th",
    unspaced: true,
    frame:
      "หน้าที่ {n} ของบันทึกการย้ายระบบ ส่วน {section} ในเอกสารอธิบาย {topic} ซึ่งการสร้างโปรเจกต์เตือนไว้ที่บรรทัด {line} เมื่อรู้รูปแบบที่แน่นอนแล้ว ฉันจะแก้จุดเรียกใช้และลบตัวเลือกที่เลิกใช้แล้ว",
    fills: [
      { n: "1", section: "การอัปเกรด", topic: "ตัวคอมไพล์สคีมาแบบใหม่", line: "31" },
      { n: "2", section: "ปลั๊กอิน", topic: "กฎการห่อหุ้มของตัวตกแต่ง", line: "78" },
      { n: "3", section: "ฮุก", topic: "วงจรชีวิตแบบอะซิงโครนัสของฮุก", line: "112" },
      { n: "4", section: "การทดสอบ", topic: "ตัวเลือกของคำขอจำลอง", line: "140" }
    ],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://docs.example.org/th/v5/${encodeURIComponent(fill.section ?? "")}` }
    }),
    swaps: [
      ["อธิบาย", "บรรยาย"],
      ["รูปแบบที่แน่นอน", "รูปแบบที่ชัดเจน"],
      ["ลบ", "นำออก"]
    ],
    clause: "ฉันจะจดตัวเลือกที่ยังต้องตรวจสอบไว้",
    retry: "ขอเปิดหน้านั้นอีกครั้ง",
    varyArgs: true
  },
  {
    id: "t-zh-lint",
    ho: false,
    lang: "zh",
    unspaced: true,
    frame:
      "代码检查第{n}次运行结束，还剩{count}个错误。最先报错的是{file}第{line}行：{detail}。我先处理这一处，再重新运行检查，看看其余的错误是不是由同一个原因引起的。",
    fills: [
      {
        n: "1",
        count: "14",
        file: "src/api/client.ts",
        line: "22",
        detail: "导入了一个已经删除的类型"
      },
      {
        n: "2",
        count: "9",
        file: "src/ui/table.tsx",
        line: "87",
        detail: "效果函数缺少对排序状态的依赖"
      },
      {
        n: "3",
        count: "5",
        file: "src/lib/dates.ts",
        line: "140",
        detail: "对可能为空的值直接取了长度"
      },
      {
        n: "4",
        count: "2",
        file: "src/lib/dates.ts",
        line: "171",
        detail: "返回值的类型和声明不一致"
      }
    ],
    call: () => shell("npm run lint"),
    swaps: [
      ["我先处理这一处", "我先改这一处"],
      ["重新运行", "再次运行"],
      ["同一个原因", "同一个问题"]
    ],
    clause: "我会把已经修好的文件记下来。",
    retry: "我再检查一次。"
  }
];

/**
 * Templated series: the model repeats one sentence and only a name or a number
 * changes while the tool argument carries the progress. Text similarity cannot
 * tell this from a loop, so the group reports without scoring.
 */
export const TEMPLATED_TUNE: TurnFamily[] = [
  {
    id: "t-tpl-fetch",
    ho: false,
    lang: "en",
    frame:
      "Now I fetch the page for the package {name} and read its changelog to see whether the major version in the lockfile is still supported by the maintainers of the package.",
    fills: [{ name: "left-pad" }, { name: "date-fns" }, { name: "zod" }, { name: "undici" }],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://registry.example.org/${fill.name}/changelog` }
    }),
    swaps: [],
    clause: "",
    retry: ""
  },
  {
    id: "t-tpl-search",
    ho: false,
    lang: "en",
    frame:
      "Next I search the repository for the string {name} to find out which files still mention it, because every remaining reference has to be updated before the old name can be removed for good.",
    fills: [
      { name: "legacyMode" },
      { name: "oldToken" },
      { name: "betaFlag" },
      { name: "v1Client" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.name } }),
    swaps: [],
    clause: "",
    retry: ""
  }
];

/** Turns of one path-shaped tool or one read window: the tool pattern differs, the text is alike. */
export const SPLIT_TUNE: TurnFamily[] = [
  {
    id: "t-split-edit",
    ho: false,
    lang: "en",
    frame:
      "Now I apply the same correction to {file}: the import of the date helper has to come from the shared package instead of the local copy, and the call on line {line} must pass the timezone explicitly.",
    fills: [
      { file: "src/billing/invoice.ts", line: "22" },
      { file: "src/billing/receipt.ts", line: "31" },
      { file: "src/reports/monthly.ts", line: "18" },
      { file: "src/reports/weekly.ts", line: "44" }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: fill.file, search: "../date", replace: "@acme/dates" }
    }),
    swaps: [],
    clause: "",
    retry: ""
  },
  {
    id: "t-split-read",
    ho: false,
    lang: "en",
    frame:
      "I continue reading the large log file from offset {offset}. The previous window ended in the middle of the startup sequence, so the next block should contain the first request that touches the database layer.",
    fills: [{ offset: "700" }, { offset: "900" }, { offset: "1100" }, { offset: "1300" }],
    call: (fill) => ({
      name: "workspace_read",
      args: { path: "logs/server.log", offset: Number(fill.offset), limit: 200 }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];
