import type { SectionCatalogs } from "../section.js";

/** What a design-system import is doing now, one line per runtime phase id. */
const en = {
  reading: "Reading the files…",
  unpacking: "Unpacking the archive…",
  converting_figma: "Converting the Figma file…",
  converting_template: "Reading the PowerPoint template…",
  rendering_layouts: "Rendering the slide layouts…",
  analyzing: "Reading colors, type and components…",
  saving: "Saving to your library…",
  preview: "Rendering the preview…"
} as const;

export const designImport: SectionCatalogs<typeof en> = {
  en,
  de: {
    reading: "Lese die Dateien…",
    unpacking: "Archiv wird entpackt…",
    converting_figma: "Figma-Datei wird umgewandelt…",
    converting_template: "Lese die PowerPoint-Vorlage…",
    rendering_layouts: "Folienlayouts werden gerendert…",
    analyzing: "Lese Farben, Schriften und Komponenten…",
    saving: "Wird in deiner Bibliothek gespeichert…",
    preview: "Vorschau wird erstellt…"
  },
  es: {
    reading: "Leyendo los archivos…",
    unpacking: "Descomprimiendo el archivo…",
    converting_figma: "Convirtiendo el archivo de Figma…",
    converting_template: "Leyendo la plantilla de PowerPoint…",
    rendering_layouts: "Renderizando los diseños de diapositiva…",
    analyzing: "Leyendo colores, tipografía y componentes…",
    saving: "Guardando en tu biblioteca…",
    preview: "Generando la vista previa…"
  },
  fr: {
    reading: "Lecture des fichiers…",
    unpacking: "Décompression de l’archive…",
    converting_figma: "Conversion du fichier Figma…",
    converting_template: "Lecture du modèle PowerPoint…",
    rendering_layouts: "Rendu des mises en page des diapositives…",
    analyzing: "Lecture des couleurs, typographies et composants…",
    saving: "Enregistrement dans votre bibliothèque…",
    preview: "Création de l’aperçu…"
  },
  "zh-Hans": {
    reading: "正在读取文件…",
    unpacking: "正在解压归档…",
    converting_figma: "正在转换 Figma 文件…",
    converting_template: "正在读取 PowerPoint 模板…",
    rendering_layouts: "正在渲染幻灯片版式…",
    analyzing: "正在读取颜色、字体和组件…",
    saving: "正在保存到你的资料库…",
    preview: "正在生成预览…"
  },
  ja: {
    reading: "ファイルを読み込み中…",
    unpacking: "アーカイブを展開中…",
    converting_figma: "Figma ファイルを変換中…",
    converting_template: "PowerPoint テンプレートを読み込み中…",
    rendering_layouts: "スライドレイアウトを描画中…",
    analyzing: "配色、書体、コンポーネントを読み取り中…",
    saving: "ライブラリに保存中…",
    preview: "プレビューを生成中…"
  }
};
