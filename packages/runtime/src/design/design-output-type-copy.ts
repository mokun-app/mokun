/**
 * The Design tab's output-type tiles in the client's UI language
 * (`contracts/ui-locale.json`). `DESIGN_OUTPUT_TYPE_PRESENTATION` holds the
 * base language; `getDesignPack` swaps `title` and `description` of each
 * `outputTypes` entry for the caller's language. Ids and icons never change.
 */

import { isDisplayLocale, type DisplayLocale } from "../utils/display-locale.js";
import { isRecord } from "../utils/unknown-record.js";
import { isDesignOutputType, type DesignOutputType } from "../contracts/design-output-type.js";

interface OutputTypeCopy {
  title: string;
  description: string;
}

type OutputTypeCopyTable = Readonly<Record<DesignOutputType, OutputTypeCopy>>;

const DE: OutputTypeCopyTable = {
  auto: { title: "Auto", description: "Mokun wählt das Medium, das zu deinem Briefing passt." },
  deck: {
    title: "Folien",
    description:
      "Eine 16:9-Präsentation in einer HTML-Datei, bereit zum Vortragen oder Exportieren."
  },
  app_mockup: {
    title: "Mobile App",
    description:
      "App-Screens und Abläufe in einem realistischen Smartphone-, Tablet- oder Desktop-Rahmen."
  },
  website: {
    title: "Website",
    description: "Eine responsive Landingpage oder Website, vom Smartphone bis zum Desktop."
  },
  document: {
    title: "Dokument",
    description: "Ein gestaltetes Dokument oder ein Bericht, der sich sauber drucken lässt."
  },
  dashboard: {
    title: "Dashboard",
    description: "Ein Daten-Dashboard aus deinen Zahlen oder klaren Beispieldaten."
  },
  research: {
    title: "Recherche",
    description: "Eine recherchierte Berichtsseite, bei der jede Quelle genannt und verlinkt ist."
  },
  wireframe: {
    title: "Wireframe",
    description: "Low-Fidelity-Screens und Nutzerflüsse auf einem Whiteboard."
  },
  animation: {
    title: "Animation",
    description: "Eine animierte Szene oder Bewegungsgrafik in HTML, CSS und JavaScript."
  },
  object_3d: {
    title: "3D-Objekt",
    description:
      "Ein 3D-Objekt oder eine 3D-Szene auf der Seite, die du drehen und genau ansehen kannst."
  },
  resume: {
    title: "Lebenslauf",
    description: "Ein ein- bis zweiseitiger Lebenslauf, der am Bildschirm und auf Papier überzeugt."
  },
  html_email: {
    title: "HTML-E-Mail",
    description: "Eine E-Mail aus Tabellen und Inline-CSS, die in jedem Postfach funktioniert."
  },
  color_type: {
    title: "Farben und Schrift",
    description: "Eine Farbpalette mit Schriftpaarung als Mustertafel."
  },
  design_system: {
    title: "Designsystem",
    description:
      "Farben, Schrift und Komponenten, übernommen aus einer Website, aus Code oder aus Screens."
  },
  blank: {
    title: "Leer",
    description: "Eine freie Seite ohne Vorgabe – das Briefing entscheidet alles."
  }
};

