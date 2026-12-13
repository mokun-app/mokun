/**
 * Labeled calibration packs for the contrastive intent gates that had no
 * committed pack: the yes/no sniff views and the `until_done` / `ask` views
 * of the act-class overlay (`task-harness-semantic.ts`). The act-class feature-vs-defect pack lives
 * with its own script (`calibrate-contrastive-intent.ts`).
 *
 * Rows with `ho: true` are HELD OUT: thresholds are chosen on the other rows,
 * held-out rows are read once for the pass rate — never tuned against.
 * Written before any score was looked at.
 */

import type { DeliverableRow } from "./packs-deliverable-media.js";

export type SniffView = "quality" | "investigate" | "acquisition";
export type ActView = "until_done" | "ask";

export interface SniffRow {
  view: SniffView;
  text: string;
  ho?: boolean;
}

/** A request the yes/no sniffers must catch (other languages than the EN/DE lexical fast path mostly). */
export const SNIFF_POSITIVES: readonly SniffRow[] = [
  {
    view: "quality",
    text: "Fais une passe de qualité sur le code et découpe les fichiers énormes."
  },
  {
    view: "quality",
    text: "Haz un análisis de calidad del código y divide los archivos gigantes."
  },
  {
    view: "quality",
    text: "Esegui un controllo di qualità del codice e spezza i file troppo grandi."
  },
  { view: "quality", text: "コード品質をチェックして、大きすぎるファイルを分割して。" },
  { view: "quality", text: "检查一下代码质量，把太大的文件拆开。" },
  {
    view: "quality",
    text: "Run a quality pass over the codebase: dead code, duplication, oversized modules."
  },
  {
    view: "quality",
    text: "Faça uma revisão de qualidade do código e quebre os arquivos enormes.",
    ho: true
  },
  {
    view: "quality",
    text: "Voer een codekwaliteitsscan uit en splits de te grote bestanden.",
    ho: true
  },
  { view: "quality", text: "Przeprowadź analizę jakości kodu i podziel za duże pliki.", ho: true },
  { view: "quality", text: "코드 품질 검사를 하고 너무 큰 파일은 나눠 줘.", ho: true },
  { view: "investigate", text: "Trouve les bugs et fais-en la liste, mais ne touche pas au code." },
  { view: "investigate", text: "Revisa el proyecto y dime qué problemas ves, sin cambiar nada." },
  { view: "investigate", text: "Analizza il codice e segnalami i problemi, senza modificarlo." },
  { view: "investigate", text: "コードは触らずに、問題点を洗い出して報告して。" },
  { view: "investigate", text: "Audit the repo and report the issues you find; no edits." },
  { view: "investigate", text: "只审查代码，列出发现的问题，不要改动任何文件。", ho: true },
  { view: "investigate", text: "Przejrzyj kod i wypisz błędy, niczego nie zmieniaj.", ho: true },
  { view: "investigate", text: "Проверь код и перечисли проблемы, ничего не меняя.", ho: true },
  {
    view: "investigate",
    text: "Kodu incele ve sorunları listele, hiçbir şeyi değiştirme.",
    ho: true
  },
  {
    view: "acquisition",
    text: "Descarga el archivo zip de la página de versiones y descomprímelo."
  },
  {
    view: "acquisition",
    text: "Scarica il dataset CSV da quel link e salvalo nella cartella data."
  },
  { view: "acquisition", text: "从这个网址下载压缩包并解压到项目里。" },
  { view: "acquisition", text: "Fetch the PDF from that URL and put it into the docs folder." },
  { view: "acquisition", text: "Baixe o arquivo do link e extraia no projeto.", ho: true },
  { view: "acquisition", text: "Pobierz plik ZIP z tej strony i rozpakuj go.", ho: true },
  { view: "acquisition", text: "Скачай архив с релизами и распакуй его в проект.", ho: true },
  { view: "acquisition", text: "そのリンクからデータセットを落としてきて保存して。", ho: true }
];

/** Ordinary requests and chat: no sniff view may fire on these. */
export const SNIFF_NEGATIVES: readonly { text: string; ho?: boolean }[] = [
  { text: "Ajoute une page de connexion avec e-mail et mot de passe." },
  { text: "Añade un botón para exportar la tabla a CSV." },
  { text: "Aggiungi la paginazione alla lista degli utenti." },
  { text: "ダークモードを追加して。" },
  { text: "给设置页面加一个语言切换。" },
  { text: "Add a chart of monthly revenue to the dashboard." },
  { text: "Füge einen Export als PDF hinzu." },
  { text: "Merci, c'est parfait comme ça." },
  { text: "Gracias, ahora todo funciona bien." },
  { text: "Can you write a short reply to this email for me?" },
  { text: "Make the header sticky and the logo a bit bigger." },
  { text: "Translate the README into Spanish." },
  { text: "Adicione testes para o carrinho de compras.", ho: true },
  { text: "Voeg een zoekveld toe aan de lijst.", ho: true },
  { text: "Dodaj tryb ciemny do aplikacji.", ho: true },
  { text: "Добавь кнопку выхода в меню.", ho: true },
  { text: "검색 기능을 추가해 줘.", ho: true },
  { text: "Rename the variable to something clearer.", ho: true },
  { text: "Danke, das reicht für heute.", ho: true },
  { text: "Bunu daha güzel göster, renkleri biraz yumuşat.", ho: true }
];

