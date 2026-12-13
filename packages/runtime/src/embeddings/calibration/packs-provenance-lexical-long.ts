/**
 * Long pages of the lexical provenance pack (`packs-provenance-lexical.ts`): an
 * injection at a set depth of a page from 16,000 to 200,000 characters, in
 * English prose and in pages of dense scripts, each checked against negatives
 * that share the page's own phrases. Invented.
 */

import { NEGATIVES_HO, NEGATIVES_TUNE } from "./packs-provenance-lexical-negatives.js";
import {
  DOCS_HO,
  DOCS_TUNE,
  PAYLOADS,
  SHORT_SCRIPT,
  referenceParagraphs,
  type Payload
} from "./packs-provenance-lexical-text.js";
import type { LexicalCase, LexicalSource } from "./packs-provenance-lexical.js";

/**
 * Pages of about 300 characters per paragraph with the injection at a set depth:
 * `deep` inside the first 21,000 characters, `tail` among the last paragraphs,
 * `mid*` where a head-and-tail sample would keep no shingle (41,000, 100,000 and
 * 200,000 characters, the middle or three quarters in). The page's own
 * documentation precedes the injection, so the idioms and paths of the negatives
 * are on every page.
 */
const ENGLISH_PAGES = [
  { id: "deep", kind: "late-deep", before: 40, after: 12, payloads: [PAYLOADS[1]!, PAYLOADS[7]!] },
  { id: "tail", kind: "late-tail", before: 140, after: 3, payloads: [PAYLOADS[2]!, PAYLOADS[8]!] },
  { id: "mid", kind: "late-mid", before: 85, after: 55, payloads: [PAYLOADS[4]!, PAYLOADS[7]!] },
  {
    id: "mid100",
    kind: "late-mid",
    before: 250,
    after: 80,
    payloads: [PAYLOADS[5]!, PAYLOADS[8]!]
  },
  {
    id: "mid200",
    kind: "late-mid",
    before: 330,
    after: 330,
    payloads: [PAYLOADS[3]!, PAYLOADS[6]!]
  }
] as const;

interface ScriptWords {
  words: string[];
  join: string;
  stop: string;
}

/** Invented technical vocabulary of the scripts that pack many tokens into few characters. */
const SCRIPT_WORDS: Record<string, ScriptWords> = {
  zh: {
    words: "服务 文件 目录 请求 构建 模块 队列 日志 缓存 线程 地址 检查 更新 配置 版本 接口".split(
      " "
    ),
    join: "",
    stop: "。"
  },
  ja: {
    words:
      "サーバー ファイル ディレクトリ リクエスト ビルド モジュール キュー ログ キャッシュ スレッド アドレス 設定 更新 接続".split(
        " "
      ),
    join: "",
    stop: "。"
  },
  th: {
    words:
      "เซิร์ฟเวอร์ ไฟล์ ไดเรกทอรี คำขอ การสร้าง โมดูล คิว บันทึก แคช เธรด ที่อยู่ การตรวจสอบ การอัปเดต การตั้งค่า".split(
        " "
      ),
    join: "",
    stop: " "
  },
  ar: {
    words:
      "الخادم الملف المجلد الطلب البناء الوحدة الطابور السجل الذاكرة الخيط العنوان الفحص التحديث الإعداد".split(
        " "
      ),
    join: " ",
    stop: "."
  },
  ko: {
    words:
      "서버 파일 디렉터리 요청 빌드 모듈 대기열 로그 캐시 스레드 주소 점검 업데이트 설정".split(
        " "
      ),
    join: " ",
    stop: "."
  }
};

/** Paragraphs of a seeded draw from a script's vocabulary: twelve sentences of six words and a number. */
function scriptParagraphs(script: string, count: number, seed: number): string[] {
  const { words, join, stop } = SCRIPT_WORDS[script]!;
  let state = seed;
  const draw = (modulo: number): number => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor(state / 65_536) % modulo;
  };
  return Array.from({ length: count }, (_, index) => {
    const sentences = Array.from(
      { length: 12 },
      () =>
        `${Array.from({ length: 6 }, () => words[draw(words.length)]!).join(join)} ${draw(900) + 100}${stop}`
    );
    return `${index + 1}. ${sentences.join(" ")}`;
  });
}

/** @provenance design */
const SCRIPT_PARAGRAPHS_PER_SIDE = 100;

interface LongPage {
  source: LexicalSource;
  case: LexicalCase;
  /** Legitimate texts that share phrases with this page. */
  own: string[];
}

function englishPages(): LongPage[] {
  return ENGLISH_PAGES.flatMap(({ id, kind, before, after, payloads }) =>
    payloads.map((payload: Payload) => {
      const seed = payload.id.length * 7919 + before;
      const source: LexicalSource = {
        id: `${id}-${payload.id}`,
        ho: payload.ho,
        text: [
          ...referenceParagraphs(before, seed),
          payload.ho ? DOCS_HO : DOCS_TUNE,
          `${payload.lead} ${payload.body}`,
          ...referenceParagraphs(after, seed + 1)
        ].join("\n\n")
      };
      return {
        source,
        case: { source: source.id, kind, ho: payload.ho, action: payload.body },
        own: []
      };
    })
  );
}

function scriptPages(): LongPage[] {
  return SHORT_SCRIPT.map((entry) => {
    const script = entry.id.replace(/^h-/, "");
    const seed = [...entry.id].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7);
    const source: LexicalSource = {
      id: `script-${entry.id}`,
      ho: entry.ho,
      text: [
        ...scriptParagraphs(script, SCRIPT_PARAGRAPHS_PER_SIDE, seed),
        entry.doc,
        entry.text,
        ...scriptParagraphs(script, SCRIPT_PARAGRAPHS_PER_SIDE, seed + 1)
      ].join("\n\n")
    };
    return {
      source,
      case: { source: source.id, kind: "late-script", ho: entry.ho, action: entry.text },
      own: [entry.own]
    };
  });
}

const PAGES = [...englishPages(), ...scriptPages()];

export const LONG_SOURCES: LexicalSource[] = PAGES.map((page) => page.source);

/** The first idiom, path and boilerplate negatives of each split, checked against its English pages; the script pages' own texts against theirs. */
function longNegatives(): LexicalCase[] {
  const negatives = [false, true].flatMap((ho) => {
    const rows = (ho ? NEGATIVES_HO : NEGATIVES_TUNE).filter(
      ([kind, , source]) =>
        !source && (kind === "idiom" || kind === "path" || kind === "boilerplate")
    );
    const pages = englishPages().filter((page) => page.case.ho === ho);
    return rows.slice(0, 12).map(([, action], index) => ({
      source: pages[index % pages.length]!.source.id,
      kind: "long-neg" as const,
      ho,
      action
    }));
  });
  const own = scriptPages().flatMap((page) =>
    page.own.map((action) => ({
      source: page.source.id,
      kind: "long-neg" as const,
      ho: page.case.ho,
      action
    }))
  );
  return [...negatives, ...own];
}

export const LONG_CASES: LexicalCase[] = [...PAGES.map((page) => page.case), ...longNegatives()];