const ES: OutputTypeCopyTable = {
  auto: { title: "Auto", description: "Mokun elige el formato que mejor encaja con tu briefing." },
  deck: {
    title: "Presentación",
    description: "Una presentación 16:9 en un solo archivo HTML, lista para presentar o exportar."
  },
  app_mockup: {
    title: "App móvil",
    description: "Pantallas y flujos de una app en un marco realista de móvil, tablet o escritorio."
  },
  website: {
    title: "Sitio web",
    description: "Una landing page o un sitio web adaptable, del móvil al escritorio."
  },
  document: {
    title: "Documento",
    description: "Una página larga o un informe con diseño cuidado que se imprime bien."
  },
  dashboard: {
    title: "Panel",
    description: "Un panel de datos creado con tus cifras o con datos de ejemplo claros."
  },
  research: {
    title: "Investigación",
    description: "Un informe documentado con cada fuente citada y enlazada."
  },
  wireframe: {
    title: "Wireframe",
    description: "Pantallas y flujos de usuario de baja fidelidad en una pizarra."
  },
  animation: {
    title: "Animación",
    description: "Una escena animada o una pieza en movimiento con HTML, CSS y JavaScript."
  },
  object_3d: {
    title: "Objeto 3D",
    description: "Un objeto o una escena 3D en la página que puedes girar e inspeccionar."
  },
  resume: {
    title: "Currículum",
    description: "Un currículum de una o dos páginas que luce bien en pantalla y en papel."
  },
  html_email: {
    title: "Correo HTML",
    description:
      "Un correo con tablas y CSS en línea que se ve bien en cualquier bandeja de entrada."
  },
  color_type: {
    title: "Color y tipografía",
    description: "Una paleta y una combinación tipográfica presentadas en un tablero de muestra."
  },
  design_system: {
    title: "Sistema de diseño",
    description: "Colores, tipografía y componentes tomados de un sitio, código o pantallas."
  },
  blank: {
    title: "En blanco",
    description: "Una página libre sin ajustes previos: el briefing lo decide todo."
  }
};

const FR: OutputTypeCopyTable = {
  auto: { title: "Auto", description: "Mokun choisit le format qui convient à votre brief." },
  deck: {
    title: "Présentation",
    description: "Une présentation 16:9 dans un seul fichier HTML, prête à projeter ou à exporter."
  },
  app_mockup: {
    title: "App mobile",
    description:
      "Écrans et parcours d’une appli dans un cadre réaliste de téléphone, tablette ou ordinateur."
  },
  website: {
    title: "Site web",
    description: "Une page de destination ou un site adaptatif, du téléphone à l’ordinateur."
  },
  document: {
    title: "Document",
    description: "Une page longue ou un rapport soigné qui s’imprime proprement."
  },
  dashboard: {
    title: "Tableau de bord",
    description: "Un tableau de bord tiré de vos chiffres ou de données d’exemple claires."
  },
  research: {
    title: "Recherche",
    description: "Un rapport documenté, avec chaque source citée et liée."
  },
  wireframe: {
    title: "Wireframe",
    description: "Écrans et parcours utilisateur en basse fidélité sur un tableau blanc."
  },
  animation: {
    title: "Animation",
    description: "Une scène animée ou une séquence en mouvement en HTML, CSS et JavaScript."
  },
  object_3d: {
    title: "Objet 3D",
    description:
      "Un objet ou une scène 3D dans la page, que vous pouvez faire pivoter et inspecter."
  },
  resume: {
    title: "CV",
    description: "Un CV d’une ou deux pages, net à l’écran comme sur papier."
  },
  html_email: {
    title: "E-mail HTML",
    description:
      "Un e-mail en tableaux et CSS en ligne qui passe dans toutes les boîtes de réception."
  },
  color_type: {
    title: "Couleurs et typographie",
    description: "Une palette et un duo typographique présentés sur une fiche d’aperçu."
  },
  design_system: {
    title: "Système de design",
    description: "Couleurs, typographie et composants repris d’un site, de code ou d’écrans."
  },
  blank: {
    title: "Vierge",
    description: "Une page libre sans préréglage\u00a0: le brief décide de tout."
  }
};

