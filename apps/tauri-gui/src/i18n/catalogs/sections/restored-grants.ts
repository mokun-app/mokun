/** Settings › Backup › "Folders from the backup": folder access a restore left off. */

import type { SectionCatalogs } from "../section.js";

const en = {
  title: "Folders from the backup",
  subtitle: "Off until you allow them on {{device}}.",
  allow: "Allow",
  allowAll: "Allow all",
  dontAllow: "Don't allow",
  readOnly: "Read-only",
  readWrite: "Read & write",
  memory: "Memory",
  project: "Project",
  design: "Design",
  chat: "Chat",
  untitledChat: "Untitled chat",
  remembered: "Remembered folders"
} as const;

export const restoredGrants: SectionCatalogs<typeof en> = {
  en,
  de: {
    title: "Ordner aus dem Backup",
    subtitle: "Aus, bis du sie auf {{device}} erlaubst.",
    allow: "Erlauben",
    allowAll: "Alle erlauben",
    dontAllow: "Nicht erlauben",
    readOnly: "Schreibgeschützt",
    readWrite: "Lesen & Schreiben",
    memory: "Erinnerungen",
    project: "Projekt",
    design: "Design",
    chat: "Chat",
    untitledChat: "Unbenannter Chat",
    remembered: "Gemerkte Ordner"
  },
  es: {
    title: "Carpetas de la copia de seguridad",
    subtitle: "Desactivadas hasta que las permitas en {{device}}.",
    allow: "Permitir",
    allowAll: "Permitir todo",
    dontAllow: "No permitir",
    readOnly: "Solo lectura",
    readWrite: "Leer y escribir",
    memory: "Memoria",
    project: "Proyecto",
    design: "Diseño",
    chat: "Chat",
    untitledChat: "Chat sin título",
    remembered: "Carpetas recordadas"
  },
  fr: {
    title: "Dossiers de la sauvegarde",
    subtitle: "Désactivés jusqu’à ce que vous les autorisiez sur {{device}}.",
    allow: "Autoriser",
    allowAll: "Tout autoriser",
    dontAllow: "Ne pas autoriser",
    readOnly: "Lecture seule",
    readWrite: "Lecture et écriture",
    memory: "Mémoire",
    project: "Projet",
    design: "Design",
    chat: "Chat",
    untitledChat: "Chat sans titre",
    remembered: "Dossiers mémorisés"
  },
  ja: {
    title: "バックアップのフォルダ",
    subtitle: "{{device}}で許可するまでオフです。",
    allow: "許可",
    allowAll: "すべて許可",
    dontAllow: "許可しない",
    readOnly: "読み取り専用",
    readWrite: "読み取りと書き込み",
    memory: "メモリ",
    project: "プロジェクト",
    design: "デザイン",
    chat: "チャット",
    untitledChat: "名称未設定のチャット",
    remembered: "覚えたフォルダ"
  },
  "zh-Hans": {
    title: "备份中的文件夹",
    subtitle: "在{{device}}上允许之前保持关闭。",
    allow: "允许",
    allowAll: "全部允许",
    dontAllow: "不允许",
    readOnly: "只读",
    readWrite: "读取和写入",
    memory: "记忆",
    project: "项目",
    design: "设计",
    chat: "聊天",
    untitledChat: "未命名聊天",
    remembered: "记住的文件夹"
  }
};