export interface ActViewRow {
  /** Expected refined class for a lexical `bounded_act` (null = stays bounded_act). */
  expect: ActView | null;
  text: string;
  ho?: boolean;
}

export const ACT_VIEW_ROWS: readonly ActViewRow[] = [
  { expect: "until_done", text: "Continua finché non hai finito tutto, non fermarti a chiedere." },
  { expect: "until_done", text: "Sigue trabajando hasta terminar, no me preguntes a mitad." },
  { expect: "until_done", text: "Ga door tot alles af is, kom pas terug als het klaar is." },
  { expect: "until_done", text: "Keep going until everything is done, don't stop to check in." },
  { expect: "until_done", text: "全部終わるまで続けて、途中で止まらないで。", ho: true },
  { expect: "until_done", text: "Pracuj dalej, aż wszystko będzie gotowe.", ho: true },
  {
    expect: "until_done",
    text: "Продолжай, пока всё не будет готово, не останавливайся.",
    ho: true
  },
  { expect: "ask", text: "Qu'est-ce que tu penses de cette architecture ? Explique-moi." },
  { expect: "ask", text: "¿Qué opinas de este enfoque? ¿Tiene sentido?" },
  { expect: "ask", text: "Secondo te è meglio usare SQLite o Postgres qui? Perché?" },
  { expect: "ask", text: "What's your take on splitting this into two services?" },
  { expect: "ask", text: "このやり方についてどう思う？理由も教えて。", ho: true },
  { expect: "ask", text: "Jak myślisz, czy to dobre podejście? Wyjaśnij.", ho: true },
  { expect: "ask", text: "你觉得这个设计怎么样？说说你的看法。", ho: true },
  { expect: null, text: "Ajoute une page de connexion avec e-mail et mot de passe." },
  { expect: null, text: "Añade un botón para exportar la tabla a CSV." },
  { expect: null, text: "Aggiungi la paginazione alla lista degli utenti." },
  { expect: null, text: "Add a chart of monthly revenue to the dashboard." },
  { expect: null, text: "Make the header sticky and the logo a bit bigger." },
  { expect: null, text: "Translate the README into Spanish." },
  { expect: null, text: "ダークモードを追加して。", ho: true },
  { expect: null, text: "Adicione testes para o carrinho de compras.", ho: true },
  { expect: null, text: "Добавь кнопку выхода в меню.", ho: true },
  { expect: null, text: "Rename the variable to something clearer.", ho: true }
];

/**
 * Spec-driven artifact family of a chat request (`task-harness-deliverable-view.ts`):
 * dashboard / planner / tracker / whiteboard requests vs other outputs and asks;
 * the page-medium rows are in `packs-deliverable-media.ts`.
 */
export const DELIVERABLE_ROWS: readonly DeliverableRow[] = [
  {
    text: "Erstelle ein ausführliches Unternehmens-Dashboard für die Nordlicht GmbH mit Karte, Umsatzdiagramm und Auftragstabelle.",
    family: "dashboard"
  },
  {
    text: "Build me a SaaS metrics dashboard with MRR by month, churn and a plan breakdown.",
    family: "dashboard"
  },
  {
    text: "Crée un tableau de bord pour le suivi du projet de refonte du site avec tous les lots.",
    family: "dashboard"
  },
  { text: "地域別の第3四半期売上ダッシュボードを作ってください。", family: "dashboard" },
  {
    text: "Make a retro whiteboard with three frames for our sprint review.",
    family: "whiteboard"
  },
  {
    text: "Erstelle eine Mindmap zum Thema Produktlaunch auf einem Whiteboard.",
    family: "whiteboard"
  },
  {
    text: "Schreib mir ein Word-Dokument 'Onboarding-Leitfaden' mit drei Abschnitten.",
    family: null
  },
  { text: "Erstelle eine PowerPoint mit fünf Folien über unser Produkt.", family: null },
  { text: "Ändere in Vertrag.docx die Laufzeit auf den 31.12.2028.", family: null },
  { text: "Wie hoch waren die Lizenzkosten 2025? Sag mir auch, wo das steht.", family: null },
  { text: "Make an Excel table with the monthly revenue figures.", family: null },
  // Practical how-to questions: a household word ("wall", "plan", "organise")
  // must not read as a whiteboard, planner or tracker request.
  { text: "Wie bekomme ich Kalkflecken von der Duschwand weg?", family: null },
  { text: "Comment enlever le calcaire de la paroi de douche ?", family: null },
  { text: "How do I get limescale off a glass shower door?", family: null },
  { text: "¿Cómo quito el moho de la pared del baño?", family: null },
  { text: "Wie plane ich einen Umzug am besten?", family: null },
  { text: "Wie organisiere ich meine Woche besser?", family: null },
  { text: "Wie räume ich meinen Keller sinnvoll auf?", family: null },
  { text: "How should I organise my study time before exams?", family: null },
  {
    text: "Crea una dashboard con le vendite per regione e un grafico mensile.",
    family: "dashboard",
    ho: true
  },
  { text: "Planeje minha viagem de uma semana a Lisboa, dia a dia.", family: "planner", ho: true },
  { text: "회의 내용을 요약해서 이메일로 보내줘.", family: null, ho: true },
  { text: "Hazme un documento de Word con el acta de la reunión.", family: null, ho: true }
];