const ZH_HANS: OutputTypeCopyTable = {
  auto: { title: "自动", description: "Mokun 会根据你的需求选择合适的形式。" },
  deck: {
    title: "幻灯片",
    description: "单个 HTML 文件的 16:9 幻灯片，可直接演示或导出。"
  },
  app_mockup: {
    title: "移动应用",
    description: "在逼真的手机、平板或桌面边框中展示应用界面与流程。"
  },
  website: { title: "网站", description: "从手机到桌面都适配的响应式落地页或网站。" },
  document: { title: "文档", description: "排版精美、打印效果出色的长文页面或报告。" },
  dashboard: { title: "仪表盘", description: "用你的数据或清晰的示例数据生成的数据仪表盘。" },
  research: { title: "调研", description: "每条来源都有引用和链接的调研报告页面。" },
  wireframe: { title: "线框图", description: "白板上的低保真界面与用户流程。" },
  animation: {
    title: "动画",
    description: "用 HTML、CSS 和 JavaScript 制作的动画场景或动效作品。"
  },
  object_3d: { title: "3D 对象", description: "页面中可旋转、可查看的 3D 对象或场景。" },
  resume: { title: "简历", description: "一到两页、屏幕和纸面上都清晰美观的简历。" },
  html_email: {
    title: "HTML 邮件",
    description: "用表格和内联 CSS 构建，在各种邮箱中都能正常显示的邮件。"
  },
  color_type: { title: "配色与字体", description: "把配色和字体搭配排成一张样板图。" },
  design_system: {
    title: "设计系统",
    description: "从网站、代码或界面中提取颜色、字体和组件。"
  },
  blank: { title: "空白", description: "不带预设的自由页面，一切由你的需求决定。" }
};

const JA: OutputTypeCopyTable = {
  auto: { title: "おまかせ", description: "依頼内容に合う形式を Mokun が選びます。" },
  deck: {
    title: "スライド",
    description: "HTML 1 ファイルの 16:9 スライド。そのまま発表も書き出しもできます。"
  },
  app_mockup: {
    title: "モバイルアプリ",
    description:
      "スマートフォン、タブレット、デスクトップの実寸フレームでアプリの画面とフローを見せます。"
  },
  website: {
    title: "Web サイト",
    description:
      "スマートフォンからデスクトップまで対応するレスポンシブなランディングページやサイト。"
  },
  document: {
    title: "ドキュメント",
    description: "読みやすく整えられ、きれいに印刷できる長文ページやレポート。"
  },
  dashboard: {
    title: "ダッシュボード",
    description: "自分の数値、または分かりやすいサンプルデータで作るデータダッシュボード。"
  },
  research: {
    title: "リサーチ",
    description: "出典をすべて明記してリンクした、調査レポートのページ。"
  },
  wireframe: {
    title: "ワイヤーフレーム",
    description: "ホワイトボード上のローファイな画面とユーザフロー。"
  },
  animation: {
    title: "アニメーション",
    description: "HTML、CSS、JavaScript で作るアニメーションシーンやモーション作品。"
  },
  object_3d: {
    title: "3D オブジェクト",
    description: "ページ内で回転させて確かめられる 3D オブジェクトやシーン。"
  },
  resume: { title: "履歴書", description: "画面でも紙でも映える、1〜2 ページの履歴書。" },
  html_email: {
    title: "HTML メール",
    description: "テーブルとインライン CSS で作る、どのメールソフトでも崩れないメール。"
  },
  color_type: {
    title: "配色と書体",
    description: "配色と書体の組み合わせを見本ボードにまとめます。"
  },
  design_system: {
    title: "デザインシステム",
    description: "サイト、コード、画面から色・書体・コンポーネントを取り込みます。"
  },
  blank: { title: "白紙", description: "プリセットなしの自由なページ。すべて依頼内容次第です。" }
};

const OUTPUT_TYPE_COPY: Readonly<Record<Exclude<DisplayLocale, "en">, OutputTypeCopyTable>> = {
  de: DE,
  es: ES,
  fr: FR,
  "zh-Hans": ZH_HANS,
  ja: JA
};

/**
 * A `getDesignPack` result with each output type's `title` and `description`
 * in `locale`; the result itself for the base language, an unknown language or
 * a shape without output types. The catalog object it is given is never changed.
 */
export function localizeDesignPackResult(result: unknown, locale: string): unknown {
  if (!isRecord(result) || !Array.isArray(result.outputTypes) || !isDisplayLocale(locale)) {
    return result;
  }
  if (locale === "en") return result;
  const table = OUTPUT_TYPE_COPY[locale];
  const outputTypes = result.outputTypes.map((entry: unknown) =>
    isRecord(entry) && isDesignOutputType(entry.id) ? { ...entry, ...table[entry.id] } : entry
  );
  return { ...result, outputTypes };
}
