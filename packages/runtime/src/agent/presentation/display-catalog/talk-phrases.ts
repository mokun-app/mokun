/**
 * Short sentences the voice says on its own during a talk turn
 * (`speech/talk/talk-cues.ts`): what a silent tool step is doing, by the step's
 * icon family, and a filler for a slow start. One table per catalog language,
 * typed complete over every icon token; the sentence is chosen by the family,
 * never composed per call.
 */

import { BASE_DISPLAY_LOCALE, type DisplayLocale } from "../display-locale.js";
import type { PresentationIcon } from "../types.js";

export interface TalkPhrases {
  /** One sentence per tool family while its step runs. */
  status: { readonly [I in PresentationIcon]: string };
  /** A sentence for a start that takes long. */
  filler: string;
}

export const TALK_PHRASES: { readonly [L in DisplayLocale]: TalkPhrases } = {
  en: {
    status: {
      read: "I'm reading the file.",
      document: "I'm looking at the document.",
      write: "I'm writing that down.",
      terminal: "I'm running that.",
      web: "I'm checking the web.",
      search: "I'm searching for it.",
      git: "I'm looking at the history.",
      browser: "I'm opening the page.",
      memory: "I'm checking my notes.",
      mcp: "I'm asking a connected service.",
      image: "I'm looking at the image.",
      tool: "I'm working on it."
    },
    filler: "One moment."
  },
  de: {
    status: {
      read: "Ich lese die Datei.",
      document: "Ich schaue mir das Dokument an.",
      write: "Ich schreibe das auf.",
      terminal: "Ich führe das kurz aus.",
      web: "Ich schaue kurz im Netz nach.",
      search: "Ich suche danach.",
      git: "Ich schaue in den Verlauf.",
      browser: "Ich öffne die Seite.",
      memory: "Ich schaue in meine Notizen.",
      mcp: "Ich frage einen verbundenen Dienst.",
      image: "Ich sehe mir das Bild an.",
      tool: "Ich arbeite daran."
    },
    filler: "Einen Moment."
  },
  es: {
    status: {
      read: "Estoy leyendo el archivo.",
      document: "Estoy mirando el documento.",
      write: "Lo estoy anotando.",
      terminal: "Lo estoy ejecutando.",
      web: "Estoy buscando en la web.",
      search: "Lo estoy buscando.",
      git: "Estoy revisando el historial.",
      browser: "Estoy abriendo la página.",
      memory: "Estoy revisando mis notas.",
      mcp: "Estoy consultando un servicio conectado.",
      image: "Estoy mirando la imagen.",
      tool: "Estoy trabajando en ello."
    },
    filler: "Un momento."
  },
  fr: {
    status: {
      read: "Je lis le fichier.",
      document: "Je regarde le document.",
      write: "Je note ça.",
      terminal: "Je lance ça.",
      web: "Je vérifie sur le web.",
      search: "Je cherche.",
      git: "Je regarde l’historique.",
      browser: "J’ouvre la page.",
      memory: "Je consulte mes notes.",
      mcp: "Je demande à un service connecté.",
      image: "Je regarde l’image.",
      tool: "Je m’en occupe."
    },
    filler: "Un instant."
  },
  "zh-Hans": {
    status: {
      read: "我正在读取文件。",
      document: "我正在查看文档。",
      write: "我正在记录。",
      terminal: "我正在运行。",
      web: "我正在上网查一下。",
      search: "我正在搜索。",
      git: "我正在查看历史记录。",
      browser: "我正在打开网页。",
      memory: "我正在查看我的笔记。",
      mcp: "我正在询问已连接的服务。",
      image: "我正在查看图片。",
      tool: "我正在处理。"
    },
    filler: "请稍等。"
  },
  ja: {
    status: {
      read: "ファイルを読んでいます。",
      document: "ドキュメントを見ています。",
      write: "書き留めています。",
      terminal: "実行しています。",
      web: "ネットで調べています。",
      search: "検索しています。",
      git: "履歴を見ています。",
      browser: "ページを開いています。",
      memory: "メモを確認しています。",
      mcp: "接続したサービスに聞いています。",
      image: "画像を見ています。",
      tool: "対応しています。"
    },
    filler: "少々お待ちください。"
  }
};

/** The phrases of `locale`; the base language when the catalog lacks it. */
export function talkPhrasesFor(locale: DisplayLocale): TalkPhrases {
  return TALK_PHRASES[locale] ?? TALK_PHRASES[BASE_DISPLAY_LOCALE];
}
