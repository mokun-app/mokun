// Deutscher Text der Startseite. Dieselben Fakten wie in en.mjs; README.md nennt die Quellen.
export default {
  lang: "de",
  title: "Mokun — ein KI-Arbeitsplatz auf deinem eigenen Computer",
  description:
    "Mokun ist ein kostenloser Open-Source-KI-Arbeitsplatz auf deinem eigenen Computer: Er liest deine Dateien, recherchiert, schreibt Dokumente und Folien, repariert Code und erledigt Aufgaben nach Zeitplan — mit dem Modell deiner Wahl. Mac, Windows, Linux, iPhone und dein Chrome.",
  ogDescription:
    "Kostenlos und Open Source. Liest deine Dateien, recherchiert, schreibt, baut und prüft — mit dem Modell deiner Wahl. Mac, Windows, Linux, iPhone und dein Chrome.",
  nav: {
    skip: "Zum Inhalt springen",
    home: "Mokun Startseite",
    label: "Hauptnavigation",
    links: [
      ["#day", "Ein Tag damit"],
      ["#why", "Warum kein Chat"],
      ["#need", "Was du brauchst"],
      ["#open", "Open Source"]
    ],
    otherLanguage: "English",
    theme: "Design wechseln",
    download: "Download"
  },
  hero: {
    logoAlt: "Mokun-Logo: eine lächelnde Kaffeetasse mit einem Terminal-Prompt",
    title:
      'Ein <span style="white-space: nowrap">KI-Arbeitsplatz</span> auf deinem eigenen Computer.',
    lede: "Gib ihm einen Ordner, eine Frage oder eine lästige Aufgabe. Mokun liest deine Dateien, schlägt nach, schreibt den Brief, die Tabelle oder die Folien, repariert den Code und erledigt Aufgaben nach Zeitplan — mit dem Modell deiner Wahl, auf deinem Rechner oder in der Cloud. Kostenlos und Open Source.",
    download: "Download",
    day: "Einen Tag ansehen",
    where: "Mac, Windows und Linux. Eine iPhone-App. Eine Erweiterung für dein eigenes Chrome.",
    asksLabel: "Was Leute Mokun fragen",
    asks: [
      "Was hat sich zwischen diesen zwei Fassungen des Mietvertrags geändert?",
      "Sortier meine Belege für die Steuererklärung.",
      "Welches der drei Laptop-Angebote soll die Schule nehmen?",
      "Such mir Fliesenläden in der Nähe, die samstags aufhaben.",
      "Der Bestellknopf tut auf älteren iPhones nichts.",
      "Trag jeden Montag die Bestellungen der Woche in die Tabelle ein.",
      "Mach aus den Notizen von heute Abend eine Mail an die anderen Eltern.",
      "Mach zehn Folien aus diesem Bericht für Donnerstag.",
      "Vergleich unsere Versandpreise mit drei Paketdiensten."
    ]
  },
  day: {
    eyebrow: "Ein Tag mit Mokun",
    title: "Maras Montag, in der Reihenfolge, in der sie ihn abgegeben hat.",
    intro:
      "Mara unterrichtet eine vierte Klasse und hilft im Leinen-Shop ihres Partners. Die Screenshots zeigen die echte App; Mara, der Shop und alle Zahlen darin sind erfunden.",
    scenes: [
      {
        hour: "morning",
        label: "7:48, Schul-Laptop",
        time: "7:48",
        meta: "Schul-Laptop · Windows",
        ask: "Die drei Angebote für die neuen Klassen-Laptops liegen in Angebote/. Welches nehmen wir? Schreib dann die Bestellung an den Gewinner.",
        notes: [
          "Mokun liest die drei PDFs, rechnet die Einrichtungsgebühr dazu, die eine Firma im Gesamtpreis weggelassen hat, und begründet, warum es trotzdem 120 € mehr für ein anderes zahlen würde.",
          "Bestellung und Notiz fürs Sekretariat liegen im Projekt, bevor es klingelt."
        ],
        alt: "Mokun unter Windows: eine Vergleichstabelle von drei Laptop-Angeboten, eine Empfehlung und die zwei erstellten Dokumente"
      },
      {
        hour: "morning",
        label: "8:00, die Montagsaufgabe",
        time: "8:00",
        meta: "Läuft von allein · jeden Montag",
        ask: "Geh die Bestellungen der letzten Woche im Shop-Postfach durch, trag sie in Bestellungen.xlsx ein und sag mir, welche Produkte knapp werden.",
        notes: [
          "Einmal geschrieben, läuft sie jetzt von allein — nach Zeitplan, wenn eine Datei in einem Ordner landet, oder wenn sie in irgendeinem Chat <code>@montags-bestellungen</code> tippt.",
          "Der Probelauf hat gezeigt, was passieren würde, bevor die Tabelle angefasst wurde."
        ],
        alt: "Eine Automation namens Montagsbestellungen, geplant für montags um 8:00, mit ihren Anweisungen"
      },
      {
        hour: "noon",
        label: "12:35, Folien",
        time: "12:35",
        meta: "Mac · Mittagspause",
        ask: "Mach Folien aus meinen Notizen zur Lesestunde für die Teamsitzung am Donnerstag. Ruhig, und die Zahlen groß.",
        notes: [
          "Der Design-Modus baut sie neben dem Chat. Sie zeigt auf eine Folie und sagt, was anders sein soll, schaut sich eine dunklere Variante an und nimmt eine PowerPoint-Datei mit in die Sitzung.",
          "Derselbe Modus macht eine Shop-Seite, ein Dashboard, ein Formular oder eine Rechnung."
        ],
        alt: "Design-Modus: ein Feld für die Beschreibung und die Formate, die Mokun erstellen kann, von Folien bis HTML-Mail"
      },
      {
        hour: "afternoon",
        label: "16:10, im eigenen Chrome",
        time: "16:10",
        meta: "Ihr eigenes Chrome · Mokun-Erweiterung",
        ask: "Druck die Paketlabels für die Bestellungen von heute.",
        notes: [
          "Die Paket-Website hat keine Schnittstelle, und sie ist dort schon angemeldet. Mit der Mokun-Erweiterung gibt sie genau die Tabs frei, die sie auswählt — hier die Shop-Gruppe — und sieht zu, wie Mokun sich durchklickt.",
          "Das geht in Chrome, Edge und Brave."
        ],
        alt: "Die Mokun-Erweiterung fragt, welche Tabs sie freigeben soll: die Tab-Gruppe Shop ist ausgewählt"
      },
      {
        hour: "afternoon",
        label: "17:45, der Code des Shops",
        time: "17:45",
        meta: "Mac · der Code des Shops",
        ask: "Zwei Kundinnen schreiben, dass der Bestellknopf auf ihrem iPhone nichts tut. Bei mir geht er. Finde heraus, warum, und behebe es.",
        notes: [
          "Mokun findet eine Zeile, die Safari vor Version 16.4 nicht lesen kann, ersetzt sie, lässt die Tests laufen und klickt sich im eigenen Browser durch den Checkout, bevor es die Aufgabe für erledigt erklärt.",
          "Nebenbei prüfen Sub-Agenten — benannt nach Kaffeesorten — die Produktfotos und die Versandpreise."
        ],
        alt: "Code-Modus: die Ursache des Fehlers, die geänderten Dateien, der Code und die Prüfungen",
        altAside: "Die Sub-Agenten Cortado und Bombon laufen, Latte ist fertig und hat berichtet"
      },
      {
        hour: "dusk",
        label: "19:05, in der Straßenbahn",
        time: "19:05",
        meta: "iPhone · in der Straßenbahn nach Hause",
        ask: "Mach aus meinen Notizen vom Elternabend eine kurze Mail an die anderen Eltern. Freundlich, und ohne Namen von Kindern.",
        notes: [
          "Die iPhone-App spricht mit Mokun auf ihrem Computer zu Hause, deshalb hat das Handy dieselben Modelle, Dateien und Projekte. Sie kann tippen, diktieren oder in den Sprechmodus wechseln und einfach reden."
        ],
        alt: "Die Mokun-iPhone-App mit der entworfenen Mail an die Eltern der Klasse 4b"
      },
      {
        hour: "night",
        label: "21:02, am Küchentisch",
        time: "21:02",
        meta: "Mac · am Küchentisch",
        ask: "Hier ist mein Belege-Ordner von diesem Jahr. Sortier ihn für die Steuererklärung und sag mir, was fehlt.",
        notes: [
          "Aus 52 PDFs und Handyfotos wird eine Tabelle, mit einem eigenen Blatt für die fünf, die sich nicht zuordnen ließen.",
          "Keiner davon hat den Mac verlassen: Das Modell läuft auf ihm."
        ],
        alt: "Belege in fünf Kategorien sortiert, mit Anzahl und Summen"
      }
    ],
    templates: {
      caption:
        "Ein paar der 147 Vorlagen, von denen Design ausgeht — oder es folgt deinem eigenen Designsystem. Vorlagen aus dem Open-Source-Projekt OpenDesign.",
      items: [
        ["html-ppt-taste-editorial", "Vorlage für redaktionelle Folien"],
        ["meeting-notes", "Vorlage für Besprechungsnotizen"],
        ["finance-report", "Vorlage für einen Finanzbericht"],
        ["invoice", "Vorlage für eine Rechnung"],
        ["mobile-app", "Vorlage für einen Handy-Bildschirm"],
        ["magazine-poster", "Vorlage für ein Magazin-Plakat"]
      ]
    }
  },
  why: {
    title: "Warum nicht einfach ChatGPT?",
    paragraphs: [
      "Wenn du eine Frage beantwortet haben willst, reicht eine Chat-App. Mokun ist für den Fall, dass die Arbeit erledigt sein soll: Es öffnet den Ordner auf deinem Computer, liest die vierzig Dateien darin und legt ein fertiges Dokument, eine Tabelle oder den reparierten Code dahin, wo du ihn brauchst — keine Antwort, die du aus einem Fenster kopierst.",
      "Es macht auch ohne dich weiter. Aufgaben laufen nach Zeitplan oder sobald eine Datei in einem Ordner landet, es kann in deinen eigenen, angemeldeten Browser-Tabs arbeiten, und bevor es „fertig“ sagt, prüft es sein eigenes Ergebnis.",
      "Und du wählst das Modell. Ein kostenloses, das auf deinem eigenen Computer läuft, eines der großen Cloud-Modelle, oder <strong>dein bestehendes ChatGPT-Abo</strong> — melde dich damit an, und Mokun arbeitet damit."
    ]
  },
  everywhere: {
    eyebrow: "Jeder Bildschirm, den sie hat",
    title: "Derselbe Arbeitsplatz auf dem Mac, dem PC, dem Handy und in Chrome.",
    intro:
      "Ein Mokun macht die Arbeit; jedes Gerät ist ein Zugang. Chats, Projekte und Dateien sind dieselben, wo immer sie sie öffnet.",
    mac: ["macOS", "Die native App, für Apple Silicon und macOS 26.", "Mokun unter macOS"],
    phone: [
      "iPhone",
      "Koppelt sich per QR-Code mit deinem Computer.",
      "Die Chat-Liste der iPhone-App"
    ],
    pc: ["Windows und Linux", "Dieselbe App, für x64 und ARM.", "Mokun unter Linux"],
    chrome: [
      "Chrome, Edge, Brave",
      "Lässt Mokun in Tabs arbeiten, die du auswählst, angemeldet als du.",
      "Die Mokun-Erweiterung für Chrome"
    ]
  },
  local: {
    eyebrow: "Deine Modelle",
    title: "Es läuft mit dem Modell, das du wählst — auch mit dem auf deinem Laptop.",
    intro:
      "LM Studio, Ollama oder llama.cpp auf deinem eigenen Rechner, oder OpenAI, Anthropic, Gemini und zwei Dutzend andere Anbieter. Du kannst pro Chat wechseln.",
    chartLabel:
      "Illustration: Mit einem gleichbleibenden Prompt nutzt der Server bei jedem Schritt wieder, was er schon berechnet hat, und liest nur das Neue",
    turn: "Schritt",
    legendHit: "Aus dem Cache des Servers",
    legendNew: "In diesem Schritt gelesen",
    paragraphs: [
      "<strong>Kleine lokale Modelle schaffen echte Arbeit.</strong> Mokun hält das, was es ans Modell schickt, von Schritt zu Schritt Byte für Byte gleich. So nutzt ein lokaler Server wieder, was er schon berechnet hat, statt das ganze Gespräch neu zu lesen.",
      "Es passt an, wie eng es das Modell führt, je nachdem, welches Modell vor ihm sitzt, und findet die Server auf deinem Rechner, ohne dass du sie eintragen musst:"
    ]
  },
  trust: {
    title: "Was deins bleibt.",
    items: [
      [
        "Deine Dateien",
        "Chats, Gedächtnis und die Suche über deine Dokumente liegen auf deiner Festplatte. Kein Mokun-Konto, keine Nutzungsdaten."
      ],
      [
        "Deine Schlüssel",
        "API-Schlüssel liegen im Schlüsselspeicher deines Systems. Geheime Dateien wie <code>.env</code> bleiben für den Agenten zu, bis du eine öffnest."
      ],
      [
        "Dein Wort",
        "Befehle laufen in der Sandbox des Betriebssystems, standardmäßig offline. Du entscheidest, ob es vor Änderungen fragt oder einfach arbeitet."
      ],
      [
        "Dein Zurück",
        "Jede Änderung ist ein Wiederherstellungspunkt. Geh eine Datei zurück, oder zu jeder Nachricht im Chat."
      ]
    ]
  },
  need: {
    eyebrow: "Was du brauchst",
    title: "Einen Computer, und einen Weg zu einem Modell.",
    intro: "Bei Mokun musst du dich nirgends anmelden. Wähle den Computer, dann, wo gedacht wird.",
    columns: [
      {
        title: "Einen Computer",
        items: [
          "<b>Mac</b> mit Apple Silicon und macOS 26",
          "<b>Windows</b> auf x64 oder ARM",
          "<b>Linux</b> auf x64 oder ARM, als .deb oder .rpm"
        ]
      },
      {
        title: "Ein Modell — eins von dreien",
        items: [
          "<b>Dein ChatGPT-Abo.</b> Melde dich damit an; kein API-Schlüssel nötig.",
          "<b>Ein API-Schlüssel</b> von OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek oder einem anderen Anbieter. Du bezahlst dort, was du nutzt.",
          "<b>Ein Modell auf deinem eigenen Rechner</b> mit LM Studio, Ollama oder llama.cpp. Kostenlos und ganz offline; es braucht genug Arbeitsspeicher für das Modell — LM Studio zeigt, welche passen."
        ]
      },
      {
        title: "Optional",
        items: [
          "<b>iPhone</b> mit iOS 26, gekoppelt mit deinem Computer",
          "<b>Chrome, Edge oder Brave</b> für die Erweiterung",
          "<b>Konnektoren</b> zu den Diensten, die du schon nutzt"
        ]
      }
    ]
  },
  open: {
    eyebrow: "Open Source",
    title: "Kostenlos, Apache 2.0, und offen entwickelt.",
    paragraphs: [
      "Der komplette Quellcode von Mokun liegt unter der Apache-2.0-Lizenz auf GitHub: der Agent, die Apps für Mac, Windows, Linux und iPhone, und die Chrome-Erweiterung. Lies ihn, bau ihn, ändere ihn.",
      "Für Entwickler ist es auch eine Grundlage zum Weiterbauen: ein MCP-Server für andere Agenten, <code>mokun exec</code> für Skripte und CI, Hooks um jedes Werkzeug, und deine <code>AGENTS.md</code>, Skills und Claude-Code-Plugins, wie sie sind."
    ],
    repo: "Quellcode auf GitHub",
    devLabel: "Beispiel: Mokun von der Kommandozeile",
    dev: `<span class="c"># eine Aufgabe, ohne Fenster, aus einem Skript oder CI</span>
<span class="k">mokun exec</span> "behebe den fehlschlagenden Test in src/cart und lass alle Tests laufen"

<span class="c"># andere Agenten können Mokun per MCP Arbeit geben</span>
<span class="k">mokun mcp</span>`
  },
  more: {
    title: "Der Rest des Werkzeugkastens",
    paragraphs: [
      "Es recherchiert mit Quellen, liest die Seiten und verknüpft jede Aussage mit ihrer Herkunft. Es schreibt Word-, Excel-, PowerPoint- und PDF-Dateien oder bearbeitet deine direkt. Es merkt sich, was du ihm sagst, und findet es auf deinem eigenen Rechner wieder.",
      "Projekte halten Anweisungen, Dokumente und Ergebnisse zusammen. Du kannst diktieren, dir Antworten vorlesen lassen oder freihändig mit ihm reden. 77 Konnektoren erreichen die Dienste, die du nutzt, angemeldet mit deren eigenem Login.",
      "Du kannst deinen Verlauf aus ChatGPT oder Claude mitnehmen. Es spricht Deutsch, Englisch, Spanisch, Französisch, Chinesisch und Japanisch. Ein Backup ist eine Datei auf deiner Festplatte, auf Wunsch mit Passwort."
    ]
  },
  download: {
    eyebrow: "Download",
    title: "Kostenlos. Für jeden Computer, den du hast.",
    intro:
      "Mokun ist Open Source unter Apache 2.0. Die Downloads kommen aus den GitHub-Releases des Projekts; die iPhone-App kommt über den App Store.",
    allReleases: "Alle Releases auf GitHub",
    pending:
      "Das erste Release wird gerade fertig. Sobald es da ist, erscheint hier der passende Download für deinen Computer.",
    source:
      'Lieber selbst bauen? <a href="{repo}">Quellcode und Bauanleitung liegen auf GitHub.</a>',
    platforms: [
      {
        id: "mac",
        name: "macOS",
        needs: "Apple Silicon, macOS 26",
        soon: "Mit dem ersten Release"
      },
      { id: "windows", name: "Windows", needs: "x64 oder ARM", soon: "Mit dem ersten Release" },
      {
        id: "linux",
        name: "Linux",
        needs: ".deb oder .rpm, x64 oder ARM",
        soon: "Mit dem ersten Release"
      },
      {
        id: "iphone",
        name: "iPhone",
        needs: "iOS 26, gekoppelt mit deinem Computer",
        soon: "Bald im App Store"
      },
      {
        id: "chrome",
        name: "Chrome-Erweiterung",
        needs: "Chrome, Edge oder Brave",
        soon: "Bald im Chrome Web Store"
      }
    ],
    js: {
      downloadFor: "Download für {os}",
      version: "Version {version} · {date}",
      pending:
        "Das erste Release wird gerade fertig. Sobald es da ist, erscheint hier der passende Download für deinen Computer.",
      os: { mac: "macOS", windows: "Windows", linux: "Linux" },
      arm: "ARM",
      x64: "x64"
    }
  },
  faq: {
    title: "Fragen",
    items: [
      [
        "Was kostet es?",
        "Nichts. Mokun ist Open Source unter Apache 2.0. Wenn du ein Cloud-Modell nutzt, rechnet der Anbieter ab, was du verbrauchst; dein ChatGPT-Abo oder ein Modell auf deinem eigenen Computer kostet nichts extra."
      ],
      [
        "Muss ich programmieren können?",
        "Nein. Das meiste, was Leute Mokun geben, sind Dokumente, Recherche, Tabellen und E-Mails. Code ist einer seiner Modi, nicht sein Zweck."
      ],
      [
        "Braucht es Internet?",
        "Nicht mit einem Modell auf deinem eigenen Computer. Der Agent, sein Gedächtnis und die Suche über deine Dateien laufen lokal. Cloud-Modelle, Websuche und Konnektoren sind da, wenn du sie einschaltest."
      ],
      [
        "Was verlässt meinen Rechner?",
        "Nur, was du an einen Modell-Anbieter oder ein Werkzeug schickst, das du eingeschaltet hast. Es gibt kein Mokun-Konto und keine Nutzungsdaten."
      ],
      [
        "Wann kann ich es haben?",
        "Mit dem ersten Release, das gerade fertig wird. Die Downloads oben schalten sich von selbst frei, sobald es da ist; die iPhone-App folgt im App Store."
      ]
    ]
  },
  closing: {
    title: "Erst Kaffee, dann Magie.",
    text: "Kostenlos und Open Source, für Mac, Windows, Linux und das iPhone.",
    download: "Download",
    github: "Auf GitHub ansehen"
  },
  footer: {
    license: "Open Source · Apache 2.0",
    label: "Rechtliches",
    contact: "Kontakt"
  }
};
