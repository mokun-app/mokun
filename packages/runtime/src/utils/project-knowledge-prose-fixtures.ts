/**
 * Invented prose in nine scripts from a seeded generator. Test support for
 * `project-knowledge-machine-text`.
 */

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

export type Random = () => number;
export const pick = <T>(rng: Random, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)]!;
export const between = (rng: Random, low: number, high: number): number =>
  low + Math.floor(rng() * (high - low + 1));

interface Language {
  words: readonly string[];
  /** Joins words of one clause: "" for scripts written without spaces. */
  glue: string;
  comma: string;
  stop: string;
}

export const LANGUAGES: Record<string, Language> = {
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

export function sentence(rng: Random, language: Language): string {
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
export function paragraphs(lang: string, count: number, chars: number, seed: number): string {
  return Array.from({ length: count }, (_, i) => prose(lang, chars, seed + i)).join("\n\n");
}
