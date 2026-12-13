// The website's story for the dev-harness pages, per page language. Each pair swaps a
// harness page's own demo text (left, always English) for the invented story of the site
// (right). The pages' UI chrome follows the browser locale on its own.

const AUTOMATION_KEYS = [
  "Weekly report",
  "weekly-report",
  "Collect what changed in the team notes this week, check example.org for the release notes and write a short report into Reports.",
  "A short weekly report on what changed in the team notes.",
  "Mondays at 8:00 AM"
];

const DESIGN_KEYS = [
  "Pitch deck for a bike-sharing startup in Vienna",
  "Onboarding for a fitness app, calm and spacious",
  "Landing page for a note-taking app for students",
  "Wireframes for a recipe app",
  "Dashboard for an online shop",
  "VIAD Bike Sharing",
  "Autumn campaign"
];

const zip = (keys, values) => keys.map((key, i) => [key, values[i]]);

/**
 * The design fixture's format tiles are English data; the app shows the runtime's own
 * titles per language (packages/runtime/src/design/design-output-type-copy.ts).
 */
const DESIGN_FORMATS_DE = [
  ["Color + type pairing", "Farben und Schrift"],
  ["Mobile app", "Mobile App"],
  ["HTML email", "HTML-E-Mail"],
  ["3D object", "3D-Objekt"],
  ["Résumé", "Lebenslauf"],
  ["Design system", "Designsystem"],
  ["Document", "Dokument"],
  ["Research", "Recherche"],
  ["Slides", "Folien"],
  ["Blank", "Leer"],
  [
    "Mokun picks the medium that fits your brief.",
    "Mokun wählt das Medium, das zu deinem Briefing passt."
  ]
];

export const RESTAGE = {
  en: {
    automation: zip(AUTOMATION_KEYS, [
      "Monday orders",
      "monday-orders",
      "Go through last week's orders in the shop inbox, add them to Orders.xlsx and tell me which products are running low.",
      "Last week's orders into the sheet, and what to restock.",
      "Mondays at 8:00 AM"
    ]),
    design: zip(DESIGN_KEYS, [
      "Slides for Thursday's team meeting",
      "Library app for the school",
      "Summer page for the linen shop",
      "Sign-up form for parents",
      "Shop orders dashboard",
      "School",
      "Shop"
    ]),
    extension: {
      group: "Shop",
      tabs: [
        { id: 11, title: "Orders — Leinenhof admin", url: "https://admin.example.com/orders" },
        { id: 12, title: "Parcel labels", url: "https://parcels.example.com/labels" },
        { id: 13, title: "Supplier portal — linen", url: "https://supplier.example.net/catalog" },
        { id: 14, title: "Class 4b timetable", url: "https://school.example.org/timetable" }
      ]
    }
  },
  de: {
    automation: zip(AUTOMATION_KEYS, [
      "Montagsbestellungen",
      "montags-bestellungen",
      "Geh die Bestellungen der letzten Woche im Shop-Postfach durch, trag sie in Bestellungen.xlsx ein und sag mir, welche Produkte knapp werden.",
      "Bestellungen der Woche in die Tabelle, und was nachbestellt werden muss.",
      "Montags um 8:00 Uhr"
    ]),
    design: [
      ...zip(DESIGN_KEYS, [
        "Folien für die Teamsitzung am Donnerstag",
        "Bibliotheks-App für die Schule",
        "Sommerseite für den Leinen-Shop",
        "Anmeldeformular für Eltern",
        "Dashboard für Shop-Bestellungen",
        "Schule",
        "Shop"
      ]),
      ...DESIGN_FORMATS_DE
    ],
    extension: {
      group: "Shop",
      tabs: [
        {
          id: 11,
          title: "Bestellungen — Leinenhof Admin",
          url: "https://admin.example.com/orders"
        },
        { id: 12, title: "Paketlabels", url: "https://parcels.example.com/labels" },
        {
          id: 13,
          title: "Lieferantenportal — Leinen",
          url: "https://supplier.example.net/catalog"
        },
        { id: 14, title: "Stundenplan 4b", url: "https://school.example.org/timetable" }
      ]
    }
  }
};
