import type { PhraseTemplate } from "./step-prose-en.js";
import type { ExportNoteProseKey } from "./export-note-prose-en.js";

export const EXPORT_NOTE_PROSE_ZH_HANS: Readonly<Record<ExportNoteProseKey, PhraseTemplate>> = {
  "export_note.slide": "幻灯片 {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus": "视频没有声音：此电脑无法编码 WebM 音频。",
  "export_note.sound_encoder": "视频没有声音：无法将声音添加到 MP4 中。",
  "export_note.sound_failed": "视频没有声音：无法生成页面的声音。",
  "export_note.template": "基于模板“{name}”创建",
  "export_note.template_layout": "使用模板的空白版式（未声明匹配的版式）：{slides}",
  "export_note.letterboxed": "模板为 {ratio}：幻灯片以留白边的方式居中显示",
  "export_note.pictures": "保留为图片，不可编辑：{slides}",
  "export_note.charts": "图表保留为图片，不可编辑：{slides}",
  "export_note.tables": "表格保留为文本框和图片，无法作为表格编辑：{slides}",
  "export_note.fonts": "未嵌入的字体，PowerPoint 可能会替换：{fonts}"
};
