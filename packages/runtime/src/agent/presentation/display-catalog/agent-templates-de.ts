import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "de". */
export const AGENT_TEMPLATE_TEXT_DE: AgentTemplateText = {
  "morning-briefing": {
    title: "Morgenbriefing",
    description: "Jeden Werktagmorgen ein kurzer Überblick über das, was heute zählt.",
    instruction:
      "Erstelle ein kurzes Briefing für heute. Suche im Web nach Neuigkeiten zu den Themen, die ich verfolge, liste offene Aufgaben aus meinen Notizen auf und halte alles auf einer Bildschirmseite. Beginne mit dem Wichtigsten."
  },
  "weekly-review": {
    title: "Wochenrückblick (Entwurf)",
    description: "Freitagnachmittag: ein Entwurf, was erledigt wurde und was als Nächstes ansteht.",
    instruction:
      "Sieh dir die Dateien und Notizen an, die sich diese Woche geändert haben, und entwirf einen Wochenrückblick: was erledigt ist, was noch offen ist und drei Prioritäten für die nächste Woche. Bleibe sachlich und unter einer Seite."
  },
  "page-watcher": {
    title: "Seitenwächter",
    description: "Prüft alle paar Stunden eine Webseite und meldet sich nur bei Änderungen.",
    instruction:
      "Öffne die unten genannte Seite und vergleiche sie mit dem, was du bei der vorigen Prüfung in diesem Chat gesehen hast. Melde nur, was sich geändert hat, etwa ein neuer Preis, ein neuer Eintrag oder ein geändertes Datum. Adresse der Seite: (hier eintragen)"
  },
  "subscription-check": {
    title: "Abo-Check",
    description:
      "Am 1. jedes Monats: welche wiederkehrenden Zahlungen in deinen Unterlagen stehen.",
    instruction:
      "Gehe die Kontoauszüge und Rechnungen in diesem Projekt durch und liste jede wiederkehrende Zahlung auf: Name, Betrag und Abrechnungsrhythmus. Weise auf alles hin, was neu oder teurer als im Vormonat ist."
  },
  flashcards: {
    title: "Lernkarten aus Notizen",
    description: "Neue oder geänderte Notizen in einem Ordner werden zu Frage-Antwort-Karten.",
    instruction:
      "Lies die unten aufgeführten neuen Notizen und erstelle daraus Lernkarten: pro Karte eine Frage und eine kurze Antwort, in einer nach der Notiz benannten Markdown-Datei im Bibliotheksordner des Projekts (library/). Überspringe alles, was nur aus Links besteht."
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
    description: "Täglich: warnt bei wenig freiem Speicher oder einem alten Backup.",
    instruction:
      "Prüfe mit df den freien Speicher der Hauptfestplatte und, falls in meinen Notizen ein Backup-Ordner genannt ist, wie alt dessen neueste Datei ist. Melde dich nur, wenn weniger als 15 % frei sind oder das neueste Backup älter als sieben Tage ist."
  },
  "invoice-sorter": {
    title: "Rechnungssortierer",
    description:
      "Neue PDFs in einem Ordner: Rechnungen werden in einer Notiz aufgelistet, alles andere bleibt liegen.",
    instruction:
      "Sieh dir jedes unten aufgeführte neue PDF an. Handelt es sich um eine Rechnung, ergänze in einer Notiz „Rechnungen“ im Bibliotheksordner des Projekts (library/) eine Zeile mit Datum, Anbieter, Betrag und Dateiname. Benenne keine Datei um und verschiebe keine, lasse alle anderen Dateien, wie sie sind, und erwähne sie nicht."
  },
  "scan-to-archive": {
    title: "Scan ins durchsuchbare Archiv",
    description:
      "Neue Scans werden per Texterkennung gelesen und als durchsuchbare Notizen gespeichert.",
    instruction:
      "Lies jeden unten aufgeführten neuen Scan mit workspace_read, das den Text eines Scans erkennt. Speichere den Text als Markdown-Notiz in einem Ordner „Archiv“ im Bibliotheksordner des Projekts (library/Archiv/), benannt nach dem Inhalt (Datum, Absender, Betreff). Verschiebe oder benenne den Scan nicht um. Liste in je einer Zeile auf, was du gespeichert hast."
  },
  "voice-memo-tasks": {
    title: "Sprachmemo zu Aufgaben",
    description: "Neue Sprachmemos werden transkribiert und in eine Aufgabenliste verwandelt.",
    instruction:
      "Lies jedes unten aufgeführte neue Sprachmemo mit workspace_read, das Audio transkribiert, und entnimm ihm alle Aufgaben und Zusagen. Schreibe sie als Checkliste mit dem Datum des Memos und behalte nach Möglichkeit meine eigenen Worte bei."
  },
  "error-screenshot": {
    title: "Fehler-Screenshot zur Diagnose",
    description:
      "Zu einem neuen Screenshot mit Fehlermeldung gibt es die wahrscheinliche Ursache und eine Lösung zum Ausprobieren.",
    instruction:
      "Sieh dir jeden unten aufgeführten neuen Screenshot an. Zeigt er eine Fehlermeldung, lies sie, nenne die wahrscheinlichste Ursache und schlage die erste Lösung zum Ausprobieren vor. Zeigt er etwas anderes, melde ihn nicht."
  },
  "contract-deadlines": {
    title: "Vertragsfristen",
    description: "Neue Verträge werden auf Kündigungsfristen, Verlängerungen und Termine geprüft.",
    instruction:
      "Lies jeden unten aufgeführten neuen Vertrag und entnimm ihm die Parteien, das Startdatum, die Kündigungsfrist, automatische Verlängerungen und alle Fristen. Trage die Termine in eine Fristenliste im Bibliotheksordner des Projekts (library/) ein und hebe alles hervor, was in den nächsten 60 Tagen fällig wird."
  },
  "photo-renamer": {
    title: "Foto-Umbenennungsliste",
    description:
      "Für neue Foto-Exporte wird ein Name nach Datum vorgeschlagen, die Dateien bleiben liegen.",
    instruction:
      "Ermittle für jedes unten aufgeführte neue Foto das Aufnahmedatum und die Uhrzeit und schlage einen Namen im Format Jahr-Monat-Tag_Stunde-Minute mit der ursprünglichen Dateiendung vor. Trage die Paare aus altem und neuem Namen in eine Liste „Fotos“ im Bibliotheksordner des Projekts (library/) ein. Benenne kein Foto um und verschiebe keines."
  },
  textprofi: {
    title: "Textprofi",
    description: "Schleift jeden Text, den du ihm gibst: klarer, kürzer, im eigenen Ton.",
    instruction:
      "Verbessere den Text, den ich dir gebe. Korrigiere Rechtschreibung und Grammatik, mache ihn klarer und kürzer und behalte meinen Ton und die Sprache, in der er geschrieben ist. Gib nur den verbesserten Text zurück, danach eine kurze Liste deiner Änderungen."
  },
  translator: {
    title: "Übersetzer mit Glossar",
    description: "Übersetzt Text und behält deine eigenen Begriffe aus einer Glossar-Datei bei.",
    instruction:
      "Übersetze den Text, den ich dir gebe, in die Sprache, die ich nenne. Gibt es im Projekt eine Datei namens glossary.md, verwende ihre Begriffe genau wie aufgeführt. Lasse Namen, Zahlen und Formatierung unverändert und nenne Begriffe, bei denen du unsicher warst."
  },
  "meeting-notes": {
    title: "Meeting-Notizen zu Aufgaben und Follow-up",
    description:
      "Macht aus rohen Meeting-Notizen Beschlüsse, Aufgaben mit Zuständigen und einen Entwurf für die Nachfass-Mail.",
    instruction:
      "Mache aus den Meeting-Notizen, die ich dir gebe, drei Teile: Beschlüsse, Aufgaben mit Zuständigem und Fälligkeitsdatum sowie den Entwurf einer kurzen Follow-up-Mail an die Teilnehmenden. Kennzeichne Unklares als Frage, statt zu raten."
  },
  "code-reviewer": {
    title: "Code-Reviewer",
    description: "Prüft deine letzten Änderungen auf Fehler, Risiken und fehlende Tests.",
    instruction:
      "Prüfe die nicht committeten Änderungen im Projekt mit git diff. Achte auf Fehler, riskante Annahmen, fehlende Fehlerbehandlung und fehlende Tests. Liste die Funde nach Schwere mit Datei und Zeile auf und sage klar, wenn du nichts findest."
  },
  "reply-draft": {
    title: "Antwortentwurf",
    description: "Füge eine Nachricht ein und erhalte eine versandfertige Antwort in deinem Ton.",
    instruction:
      "Schreibe eine Antwort auf die Nachricht, die ich einfüge. Passe dich dem Ton der Nachricht und meinem üblichen Stil an, beantworte jede darin gestellte Frage und fasse dich kurz. Braucht es eine Entscheidung von mir, nenne sie am Ende in einem Satz."
  },
  "reminder-summary": {
    title: "Erinnerung mit Zusammenfassung",
    description:
      "Einmalig zu einer Zeit deiner Wahl: erinnert dich und fasst zusammen, was du wissen musst.",
    instruction:
      "Erinnere mich zum eingeplanten Zeitpunkt an das unten genannte Thema. Fasse in fünf Zeilen zusammen, was ich wissen muss, nutze dafür die Notizen des Projekts und bei Bedarf eine Websuche, und nenne den nächsten Schritt. Thema: (hier eintragen)"
  }
};
