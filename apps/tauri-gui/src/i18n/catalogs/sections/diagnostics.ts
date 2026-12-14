import type { SectionCatalogs } from "../section.js";

const en = {
  card: "Support",
  exportRow: "Export diagnostics",
  exportDetail: "Saves a small file with technical details for a bug report.",
  exportAction: "Export Diagnostics…",
  exporting: "Exporting…",
  exported: "Saved. Contains no chats or files. Have a look before you share it.",
  exportFailed: "The diagnostics could not be exported",
  reportRow: "Report a problem",
  reportDetail: "Opens the bug report form on GitHub. Reports there are public.",
  reportAction: "Report a Problem…"
} as const;

export const diagnostics: SectionCatalogs<typeof en> = {
  en,
  de: {
    card: "Support",
    exportRow: "Diagnose exportieren",
    exportDetail: "Speichert eine kleine Datei mit technischen Angaben für einen Fehlerbericht.",
    exportAction: "Diagnose exportieren…",
    exporting: "Wird exportiert…",
    exported:
      "Gespeichert. Enthält keine Chats oder Dateien. Sieh sie dir an, bevor du sie teilst.",
    exportFailed: "Die Diagnose konnte nicht exportiert werden",
    reportRow: "Problem melden",
    reportDetail:
      "Öffnet das Formular für Fehlerberichte auf GitHub. Berichte dort sind öffentlich.",
    reportAction: "Problem melden…"
  },
  es: {
    card: "Soporte",
    exportRow: "Exportar diagnóstico",
    exportDetail: "Guarda un archivo pequeño con datos técnicos para un informe de error.",
    exportAction: "Exportar diagnóstico…",
    exporting: "Exportando…",
    exported: "Guardado. No contiene chats ni archivos. Échale un vistazo antes de compartirlo.",
    exportFailed: "No se pudo exportar el diagnóstico",
    reportRow: "Informar de un problema",
    reportDetail:
      "Abre el formulario de informes de error en GitHub. Los informes allí son públicos.",
    reportAction: "Informar de un problema…"
  },
  fr: {
    card: "Assistance",
    exportRow: "Exporter le diagnostic",
    exportDetail: "Enregistre un petit fichier de détails techniques pour un rapport de bug.",
    exportAction: "Exporter le diagnostic…",
    exporting: "Exportation…",
    exported:
      "Enregistré. Ne contient ni conversations ni fichiers. Jetez-y un œil avant de le partager.",
    exportFailed: "Le diagnostic n’a pas pu être exporté",
    reportRow: "Signaler un problème",
    reportDetail: "Ouvre le formulaire de rapport de bug sur GitHub. Les rapports y sont publics.",
    reportAction: "Signaler un problème…"
  },
  "zh-Hans": {
    card: "支持",
    exportRow: "导出诊断信息",
    exportDetail: "保存一个包含技术细节的小文件，用于提交问题报告。",
    exportAction: "导出诊断信息…",
    exporting: "正在导出…",
    exported: "已保存。不含聊天记录或文件。分享前请先查看。",
    exportFailed: "无法导出诊断信息",
    reportRow: "报告问题",
    reportDetail: "在 GitHub 上打开问题报告表单。那里的报告是公开的。",
    reportAction: "报告问题…"
  },
  ja: {
    card: "サポート",
    exportRow: "診断情報を書き出す",
    exportDetail: "不具合報告用に、技術的な情報を含む小さなファイルを保存します。",
    exportAction: "診断情報を書き出す…",
    exporting: "書き出し中…",
    exported: "保存しました。チャットやファイルは含まれません。共有する前に内容をご確認ください。",
    exportFailed: "診断情報を書き出せませんでした",
    reportRow: "問題を報告",
    reportDetail: "GitHub の不具合報告フォームを開きます。そこでの報告は公開されます。",
    reportAction: "問題を報告…"
  }
};
