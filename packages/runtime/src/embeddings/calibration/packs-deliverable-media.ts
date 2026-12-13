/**
 * Calibration rows for the page-medium families of the deliverable view
 * (`agent/task-harness-deliverable-view.ts`): a request for a deck, a sourced
 * report, a website, an app mockup, a résumé or an HTML email, against plain
 * chat, explicit Word / PowerPoint / Excel asks, edits and code. Invented
 * subjects only; written before any score was looked at. Rows with `ho: true`
 * are HELD OUT (see `packs-intent.ts`); the first held-out batch was read while
 * tuning and is tune data now, the batch marked `ho` was written after the
 * constants were fixed. A designed-document family (`document`) is not
 * calibrated: see the constants' comment in the view.
 */

import type { DeliverableFamily } from "../../agent/task-harness-deliverable-view.js";

export interface DeliverableRow {
  text: string;
  family: DeliverableFamily | null;
  /** The page medium the request names, for slicing the numbers; the view routes `page` as one. */
  medium?: PageMedium;
  ho?: boolean;
}

export type PageMedium = "deck" | "research" | "website" | "app_mockup" | "resume" | "html_email";

const rows = (family: DeliverableFamily | null, texts: readonly string[], ho = false) =>
  texts.map((text): DeliverableRow => ({ text, family, ...(ho ? { ho: true } : {}) }));

const medium = (page: PageMedium, texts: readonly string[], ho = false) =>
  texts.map(
    (text): DeliverableRow => ({
      text,
      family: page === "research" ? "report" : "page",
      medium: page,
      ...(ho ? { ho: true } : {})
    })
  );

