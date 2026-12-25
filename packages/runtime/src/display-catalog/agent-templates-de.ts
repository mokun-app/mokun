import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "de". */
export const AGENT_TEMPLATE_TEXT_DE: AgentTemplateText = {
  "morning-briefing": {
    title: "Morgenbriefing",
    description: "Jeden Werktagmorgen ein kurzer Überblick über das Wichtigste für heute.",
    instruction:
      "Erstelle ein kurzes Briefing für heute. Suche im Web nach Neuigkeiten zu den Themen, die ich verfolge, liste offene Aufgaben aus meinen Notizen auf und fasse alles so kurz, dass es auf eine Bildschirmseite passt. Beginne mit dem Wichtigsten."
  },
  "weekly-review": {
    title: "Wochenrückblick (Entwurf)",
    description:
      "Freitagnachmittag: ein Entwurf dazu, was erledigt ist und was als Nächstes ansteht.",
    instruction:
      "Sieh dir die Dateien und Notizen an, die sich diese Woche geändert haben, und entwirf einen Wochenrückblick: was erledigt ist, was noch offen bleibt und drei Prioritäten für nächste Woche. Bleibe sachlich und unter einer Seite."
  },
  "page-watcher": {
    title: "Seitenüberwachung",
    description: "Prüft alle paar Stunden eine Webseite und meldet sich nur bei Änderungen.",
    instruction:
      "Öffne die unten genannte Seite und vergleiche sie mit dem Stand der letzten Prüfung in diesem Chat. Melde nur Änderungen – etwa einen neuen Preis, einen neuen Eintrag oder ein geändertes Datum. Adresse der Seite: (hier eintragen)"
  },
  "subscription-check": {
    title: "Abo-Check",
    description:
      "Am 1. jedes Monats: Überblick über alle wiederkehrenden Zahlungen in deinen Unterlagen.",
    instruction:
      "Gehe die Kontoauszüge und Rechnungen in diesem Projekt durch und liste alle wiederkehrenden Zahlungen auf: Name, Betrag und Abrechnungsrhythmus. Hebe alles hervor, was neu oder teurer geworden ist als im Vormonat."
  },
  flashcards: {
    title: "Lernkarten aus Notizen",
    description: "Neue oder geänderte Notizen in einem Ordner werden zu Frage-Antwort-Karten.",
    instruction:
      "Lies die unten aufgeführten neuen Notizen und erstelle daraus Lernkarten: pro Karte eine Frage und eine kurze Antwort, gespeichert als Markdown-Datei mit dem Namen der Notiz im Bibliotheksordner des Projekts (library/). Überspringe Notizen, die nur aus Links bestehen."
  },
  "overnight-research": {
    title: "Recherche über Nacht",
    description:
      "Recherchiert ein Thema, während du schläfst, und liefert morgens eine Zusammenfassung.",
    instruction:
      "Recherchiere das unten genannte Thema gründlich im Web, vergleiche mindestens drei unabhängige Quellen und schreibe eine Zusammenfassung mit Quellenliste. Kennzeichne klar, was unsicher ist. Thema: (hier eintragen)"
  },
  "disk-backup-check": {
    title: "Festplatten- und Backup-Check",
    description: "Täglich: warnt bei knappem Speicherplatz oder einem veralteten Backup.",
    instruction:
      "Prüfe mit df den freien Speicherplatz der Hauptfestplatte – und, falls in meinen Notizen ein Backup-Ordner steht, wie alt dessen neueste Datei ist. Melde dich nur, wenn weniger als 15 % frei sind oder das letzte Backup älter als sieben Tage ist."
  },
  "invoice-sorter": {
    title: "Rechnungssortierer",
    description:
      "Neue PDFs in einem Ordner: Rechnungen landen in einer Übersichtsnotiz, alles andere bleibt unberührt.",
    instruction:
      "Sieh dir jedes unten aufgeführte neue PDF an. Handelt es sich um eine Rechnung, ergänze in der Notiz „Rechnungen“ im Bibliotheksordner des Projekts (library/) eine Zeile mit Datum, Anbieter, Betrag und Dateiname. Benenne keine Datei um, verschiebe nichts, lasse alle anderen Dateien unberührt und erwähne sie nicht."
  },
  "scan-to-archive": {
    title: "Scans ins durchsuchbare Archiv",
    description:
      "Neue Scans werden per Texterkennung gelesen und als durchsuchbare Notizen gespeichert.",
    instruction:
      "Lies jeden unten aufgeführten neuen Scan mit workspace_read, das den Text eines Scans erkennt. Speichere den Text als Markdown-Notiz in einem Ordner „Archiv“ im Bibliotheksordner des Projekts (library/Archiv/), benannt nach dem Inhalt (Datum, Absender, Betreff). Verschiebe den Scan nicht und benenne ihn nicht um. Liste in je einer Zeile auf, was du gespeichert hast."
  },
  "voice-memo-tasks": {
    title: "Sprachmemos zu Aufgaben",
    description: "Neue Sprachmemos werden transkribiert und in eine Aufgabenliste übertragen.",
    instruction:
      "Lies jedes unten aufgeführte neue Sprachmemo mit workspace_read (das Audio transkribiert) und ziehe alle Aufgaben und Zusagen heraus. Erstelle daraus eine Checkliste mit dem Datum des Memos und behalte dabei möglichst meine eigenen Worte bei."
  },
  "error-screenshot": {
    title: "Fehler-Bildschirmfoto analysieren",
    description:
      "Zu jedem neuen Bildschirmfoto mit Fehlermeldung gibt es die wahrscheinliche Ursache und einen Lösungsvorschlag.",
    instruction:
      "Sieh dir jedes unten aufgeführte neue Bildschirmfoto an. Zeigt es eine Fehlermeldung, lies sie aus, nenne die wahrscheinlichste Ursache und schlage einen ersten Lösungsschritt vor. Zeigt es etwas anderes, ignoriere es."
  },
  "contract-deadlines": {
    title: "Vertragsfristen",
    description: "Neue Verträge werden auf Kündigungsfristen, Verlängerungen und Termine geprüft.",
    instruction:
      "Lies jeden unten aufgeführten neuen Vertrag und notiere Vertragsparteien, Startdatum, Kündigungsfrist, automatische Verlängerungen und alle Stichtage. Trage die Termine in eine Fristenliste im Bibliotheksordner des Projekts (library/) ein und hebe alles hervor, was in den nächsten 60 Tagen fällig wird."
  },
  "photo-renamer": {
    title: "Umbenennungsliste für Fotos",
    description:
      "Schlägt für neu exportierte Fotos Dateinamen nach Aufnahmedatum vor – die Originaldateien bleiben unberührt.",
    instruction:
      "Ermittle für jedes unten aufgeführte neue Foto Aufnahmedatum und Uhrzeit und schlage einen Namen im Format Jahr-Monat-Tag_Stunde-Minute mit der ursprünglichen Dateiendung vor. Trage alten und neuen Namen paarweise in die Liste „Fotos“ im Bibliotheksordner des Projekts (library/) ein. Benenne kein Foto um und verschiebe keines."
  },
  textprofi: {
    title: "Textprofi",
    description: "Feilt an jedem Text: klarer, kürzer, in deinem eigenen Ton.",
    instruction:
      "Verbessere den Text, den ich dir gebe. Korrigiere Rechtschreibung und Grammatik, formuliere ihn klarer und kürzer und behalte meinen Ton sowie die Originalsprache bei. Gib nur den verbesserten Text aus, gefolgt von einer kurzen Liste deiner Änderungen."
  },
  translator: {
    title: "Übersetzer mit Glossar",
    description: "Übersetzt Texte und übernimmt deine festen Begriffe aus einer Glossar-Datei.",
    instruction:
      "Übersetze den Text, den ich dir gebe, in die gewünschte Sprache. Gibt es im Projekt eine Datei namens glossary.md, verwende deren Begriffe genau wie aufgeführt. Lasse Namen, Zahlen und Formatierung unverändert und weise auf Begriffe hin, bei denen du unsicher warst."
  },
  "meeting-notes": {
    title: "Meeting-Notizen zu Aufgaben und Follow-up",
    description:
      "Macht aus groben Meeting-Notizen klare Beschlüsse, Aufgaben mit Zuständigen und den Entwurf einer Follow-up-Mail.",
    instruction:
      "Gliedere die Meeting-Notizen, die ich dir gebe, in drei Teile: Beschlüsse, Aufgaben mit Zuständigen und Fälligkeitsdatum sowie den Entwurf einer kurzen Follow-up-Mail an die Teilnehmenden. Kennzeichne Unklares als offene Frage, statt zu raten."
  },
  "code-reviewer": {
    title: "Code-Reviewer",
    description: "Prüft deine letzten Änderungen auf Fehler, Risiken und fehlende Tests.",
    instruction:
      "Prüfe die nicht committeten Änderungen im Projekt mit git diff. Achte auf Fehler, riskante Annahmen, fehlende Fehlerbehandlung und fehlende Tests. Liste deine Befunde nach Schweregrad mit Datei und Zeile auf und sage klar, wenn alles in Ordnung ist."
  },
  "reply-draft": {
    title: "Antwortentwurf",
    description:
      "Füge eine Nachricht ein – du bekommst eine versandfertige Antwort in deinem Stil.",
    instruction:
      "Schreibe eine Antwort auf die Nachricht, die ich einfüge. Passe dich dem Ton der Nachricht und meinem üblichen Stil an, beantworte alle Fragen darin und fasse dich kurz. Falls eine Entscheidung von mir nötig ist, nenne sie am Ende in einem Satz."
  },
  "reminder-summary": {
    title: "Erinnerung mit Zusammenfassung",
    description: "Einmalig zum Wunschtermin: erinnert dich und fasst das Wichtigste zusammen.",
    instruction:
      "Erinnere mich zum geplanten Zeitpunkt an das unten genannte Thema. Fasse in fünf Zeilen zusammen, was ich wissen muss – nutze dafür die Notizen im Projekt und bei Bedarf eine Websuche – und nenne den nächsten Schritt. Thema: (hier eintragen)"
  }
};
