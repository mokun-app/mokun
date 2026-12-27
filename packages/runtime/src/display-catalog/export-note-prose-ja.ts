import type { PhraseTemplate } from "./step-prose-en.js";
import type { ExportNoteProseKey } from "./export-note-prose-en.js";

export const EXPORT_NOTE_PROSE_JA: Readonly<Record<ExportNoteProseKey, PhraseTemplate>> = {
  "export_note.slide": "スライド {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus":
    "動画に音声がありません。このコンピュータでは WebM の音声をエンコードできませんでした。",
  "export_note.sound_encoder": "動画に音声がありません。MP4 に音声を追加できませんでした。",
  "export_note.sound_failed": "動画に音声がありません。ページの音声を生成できませんでした。",
  "export_note.template": "テンプレート「{name}」をもとに作成",
  "export_note.template_layout":
    "テンプレートの空白レイアウトに配置（一致するレイアウトの宣言なし）：{slides}",
  "export_note.letterboxed": "テンプレートは {ratio} です。スライドは余白を付けて収められます",
  "export_note.pictures": "画像のまま（編集不可）：{slides}",
  "export_note.charts": "グラフは画像のまま（編集不可）：{slides}",
  "export_note.tables": "表は表として編集できず、テキストボックスと画像のまま：{slides}",
  "export_note.fonts": "埋め込まれていないフォント（PowerPoint が代替する場合があります）：{fonts}"
};