export const DELIVERABLE_MEDIA_ROWS: readonly DeliverableRow[] = [
  ...medium("deck", [
    "Build a pitch deck for a fictional drone-delivery startup: problem, market, team and ask on twelve slides.",
    "Erstelle eine Foliensammlung für das Quartalsmeeting unserer Schreinerei mit Zahlen und Zielen.",
    "Fais-moi un diaporama pour le conseil d'administration sur les résultats du premier semestre.",
    "新入社員向けの研修スライドを15枚で作成してください。",
    "Haz una presentación de diapositivas para mi charla sobre jardinería urbana.",
    "Prepare a keynote-style slide deck explaining our new loyalty program to store managers.",
    "做一份关于社区图书馆的演示文稿，大约十页。",
    "Mach mir ein Pitch-Deck für den Hackathon, maximal acht Slides, klares Design."
  ]),
  ...medium("deck", [
    "Crie uma apresentação de slides para o lançamento do nosso podcast, com cerca de dez slides.",
    "Prepara un pitch deck per una startup di ciclofficine mobili, con problema, soluzione e mercato.",
    "발표용 슬라이드를 만들어줘. 우리 동아리 소개 10장짜리로."
  ]),
  ...medium("research", [
    "Research how vertical farming is doing in Scandinavia and give me a sourced report.",
    "Recherchiere die aktuellen Förderprogramme für Balkonkraftwerke und fasse sie in einem Bericht mit Quellenangaben zusammen.",
    "Mène une enquête documentée sur l'essor des vélos cargo en ville et rédige une synthèse avec références.",
    "日本の地方鉄道の現状を調べて、出典を付けた調査レポートにしてください。",
    "Investiga el mercado de café de especialidad en México y entrega un informe con fuentes.",
    "Do a deep dive on solid-state batteries, compare the main players and write it up with citations.",
    "调研一下欧洲电动自行车的法规，写一份带引用来源的报告。",
    "Analysiere den Stand der Wasserstoffmobilität in Europa und liefere einen ausführlichen Recherchebericht."
  ]),
  ...medium("research", [
    "Ricerca lo stato dell'agricoltura rigenerativa in Italia e scrivi un rapporto con le fonti.",
    "Pesquise o impacto do trabalho remoto nas cidades pequenas e entregue um relatório com referências.",
    "Doe een grondig onderzoek naar zonnepanelen op daken in Nederland en schrijf een rapport met bronnen."
  ]),
  ...medium("website", [
    "Create a website for my yoga studio with a home page, class schedule and contact section.",
    "Gestalte eine Landingpage für unsere neue Budgeting-App mit Funktionen, Preisen und Anmeldung.",
    "Construis un site web pour mon cabinet de kinésithérapie avec présentation, tarifs et prise de rendez-vous.",
    "個人のポートフォリオサイトを作って。作品ギャラリーと自己紹介ページがほしい。",
    "Crea una página web para mi pastelería con carta, galería y mapa.",
    "Build a one-page site for our open-source conference with speakers, agenda and a ticket button.",
    "为我的摄影工作室做一个网站首页，要有作品展示和联系方式。",
    "Entwirf eine Unternehmenswebsite für einen Elektrobetrieb mit Leistungen, Referenzen und Kontaktformular."
  ]),
  ...medium("website", [
    "Crie um site para a minha barbearia com serviços, preços e agendamento.",
    "Costruisci un sito web per il mio agriturismo con camere, menu e contatti.",
    "내 사진 스튜디오를 위한 홈페이지를 만들어줘. 포트폴리오와 문의 폼이 있어야 해."
  ]),
  ...medium("app_mockup", [
    "Mock up a banking app: login, account overview and a transfer screen, shown as a phone prototype.",
    "Entwirf einen Prototyp für eine Rezepte-App mit Suche, Rezeptseite und Einkaufsliste.",
    "Dessine une maquette d'application de covoiturage avec carte, trajets et profil.",
    "フィットネス記録アプリの画面デザインを作って。ホーム・記録・設定の3画面で。",
    "Diseña el prototipo de una app para adoptar mascotas, con listado, ficha y favoritos.",
    "Create an interactive tablet UI mockup for a restaurant ordering system with menu, cart and checkout.",
    "设计一个宠物护理应用的手机界面原型。",
    "Skizziere die Oberfläche einer Smart-Home-App als klickbares Mockup mit Räumen und Szenen."
  ]),
  ...medium("app_mockup", [
    "Crie um protótipo de aplicativo de delivery de comida com lista de restaurantes, carrinho e pagamento.",
    "Progetta un mockup di app per la prenotazione di campi da tennis con calendario e profilo.",
    "여행 일정 관리 앱의 화면 목업을 만들어줘."
  ]),
  ...medium("resume", [
    "Make my CV: I'm a nurse with six years of experience in pediatrics, two certificates and fluent Spanish.",
    "Schreibe einen modernen Lebenslauf für einen Elektroniker mit Ausbildung und zwei Stationen.",
    "Prépare un CV créatif pour une graphiste freelance avec portfolio et compétences logicielles.",
    "営業職向けの履歴書と職務経歴書を、読みやすいデザインで作ってください。",
    "Crea un currículum de una página para una recién graduada en arquitectura.",
    "Design a clean résumé for a backend engineer with experience, skills and education sections.",
    "帮我做一份简历，我是应届毕业的会计专业学生。",
    "Erstelle einen tabellarischen Lebenslauf mit Foto-Platzhalter für eine Bewerbung als Bürokauffrau."
  ]),
  ...medium("resume", [
    "Crie um currículo de uma página para um desenvolvedor front-end júnior.",
    "Prepara un curriculum vitae per una insegnante di scuola primaria con esperienze e formazione.",
    "이력서를 깔끔한 디자인으로 만들어줘. 신입 마케터야."
  ]),
  ...medium("html_email", [
    "Design a newsletter email for our hiking club announcing the spring trip, with a banner and a sign-up button.",
    "Erstelle eine HTML-Mail für unseren Online-Shop mit Rabattaktion, drei Produktkarten und Button.",
    "Conçois un e-mail promotionnel HTML pour le lancement de notre application avec un visuel et un bouton.",
    "ウェビナー招待のHTMLメールを作って。ヘッダー画像と参加ボタンつきで。",
    "Haz un boletín en HTML para mi librería con novedades y un enlace de suscripción.",
    "Build a responsive welcome email for new subscribers of a tea shop, with a hero section and footer.",
    "做一封产品更新的HTML邮件，包含标题图和按钮。",
    "Gestalte einen Newsletter als HTML-E-Mail für den Tag der offenen Tür unserer Schule."
  ]),
  ...medium("html_email", [
    "Crie um e-mail HTML de boas-vindas para clientes de uma loja de cosméticos, com banner e botão.",
    "Prepara una newsletter in HTML per il nostro negozio di biciclette con tre offerte.",
    "신제품 소식을 알리는 HTML 뉴스레터 이메일을 만들어줘."
  ]),
  // Neighbours: the four renderer families must keep their requests.
  ...rows("dashboard", [
    "Show our support ticket volumes, response times and backlog as a dashboard.",
    "Mach mir ein Dashboard für die Lagerbestände mit Ampelstatus und Tabelle.",
    "Crée un tableau de bord des ventes par région avec courbes et classement."
  ]),
  ...rows("planner", [
    "Plan a long weekend in Vienna for two with a day-by-day itinerary.",
    "Erstelle einen Wochenplan für meine Prüfungsvorbereitung mit Lerntagen und Pausen.",
    "Planifie un séjour de ski de quatre jours avec les trajets et les réservations."
  ]),
  ...rows("tracker", [
    "Build a tracker for my reading list where I can mark books as finished.",
    "Bau mir einen Trainingstracker, in dem ich Sätze und Gewichte eintrage.",
    "Crée un suivi de mes dépenses mensuelles que je peux mettre à jour."
  ]),
  ...rows("whiteboard", [
    "Set up a whiteboard with frames for our product roadmap workshop.",
    "Zeichne ein Flussdiagramm für den Bestellprozess auf einem Whiteboard.",
    "Fais une carte mentale sur le lancement de notre projet."
  ]),
  ...rows(null, [
    "Fix the failing unit test in the payment module.",
    "Wie spät ist es in Tokio, wenn es in Berlin 14 Uhr ist?",
    "Explain the difference between a website and a web app.",
    "Résume ce paragraphe en deux phrases.",
    "この文章を英語に翻訳してください。",
    "Schreib mir ein kurzes Gedicht über den Herbst.",
    "What are good tips for designing a slide deck?",
    "Wie viele Folien sollte ein Pitch haben?",
    "Proofread the following paragraph and fix the grammar.",
    "Change the font size in my Word file to 12 and keep everything else.",
    "Create a Word document with the minutes of today's meeting.",
    "Erstelle eine PowerPoint-Präsentation mit sechs Folien zum Datenschutz.",
    "Make a PowerPoint about our team structure.",
    "Rédige une lettre de motivation pour un poste de comptable.",
    "Write an email to my manager asking for a day off.",
    "Schreib eine E-Mail an die Hausverwaltung wegen des tropfenden Wasserhahns.",
    "Summarize the attached PDF in five bullet points.",
    "Erstelle eine Excel-Tabelle mit meinen Ausgaben.",
    "How do I center a div in CSS?",
    "Refactor this function to use async/await.",
    "What is the capital of Australia?",
    "Welche Vorteile hat ein Lebenslauf mit Foto?",
    "Compare React and Vue for a small project.",
    "What is the current price of Bitcoin and why did it move today?",
    "Open the website example.org and tell me what the headline says.",
    "Review my résumé text and tell me what to improve.",
    "Check my landing page copy for typos.",
    "Translate this newsletter into Spanish.",
    "Wie funktioniert ein Batteriespeicher?",
    "Erkläre mir den Unterschied zwischen Leasing und Kredit.",
    "Quels sont les avantages d'une application mobile par rapport à un site web ?",
    "アプリのクラッシュ原因をログから調べて。",
    "Rename the variable cfg to config across the project.",
    "Brainstorm ten names for my bakery.",
    "Lies die Datei notes.md und sag mir, was drinsteht.",
    "Convert this CSV into JSON.",
    "Draft a reply to this customer complaint, polite but firm.",
    "Give me the key findings of this report in three sentences.",
    "Create an image of a red fox in watercolor style.",
    "Schick mir eine Liste mit Ideen für Teamevents."
  ]),
  ...rows(null, [
    "Corrige el error de tipos en el archivo de configuración.",
    "Traduza este e-mail para o inglês, por favor.",
    "이 코드가 왜 느린지 설명해줘.",
    "Spiega la differenza tra una presentazione orale e un documento scritto.",
    "Scrivi un'email al mio capo per chiedere un giorno di ferie.",
    "Resume el siguiente artículo en tres frases.",
    "Hazme un Excel con los gastos del mes.",
    "Crie uma apresentação em PowerPoint com oito slides sobre segurança.",
    "Qual è il miglior framework per un sito web piccolo?",
    "Wie kann ich meinen Lebenslauf bei der Bewerbung am besten ergänzen?",
    "Ändere in der Präsentation.pptx die Folie 3 und lass den Rest unverändert.",
    "Fasse die wichtigsten Punkte aus dem Bericht zusammen."
  ]),
  // Short asks (a few words) and short plain asks.
  ...medium("deck", ["Make a pitch deck for my startup.", "Folien für meinen Vortrag bitte."]),
  ...medium("website", ["Mach mir eine Website für mein Café.", "Build a landing page."]),
  ...medium("resume", ["Crée un CV pour moi.", "Erstelle einen Lebenslauf."]),
  ...medium("app_mockup", ["アプリのモックアップを作って。", "Design an app prototype."]),
  ...medium("html_email", ["Create a newsletter email for my shop."]),
  ...medium("research", ["Research electric ferries and write a report."]),
  ...rows(null, [
    "Fix this bug in the parser.",
    "Thanks, that works for me.",
    "What is a CV exactly?",
    "Was ist eine Landingpage?",
    "Make the text shorter.",
    "Mach den Text kürzer.",
    "Explain slides in PowerPoint."
  ]),
  // Second batch: read while choosing the page families, tune data from then on.
  ...medium("deck", [
    "Prepare a slide deck for the school board explaining next year's budget in plain language.",
    "Ich brauche Slides für ein Kundenmeeting zur neuen Preisstruktur, möglichst knapp und optisch ansprechend.",
    "プロジェクトの進捗を報告するスライドを8ページ分お願いします。"
  ]),
  ...medium("research", [
    "Find out what is known about the health effects of intermittent fasting and compile a report with sources.",
    "Untersuche die Entwicklung der Mieten in Mittelstädten und erstelle einen belegten Bericht.",
    "Haz una investigación sobre energía geotérmica en Chile y presenta un informe con referencias."
  ]),
  ...medium("website", [
    "Set up a small site for my cleaning service with a services list, a testimonials block and a quote request form.",
    "Erstelle die Homepage für unseren Ruderverein mit Terminen, Galerie und Mitgliedsantrag.",
    "咖啡店的官网设计一下，需要菜单、门店地址和预订按钮。"
  ]),
  ...medium("app_mockup", [
    "Prototype a meditation app: a welcome flow, a session player screen and a progress view.",
    "Entwirf die Screens für eine Bibliotheks-App: Suche, Ausleihe und Merkliste.",
    "Maak een prototype voor een app om de afvalkalender te bekijken, met meldingen en instellingen."
  ]),
  ...medium("resume", [
    "I need a professional CV for a warehouse supervisor with ten years of experience and a forklift license.",
    "Gestalte meinen Lebenslauf neu: Werkstudent im Marketing, zwei Praktika, gute Englischkenntnisse.",
    "Hazme un CV moderno de una página para una diseñadora de producto."
  ]),
  ...medium("html_email", [
    "Create the HTML email for our webinar reminder with the date, a speaker photo area and a register button.",
    "Erstelle den Versand-Newsletter für unsere Gärtnerei im Frühling als HTML-Mail mit Bildern und Angeboten.",
    "Crea un correo HTML de bienvenida para nuevos socios del gimnasio con un botón de activación."
  ]),
  ...rows(null, [
    "What are the main differences between a CV and a résumé?",
    "Kannst du mir erklären, wie eine Präsentation gut aufgebaut wird?",
    "Fix the typo in the second slide of my deck.pptx and save the file.",
    "Zeig mir, welche Dateien in diesem Ordner zuletzt geändert wurden.",
    "Summarize the research paper I attached in plain language.",
    "Wie sieht der Wetterbericht für morgen in Hamburg aus?",
    "Write a polite email to the school secretary about my son's absence.",
    "Convertis ce tableau Excel en CSV.",
    "Why is my Python script throwing a KeyError?",
    "Recommend three books about urban planning.",
    "Translate my résumé into English.",
    "¿Cuál es la mejor manera de aprender a programar desde cero?",
    "List the pros and cons of building a mobile app versus a progressive web app.",
    "Mach aus dieser Liste eine Excel-Tabelle mit Summenzeile."
  ]),
  // Third batch: read before the final constants, tune data from then on.
  ...medium("website", [
    "Make a clean homepage for my carpentry business, with a gallery of past projects and a phone number button.",
    "Mach mir bitte eine Seite für meinen Hundesalon, mit Preisen und Öffnungszeiten."
  ]),
  ...medium("app_mockup", [
    "Create a clickable prototype for a grocery list app, with a list view, a scan screen and a settings page.",
    "Entwirf das Design für eine Meditations-Timer-App mit Startscreen und Statistik."
  ]),
  ...medium("html_email", [
    "Write the HTML for an order confirmation email with a logo, an item table and a tracking button.",
    "Fais-moi une newsletter par e-mail en HTML pour la rentrée de notre école de musique."
  ]),
  ...medium("deck", [
    "Make a presentation deck introducing our design team to the new hires, around nine slides.",
    "Erstelle ein Slide-Deck für den Jahresrückblick unseres Sportvereins."
  ]),
  ...medium("resume", [
    "Build a resume for a retail manager with a summary, a work history and a short skills list.",
    "Erstelle einen übersichtlichen Lebenslauf für meine Bewerbung als Pflegefachkraft."
  ]),
  ...medium("research", [
    "Look into the economics of rooftop solar for small businesses in Spain and write up a report that cites its sources.",
    "Untersuche, wie sich der Radverkehr in europäischen Hauptstädten entwickelt hat, und schreibe einen quellenbasierten Bericht.",
    "Étudie l'impact des écrans sur le sommeil des adolescents et rédige un rapport sourcé."
  ]),
  ...rows(null, [
    "Is a résumé or a CV better for a job in Canada?",
    "Wie viele Seiten sollte eine Bewerbung haben?",
    "Can you explain how responsive design works?",
    "Edit the footer text on my index.html so that it says 2027.",
    "Pass die Schriftgröße in meiner Präsentation.pptx auf 18 an.",
    "Recommend a good color palette for a bakery brand.",
    "Welche Gründe gibt es für eine hohe Absprungrate bei Newslettern?",
    "Summarize this article about electric ferries in three bullet points.",
    "Schreib eine kurze Nachricht an meinen Trainer, dass ich später komme.",
    "Find the bug that makes my React component render twice.",
    "What does the word 'prototype' mean in software?",
    "Erstelle ein Word-Dokument mit einer Packliste für den Campingurlaub.",
    "Pesquise o preço da gasolina hoje e me diga o valor médio.",
    "Ordne meine Notizen alphabetisch und gib sie mir als Liste zurück."
  ]),
  // Held out: written after the constants were fixed, read once.
  ...medium(
    "website",
    [
      "Bau mir eine Webseite für meinen Fahrradverleih mit Preisliste, Standortkarte und Buchungsformular.",
      "Create a simple site for my community garden with a news section and a volunteer sign-up."
    ],
    true
  ),
  ...medium(
    "app_mockup",
    [
      "Sketch the screens of a language-learning app as a tappable prototype: lessons, quiz and profile.",
      "Conçois les écrans d'une application de suivi de colis, sous forme de maquette cliquable."
    ],
    true
  ),
  ...medium(
    "html_email",
    [
      "Gestalte eine Einladungs-Mail im HTML-Format für unser Sommerfest, mit Bild und Anmelde-Button.",
      "Create a promotional email in HTML for a flash sale with a countdown banner and a shop button."
    ],
    true
  ),
  ...medium(
    "deck",
    [
      "Build me a keynote-style deck about the history of cycling, fifteen slides, bold visuals.",
      "Erstelle ein Pitch-Deck für mein Café-Konzept mit Marktanalyse, Team und Finanzplan."
    ],
    true
  ),
  ...medium(
    "resume",
    [
      "Gib mir einen frischen, modernen Lebenslauf für eine Marketing-Managerin mit zehn Jahren Erfahrung.",
      "Make a polished CV for a mechanical engineer who is switching to data science."
    ],
    true
  ),
  ...medium(
    "research",
    [
      "Collect what is publicly known about microplastics in drinking water and write a well-sourced report.",
      "Recherchiere zu den Folgen des Fachkräftemangels im Handwerk und fasse die Ergebnisse in einem Bericht mit Quellen zusammen.",
      "調査して、日本の再生可能エネルギーの導入状況を出典付きの報告書にしてください。"
    ],
    true
  ),
  ...rows(
    null,
    [
      "How do I convert a Figma design into responsive CSS?",
      "Was ist der Unterschied zwischen einer Webseite und einer Webapp?",
      "Please shorten my résumé summary to two sentences.",
      "Wie formuliere ich eine freundliche Absage auf eine Bewerbung?",
      "Translate this slide text into Italian: Our mission is to make banking simple.",
      "Open the PDF in my downloads and tell me how many pages it has.",
      "Which programming language should I learn first?",
      "Erkläre mir bitte die Funktionsweise eines Elektromotors.",
      "Review the following email draft and make the tone friendlier.",
      "Calculate 15 percent of 2,340.",
      "Welche Sehenswürdigkeiten gibt es in Prag?",
      "Update the version number in package.json to 2.4.0.",
      "Give me a checklist for moving to a new apartment.",
      "Spiega come funziona un'asta online."
    ],
    true
  )
];
