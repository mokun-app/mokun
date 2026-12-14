// Deutscher Text der Startseite. Dieselben Schlüssel und Fakten wie en.mjs; README.md nennt die
// Quellen. Anrede: du.
export default {
  lang: "de",
  title: "Mokun — ein KI-Arbeitsplatz, gebaut für lokale Modelle",
  description:
    "Mokun ist ein kostenloser Open-Source-KI-Arbeitsplatz für deinen eigenen Computer: Chat, Code und Design in einer App, mit deinen Dateien, Office-Dokumenten, einem Browser, einem Gedächtnis, einer iPhone-App und einer Chrome-Erweiterung. Gebaut für lokale Modelle, und es arbeitet mit den Cloud-Modellen, die du schon nutzt.",
  ogDescription:
    "Chat, Code und Design in einer kostenlosen Open-Source-App auf deinem Computer. Gebaut für lokale Modelle, und es arbeitet mit den Cloud-Modellen, die du schon nutzt.",
  nav: {
    skip: "Zum Inhalt springen",
    home: "Mokun Startseite",
    label: "Hauptnavigation",
    links: [
      ["#jobs", "Was es macht"],
      ["#modes", "So arbeitet es"],
      ["#local", "Lokale Modelle"],
      ["#yours", "Deine Daten"]
    ],
    otherLanguage: "English",
    theme: "Dunkles Design",
    download: "Download"
  },
  hero: {
    title: "Ein KI-Arbeitsplatz.<br />Gebaut für {mark} Modelle.<br />Läuft mit jedem Modell.",
    mark: "lokale",
    lede: "Chat, Code und Design in einer App auf deinem Computer, mit deinen Dateien und Office-Dokumenten, einem Browser, einem Gedächtnis, einer iPhone-App und einer Erweiterung für dein eigenes Chrome. Mokun holt das Beste aus einem Modell auf deinem eigenen Rechner heraus und arbeitet genauso mit den Cloud-Modellen, die du schon nutzt.",
    terms: "Ohne Konto. Kostenlos und Open Source.",
    download: "Kostenlos laden",
    secondary: "So arbeitet es",
    platforms: "macOS · Windows · Linux · iPhone · Chrome-Erweiterung",
    petAlt: "Mokuns Tasse mit ihrem >_-Gesicht",
    shotAlt:
      "Mokun auf dem Mac mit einem lokalen Qwen-Modell: Es vergleicht drei Laptop-Angebote in einer Tabelle, empfiehlt eines und nennt die zwei Dokumente, die es geschrieben hat",
    caption:
      "Jeder Bildschirm auf dieser Seite ist die echte App. Die Menschen, Dateien und Zahlen darin sind erfunden."
  },
  jobs: {
    title: "Was Leute abgeben, und was zurückkommt.",
    lede: "Schreib es so, wie du es einer Kollegin mit einem freien Nachmittag sagen würdest. Du bekommst eine Datei, mit der du weiterarbeitest, keinen Chat zum Abschreiben.",
    get: "Du bekommst",
    quotes: ["„", "“"],
    items: [
      {
        cup: "espresso",
        ask: "Hier ist mein Belege-Ordner von diesem Jahr. Sortier ihn für die Steuererklärung.",
        get: "Eine Tabelle nach Steuer-Kategorien, mit Summen.",
        note: "Mit einem lokalen Modell verlässt kein einziger Beleg deinen Computer."
      },
      {
        cup: "cortado",
        ask: "Welches der drei Laptop-Angebote soll die Schule nehmen?",
        get: "Eine Vergleichstabelle, die Bestellung und eine Notiz fürs Sekretariat.",
        note: "Es hat die 375 € Einrichtung gefunden, die eine Firma im Preis weggelassen hat."
      },
      {
        cup: "galao",
        ask: "Was ändert das neue Mietrecht für uns? Mit Quellen.",
        get: "Ein kurzer Bericht in klaren Worten.",
        note: "Jede Aussage verweist auf die Seite, von der sie stammt."
      },
      {
        cup: "latte",
        ask: "Mach zehn Folien aus diesem Bericht für Donnerstag. Ruhig, und die Zahlen groß.",
        get: "Eine PowerPoint-Datei, vor deinen Augen gebaut.",
        note: "Zeig auf eine Folie und sag, was anders werden soll."
      },
      {
        cup: "americano",
        ask: "Trag jeden Montag um 8 die Bestellungen der Woche in Bestellungen.xlsx ein.",
        get: "Die Tabelle ist aktuell, bevor du dich hinsetzt, samt dem, was knapp wird.",
        note: "Ein Probelauf zeigt, was es ändern würde, bevor es die Tabelle anfasst."
      },
      {
        cup: "doppio",
        ask: "Der Bestellknopf tut auf älteren iPhones nichts. Finde heraus, warum, und behebe es.",
        get: "Die Ursache, die Korrektur und einen neuen Test.",
        note: "Es hat die Tests laufen lassen und im eigenen Browser bis zur Zahlung durchgeklickt."
      }
    ]
  },
  modes: {
    title: "Chat, Code und Design. Ein Fenster.",
    lede: "Den Modus wechselst du oben im Fenster. Alle drei lesen deine Dateien, nutzen dieselben Modelle und beenden eine Aufgabe gleich: mit einer Prüfung.",
    rows: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        title: "Für den Papierkram der Woche.",
        text: [
          "Es liest PDFs, Word- und Excel-Dateien, Fotos und Webseiten und schreibt Word, Excel, PowerPoint und PDF — oder bearbeitet die Dateien, die du schon hast, direkt.",
          "Recherchen kommen mit ihren Quellen. Was es sich merken soll, bleibt auf deiner Festplatte."
        ],
        shot: "receipts",
        alt: "Mokun sortiert 52 Beleg-Dateien in fünf Steuer-Kategorien mit Anzahl und Summe und nennt die fünf Dateien, die einen Menschen brauchen"
      },
      {
        id: "code",
        icon: "code",
        name: "Code",
        title: "Für Code, der dir wichtig ist.",
        text: [
          "Es liest das Projekt, führt Befehle in einer Sandbox aus, bearbeitet Dateien und lässt deine Tests laufen. Bevor es eine Korrektur fertig nennt, prüft es sie — mit den Tests oder per Durchklicken im eigenen Browser — und sagt dir, was gelaufen ist.",
          "Jede Änderung ist ein Wiederherstellungspunkt: Mach eine Datei rückgängig oder geh im Chat zu einer beliebigen Nachricht zurück."
        ],
        shot: "code",
        alt: "Mokuns Antwort auf einen Fehler im Bestellvorgang: die Ursache, die drei geänderten Dateien, der neue Code und die zwei Prüfungen, die gelaufen sind"
      },
      {
        id: "design",
        icon: "palette",
        name: "Design",
        title: "Für alles, was Leute ansehen.",
        text: [
          "Folien, eine Shop-Seite, ein Dashboard, ein Formular oder eine Rechnung. Du siehst neben dem Chat zu, wie es entsteht, und änderst es, indem du darauf zeigst.",
          "Es startet von einer der 147 Vorlagen oder von deinem eigenen Designsystem."
        ],
        shot: "design",
        alt: "Der Design-Modus: ein Feld für die Beschreibung und die Formate, die Mokun erstellen kann, von Folien bis HTML-E-Mail",
        templates: {
          caption: "Ein paar der Vorlagen, aus dem Open-Source-Projekt OpenDesign.",
          items: [
            ["html-ppt-taste-editorial", "Vorlage für redaktionelle Folien"],
            ["meeting-notes", "Vorlage für ein Besprechungsprotokoll"],
            ["finance-report", "Vorlage für einen Finanzbericht"],
            ["invoice", "Vorlage für eine Rechnung"],
            ["mobile-app", "Vorlage für einen Handy-Bildschirm"],
            ["magazine-poster", "Vorlage für ein Magazin-Plakat"]
          ]
        }
      },
      {
        id: "automations",
        icon: "lightning",
        name: "Automationen",
        title: "Für Aufgaben, die jede Woche wiederkommen.",
        text: [
          "Schreib eine Aufgabe einmal. Sie läuft nach Zeitplan, wenn eine Datei in einem Ordner landet, oder wenn du ihren <code>@namen</code> in einem Chat tippst.",
          "Vor dem ersten echten Lauf zeigt ein Probelauf, was sie ändern würde."
        ],
        shot: "automation",
        alt: "Eine Automation namens Montagsbestellungen, geplant für montags um 8:00 Uhr, mit ihren Anweisungen"
      }
    ],
    crew: {
      label: "Die Tassen der Helfer",
      caption:
        "Große Aufgaben teilt es auf Helfer auf, bis zu 16 gleichzeitig. Jeder bekommt einen Kaffeenamen, seine eigene Tasse und in einem Git-Projekt seine eigene Kopie des Codes.",
      cups: [
        ["espresso", "Espresso"],
        ["cortado", "Cortado"],
        ["latte", "Latte"],
        ["macchiato", "Macchiato"],
        ["galao", "Galão"],
        ["affogato", "Affogato"],
        ["ristretto", "Ristretto"],
        ["bombon", "Bombón"]
      ]
    }
  },
  local: {
    title: "Gebaut für das Modell auf deinem Computer.",
    lede: "Ein Modell auf deinem eigenen Rechner kostet nichts, bleibt privat und läuft ohne Internet. Mokun ist dafür gemacht, echte Arbeit aus ihm herauszuholen.",
    facts: [
      [
        "Es findet deinen lokalen Server.",
        "LM Studio, Ollama, llama.cpp, vLLM, Jan, KoboldCpp, GPT4All und text-generation-webui erkennt es von selbst. Keine Adresse zum Eintippen."
      ],
      [
        "Es lässt das Modell nicht doppelt lesen.",
        "Mokun hält den Anfang jeder Anfrage Byte für Byte gleich, damit dein lokaler Server weiterverwendet, was er schon berechnet hat, statt das ganze Gespräch neu zu lesen."
      ],
      [
        "Es weiß, mit wem es spricht.",
        "Ein kleines lokales Modell, ein starkes lokales oder ein gehostetes: Mokun unterscheidet sie und passt an, wie eng es jedes führt und prüft."
      ],
      [
        "Seine eigenen kleinen Modelle kommen mit.",
        "Die Suche über deine Dokumente, das Lesen gescannter Seiten, Diktieren und Vorlesen nutzen kleine Modelle, die mit der App kommen."
      ]
    ],
    models: {
      title: "Und mit jedem anderen Modell.",
      text: [
        "Melde dich mit deinem ChatGPT-Abo an, nutz einen Schlüssel für einen von 27 Anbieter-Typen oder verbinde einen beliebigen OpenAI-kompatiblen Server. Das Modell wechselst du pro Chat.",
        "Dienste kommen über MCP dazu: 77 Connectoren sind eingebaut, jeder andere MCP-Server lässt sich genauso anschließen."
      ],
      label: "Modell-Anbieter, mit denen Mokun arbeitet",
      local: "auf deinem Computer",
      plan: "dein Abo",
      more: "Jeder OpenAI-kompatible Server",
      fine: "Die Logos sind Marken ihrer Inhaber und nennen nur die Anbieter, mit denen Mokun arbeitet."
    }
  },
  yours: {
    title: "Dein Computer macht die Arbeit.",
    lede: "Mokun ist eine App auf deinem Mac oder PC, keine Website, auf die du etwas hochlädst.",
    facts: [
      [
        "Deine Dateien bleiben auf deiner Festplatte.",
        "Chats, Erinnerungen und die Suche über deine Dokumente liegen auf deinem Computer. Es gibt kein Mokun-Konto, keine Analyse und keine Absturzberichte."
      ],
      [
        "Befehle laufen in einer Sandbox.",
        "In der Sandbox des Betriebssystems, ohne Internet außer für Paket-Downloads. Geheime Dateien wie <code>.env</code> bleiben außer Reichweite. Du entscheidest, ob es vor jeder Änderung fragt."
      ],
      [
        "Schlüssel bleiben im Schlüsselbund.",
        "API-Schlüssel liegen im Passwortspeicher deines Systems, nicht in einer Einstellungsdatei."
      ],
      [
        "Nur was du schickst, geht raus.",
        "Mit einem Modell auf deinem eigenen Computer muss nichts ihn verlassen. Mit einem Cloud-Modell geht das Gespräch an diesen Anbieter. Websuche und Connectoren gehen nur nach draußen, wenn du sie einschaltest."
      ]
    ]
  },
  devices: {
    title: "Am Schreibtisch, auf dem Handy, im Browser.",
    lede: "Die Arbeit läuft auf deinem Computer. Das hier sind die Wege hinein.",
    switchLabel: "Desktop-System",
    os: [
      ["mac", "macOS", "Die native App für Apple Silicon und macOS 26.", "Mokun unter macOS"],
      [
        "windows",
        "Windows",
        "Dieselbe App für Windows auf x64 und ARM, mit einem Installer, der sie aktuell hält.",
        "Mokun unter Windows"
      ],
      [
        "linux",
        "Linux",
        "Dieselbe App für Linux auf x64 und ARM, als .deb oder .rpm.",
        "Mokun unter Linux"
      ]
    ],
    browser: ["Chrome · Edge · Brave", "Die Mokun-Erweiterung fragt, welche Tabs sie nutzen darf"],
    phone: [
      "iPhone",
      "Die Mokun-iPhone-App mit einer entworfenen Mail an die Eltern der Klasse 4b"
    ],
    trio: [
      [
        "Sprich mit ihm",
        "Diktieren, Antworten vorlesen lassen oder freihändig reden, am Schreibtisch oder auf dem Handy."
      ],
      [
        "Deine eigenen Tabs",
        "Die Erweiterung gibt Mokun nur die Tabs, die du auswählst, angemeldet als du, in Chrome, Edge oder Brave."
      ],
      [
        "iPhone",
        "Per QR-Code mit deinem Computer koppeln, dann unterwegs tippen, diktieren oder sprechen."
      ]
    ]
  },
  more: {
    title: "Außerdem dabei",
    items: [
      [
        "Deine alten Chats",
        "Bring deinen Verlauf aus ChatGPT, Claude, LibreChat oder Open WebUI mit."
      ],
      ["Projekte", "Anweisungen, Dokumente und Ergebnisse einer Aufgabe, an einem Ort."],
      ["Sechs Sprachen", "Deutsch, Englisch, Spanisch, Französisch, Chinesisch und Japanisch."]
    ]
  },
  open: {
    title: "Open Source, Apache 2.0.",
    paragraphs: [
      "Alles liegt auf GitHub: der Agent, die Apps für Mac, Windows, Linux und iPhone und die Chrome-Erweiterung. Lies es, bau es, ändere es.",
      "Für Entwickler ist es auch ein Harness: <code>mokun exec</code> für Skripte und CI, ein MCP-Server für andere Agenten, Hooks um jedes Werkzeug, und deine <code>AGENTS.md</code>, Skills und Claude-Code-Plugins so, wie sie sind."
    ],
    repo: "Quellcode auf GitHub",
    devLabel: "Beispiel: Mokun auf der Kommandozeile",
    dev: `<span class="c"># eine Aufgabe, ohne Fenster, aus einem Skript oder CI</span>
<span class="k">mokun exec</span> "fix the failing test in src/cart"

<span class="c"># andere Agenten geben Mokun Arbeit über MCP</span>
<span class="k">mokun mcp</span>`
  },
  download: {
    title: "Hol dir Mokun.",
    lede: "Kostenlos für jeden Computer, den du hast. Die Desktop-Downloads kommen aus den GitHub-Releases des Projekts, die iPhone-App aus dem App Store.",
    allReleases: "Alle Releases auf GitHub",
    pending:
      "Das erste Release wird gerade fertig. Sobald es da ist, erscheint hier der passende Download für deinen Computer.",
    here: "Dieser Computer",
    source:
      'Lieber selbst bauen? <a href="{repo}">Quellcode und Bauanleitung liegen auf GitHub.</a>',
    platforms: [
      {
        id: "mac",
        icon: "apple-logo",
        name: "macOS",
        needs: "Apple Silicon, macOS 26",
        soon: "Mit dem ersten Release"
      },
      {
        id: "windows",
        icon: "windows",
        name: "Windows",
        needs: "x64 oder ARM",
        soon: "Mit dem ersten Release"
      },
      {
        id: "linux",
        icon: "linux-logo",
        name: "Linux",
        needs: ".deb oder .rpm, x64 oder ARM",
        soon: "Mit dem ersten Release"
      },
      {
        id: "iphone",
        icon: "device-mobile",
        name: "iPhone",
        needs: "iOS 26, gekoppelt mit deinem Computer",
        soon: "Bald im App Store"
      },
      {
        id: "chrome",
        icon: "browser",
        name: "Chrome-Erweiterung",
        needs: "Chrome, Edge oder Brave",
        soon: "Bald im Chrome Web Store"
      }
    ],
    js: {
      downloadFor: "Download für {os}",
      version: "Version {version} · {date}",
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
        "Nichts. Mokun ist Open Source unter Apache 2.0. Ein Cloud-Modell berechnet dir, was du nutzt; dein ChatGPT-Abo oder ein Modell auf deinem eigenen Computer kostet nichts extra."
      ],
      [
        "Warum nicht einfach ChatGPT?",
        "Für eine schnelle Antwort reicht eine Chat-App. Mokun ist dafür da, dass die Arbeit erledigt wird: Es arbeitet in deinen Ordnern, hinterlässt fertige Dateien und erledigt Aufgaben nach Zeitplan — mit dem Modell deiner Wahl, auch einem auf deinem eigenen Computer. Es kann sogar dein ChatGPT-Abo nutzen."
      ],
      [
        "Muss ich programmieren können?",
        "Nein. Das meiste, was Leute Mokun geben, sind Dokumente, Recherchen, Tabellen und E-Mails. Code ist einer seiner Modi, nicht der Kern."
      ],
      [
        "Was brauche ich?",
        "Einen Mac mit Apple Silicon und macOS 26 oder einen Windows- oder Linux-PC mit x64 oder ARM. Dazu einen Weg zu einem Modell: dein ChatGPT-Abo, einen API-Schlüssel von einem Anbieter oder ein Modell auf deinem eigenen Computer mit LM Studio, Ollama oder llama.cpp — LM Studio zeigt dir, welche in deinen Speicher passen."
      ],
      [
        "Geht es ohne Internet?",
        "Mit einem Modell auf deinem eigenen Computer, ja. Der Agent, sein Gedächtnis und die Suche über deine Dateien laufen lokal. Cloud-Modelle, Websuche und Connectoren brauchen das Internet, wenn du sie nutzt."
      ],
      [
        "Wann kann ich es haben?",
        "Mit dem ersten Release, das gerade fertig wird. Die Downloads oben schalten sich von selbst frei, sobald es da ist; die iPhone-App und die Erweiterung folgen in ihren Stores."
      ]
    ]
  },
  footer: {
    tagline: "Ein Open-Source-KI-Arbeitsplatz für deinen eigenen Computer.",
    product: "Produkt",
    openSource: "Open Source",
    legal: "Rechtliches",
    license: "Lizenz Apache 2.0",
    build: "Selbst bauen",
    contact: "Kontakt",
    fine: "© 2026 Mokun · Open Source unter Apache 2.0"
  }
};
