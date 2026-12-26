/** Invented German vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_DE: PassageLexicon = {
  spaced: true,
  nouns: [
    "Fahrplan",
    "Haushaltsplan",
    "Wartungskonzept",
    "Sicherheitsprüfung",
    "Besucherbefragung",
    "Liefervertrag",
    "Dienstplan",
    "Prüfbericht",
    "Förderantrag",
    "Zugangsregelung",
    "Jahresabschluss",
    "Schulungsprogramm"
  ],
  entities: [
    "Hafenmole Marrow",
    "Depot Quillbach",
    "Anbau Tessin",
    "Halle Aldergate",
    "Mühle Norrvik",
    "Kai Sablon",
    "Lager Hollerbrunn",
    "Werft Pellwick",
    "Dock Draymouth",
    "Werk Vennstedt",
    "Labor Corriveau",
    "Bahnhof Ashby",
    "Schleuse Fenwick",
    "Anbau Larkspur",
    "Brücke Orrin",
    "Bibliothek Thistle",
    "Halle Wexcombe",
    "Depot Yarrowby",
    "Kai Brindle",
    "Werkstatt Kestrel",
    "Klinik Mossgate",
    "Haus Pennant",
    "Halle Rushmere",
    "Mühle Sandrift"
  ],
  attributes: [
    "Öffnungszeiten",
    "Tragfähigkeit",
    "Jahresbudget",
    "Mitarbeiterzahl",
    "Nutzfläche",
    "Eintrittspreis",
    "Wartungsintervall",
    "Fassungsvermögen",
    "Stellplätze",
    "Lärmgrenze",
    "Sanierungsjahr",
    "Nennleistung",
    "Lagervolumen",
    "Anmeldefrist",
    "Reaktionszeit",
    "Prüftermin"
  ],
  neutral: [
    "Zum Thema {noun} wurde vor der Quartalssitzung ein Papier an alle Abteilungen verteilt und nach Anmerkungen des Regionalbüros zweimal überarbeitet.",
    "Mehrere Mitglieder baten um mehr Klarheit beim Thema {noun}, da frühere Entwürfe zu viele Einzelheiten dem Ermessen vor Ort überließen.",
    "Eine Zusammenfassung zum Thema {noun} liegt als Anhang bei, zusammen mit dem Protokoll der Arbeitsgruppe.",
    "Frühere Fassungen zum Thema {noun} bleiben im Archiv verfügbar und können vom aktuellen Wortlaut abweichen."
  ],
  aboutEntity: [
    "{entity} wurde in der Diskussion über das Thema {noun} mehrfach erwähnt, meist im Zusammenhang mit geplanten Arbeiten.",
    "Besucher von {entity} werden daran erinnert, dass die Regeln zum Thema {noun} für alle Auftragnehmer gelten."
  ],
  aboutAttribute: [
    "Die Angabe {attribute} wird alle paar Jahre überprüft und zusammen mit dem Thema {noun} veröffentlicht.",
    "Fragen zur Angabe {attribute} richten Sie bitte an das Regionalbüro."
  ],
  mention: "Zur Angabe {attribute} bei {entity} siehe den Abschnitt weiter unten.",
  fact: "Für {entity} gilt: Die Angabe {attribute} lautet {value}.",
  goalKeywords: "{attribute} {entity}",
  goalQuestion: "Wie lautet die Angabe {attribute} bei {entity}?",
  heading: "Abschnitt zum Thema {noun}",
  question: "Wo finde ich Informationen zum Thema {noun}?"
};
