/**
 * Short sentences the voice says on its own during a talk turn
 * (`speech/talk/talk-cues.ts`): what a silent tool step is doing, by the step's
 * icon family, and a filler for a slow start. One table per catalog language,
 * typed complete over every icon token; the sentence is chosen by the family,
 * never composed per call.
 */

import { BASE_DISPLAY_LOCALE, type DisplayLocale } from "../../../utils/display-locale.js";
import type { PresentationIcon } from "../../../contracts/presentation-types.js";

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
      read: "Ich lese kurz die Datei.",
      document: "Ich schaue mir das Dokument an.",
      write: "Ich halte das kurz fest.",
      terminal: "Ich führe das kurz aus.",
      web: "Ich schaue kurz im Netz nach.",
      search: "Ich suche kurz danach.",
      git: "Ich schaue kurz in den Verlauf.",
      browser: "Ich öffne kurz die Seite.",
      memory: "Ich schaue in meine Notizen.",
      mcp: "Ich frage kurz den verbundenen Dienst.",
      image: "Ich schaue mir das Bild an.",
      tool: "Ich kümmere mich darum."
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
      read: "我看一下文件。",
      document: "我看一下这份文档。",
      write: "我把这记下来。",
      terminal: "我跑一下看看。",
      web: "我上网查一下。",
      search: "我搜一下。",
      git: "我看一下历史记录。",
      browser: "我打开网页看看。",
      memory: "我翻一下笔记。",
      mcp: "我问一下已连接的服务。",
      image: "我看一下这张图片。",
      tool: "我这就处理。"
    },
    filler: "稍等一下。"
  },
  ja: {
    status: {
      read: "ファイルを確認しています。",
      document: "ドキュメントを確認しています。",
      write: "書き留めています。",
      terminal: "実行しています。",
      web: "Web で調べています。",
      search: "探しています。",
      git: "履歴を確認しています。",
      browser: "ページを開いています。",
      memory: "メモを確認しています。",
      mcp: "連携中のサービスに確認しています。",
      image: "画像を確認しています。",
      tool: "進めています。"
    },
    filler: "少々お待ちください。"
  }
};

/** The phrases of `locale`; the base language when the catalog lacks it. */
export function talkPhrasesFor(locale: DisplayLocale): TalkPhrases {
  return TALK_PHRASES[locale] ?? TALK_PHRASES[BASE_DISPLAY_LOCALE];
}
