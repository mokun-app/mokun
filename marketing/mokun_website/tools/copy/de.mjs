// Deutscher Text der Startseite. Dieselben Schlüssel und Fakten wie en.mjs; README.md nennt die
// Quellen. Anrede: du.
export default {
  lang: "de",
  title: "Mokun — ein Open-Source-KI-Arbeitsplatz, gebaut für lokale Modelle",
  description:
    "Mokun ist ein kostenloser Open-Source-Agent für deinen eigenen Computer: Chat, Code und Design mit deinen Dateien, Office-Dokumenten und einem Browser. Mokun findet LM Studio, Ollama oder llama.cpp von selbst, hält den Cache deines Servers über alle Runden warm und richtet seine Prompts nach dem Modell. Cloud-Modelle gehen auch.",
  ogDescription:
    "Ein Open-Source-Agent für Chat, Code und Design: Er findet LM Studio, Ollama oder llama.cpp, hält den Cache über alle Runden warm und richtet seine Prompts nach dem Modell. Kostenlos, ohne Konto.",
  nav: {
    skip: "Zum Inhalt springen",
    home: "Mokun Startseite",
    label: "Hauptnavigation",
    links: [
      ["#local", "Lokale Modelle"],
      ["#jobs", "Was Mokun macht"],
      ["#modes", "So arbeitet Mokun"],
      ["#faq", "Fragen"]
    ],
    otherLanguage: "English",
    theme: "Dunkles Design",
    download: "Download"
  },
  hero: {
    // `{mark}` bekommt den handgezeichneten Strich; `<br />` trennt die Zeilen.
    title: 'Ein <span class="nobr">KI-Agent</span>,<br />der auf deinen Rechner {mark}.',
    mark: "passt",
    lede: "Mokun ist ein kostenloser Open-Source-Arbeitsplatz für Chat, Code und Design. Er richtet sich nach dem Modell in deinem LM Studio, Ollama oder llama.cpp und hält den Cache deines Servers warm, statt ihn in jeder Runde das ganze Gespräch neu lesen zu lassen.",
    terms: "Cloud-Modelle gehen auch. Ohne Konto. Apache 2.0.",
    download: "Kostenlos laden",
    secondary: "Wie er passt",
    platforms: "macOS · Windows · Linux · iPhone · Chrome-Erweiterung",
    petAlt: "Mokuns Tasse mit ihrem >_-Gesicht",
    play: "Die 39-Sekunden-Tour abspielen, mit Ton",
    posterAlt:
      "Mokuns Modellauswahl: LM Studio und vLLM laufen auf diesem Computer, Ollama läuft nicht, dazu ein Feld für jeden OpenAI-kompatiblen Server",
    caption:
      "Jeder Bildschirm im Video und auf dieser Seite ist die echte App. Die Menschen, Dateien und Zahlen darin sind erfunden."
  },
  local: {
    title: "Gebaut für das Modell auf deinem Computer.",
    lede: "Vieles, was ein lokales Modell in einem Agenten langsam oder unzuverlässig wirken lässt, liegt am Harness drumherum. Das hier macht Mokun anders.",
    facts: [
      [
        "Mokun findet deinen Server.",
        "LM Studio, Ollama, llama.cpp, vLLM, Jan, KoboldCpp, GPT4All und text-generation-webui auf ihren üblichen Ports. Mokun liest den Kontext, den du wirklich geladen hast — <code>n_ctx</code> bei llama.cpp, die geladene Länge bei LM Studio — und schneidet Werkzeug-Ausgaben darauf zu."
      ],
      [
        "Dein Cache bleibt nutzbar.",
        "Jede Anfrage beginnt Byte für Byte mit der vorigen; ein Test in Mokuns CI lässt den Build scheitern, wenn etwas das bricht. Zusammenfassungen und Hilfsaufrufe kommen ans Ende, damit dein Server weiterverwendet, was er schon berechnet hat, statt den ganzen Chat neu zu verarbeiten."
      ],
      [
        "Mokun kennt ein 9B von einem 35B.",
        "Die Größe liest Mokun aus dem Modellnamen. Bis 14B, bei einem Mixture of Experts bis 14B aktiv, führt Mokun enger, prüft öfter und lässt ganze Dateien schreiben; größere Modelle bekommen Freiraum. Du kannst es pro Modell festlegen."
      ],
      [
        "Werkzeugaufrufe, die passen.",
        "Auf einem lokalen Server gehen die Werkzeug-Schemas strikt raus, sodass llama.cpp das Modell per Grammatik daran halten kann. Verpatzt ein Modell zweimal einen Aufruf, wechselt Mokun auf eine Hülle mit JSON-Schema."
      ],
      [
        "Einstellungen aus der Modellkarte.",
        "Das Sampling für Qwen 3.6, Gemma 4, GPT-OSS, DeepSeek, GLM, Kimi, Devstral und weitere kommt aus der Karte des jeweiligen Herstellers. Denken an oder aus geht über das Chat-Template, und Bilder bekommen nur Modelle, die laut deinem Server sehen können."
      ],
      [
        "Eigene kleine Modelle sind dabei.",
        "Die Suche über deine Dokumente (EmbeddingGemma mit einem Qwen3-Reranker), das Lesen gescannter Seiten (PaddleOCR), Diktieren (whisper.cpp) und Vorlesen (Kokoro) laufen in der App, neben deinem Modell."
      ]
    ],
    hardware: {
      title: "Was deine Hardware erwarten lässt.",
      text: [
        "Modelle bis 14B passen auf einen Rechner mit 16 GB und schaffen Chat, Dokumente und kleine Änderungen, wobei Mokun eng mitschaut. Agentenarbeit über eine ganze Codebasis trägt ab einem Modell der 30B-Klasse wie Qwen3.6-35B-A3B; das braucht bei 4 oder 5 Bit etwa 32 GB Speicher oder VRAM, dazu Platz für langen Kontext.",
        "Ein kleines Modell macht trotzdem Fehler, die einem großen Cloud-Modell nicht passieren. Im Code-Modus nennt Mokun eine Korrektur erst fertig, wenn Build, Typprüfung und Tests durchlaufen, damit du die Fehler siehst, bevor sie live gehen."
      ]
    },
    models: {
      title: "Und mit jedem anderen Modell.",
      text: [
        "Nutz einen Schlüssel für einen von 27 Anbieter-Typen, verbinde einen beliebigen OpenAI-kompatiblen Server oder melde dich mit deinem ChatGPT-Abo an. Das Modell wechselst du pro Chat.",
        "Dienste kommen über MCP dazu: 77 Connectoren sind eingebaut, jeder andere MCP-Server lässt sich genauso anschließen."
      ],
      label: "Modell-Anbieter, mit denen Mokun arbeitet",
      local: "auf deinem Computer",
      plan: "dein Abo",
      more: "Jeder OpenAI-kompatible Server"
    },
    stays: {
      title: "Was auf deinem Rechner bleibt.",
      facts: [
        [
          "Deine Dateien und Chats.",
          "Chats, Erinnerungen und der Index deiner Dokumente liegen auf deiner Festplatte. Es gibt kein Mokun-Konto, keine Analyse und keine Absturzberichte."
        ],
        [
          "Befehle, in einer Sandbox.",
          "In der Sandbox des Betriebssystems, ohne Internet außer zu Paket-Registries und GitHub. <code>.env</code> und andere Dateien mit Zugangsdaten bleiben draußen."
        ],
        [
          "Schlüssel, im Schlüsselbund.",
          "API-Schlüssel liegen im Passwortspeicher deines Systems, nicht in einer Einstellungsdatei."
        ]
      ]
    }
  },
  jobs: {
    title: "Was Leute Mokun geben.",
    lede: "Aufträge von Leuten, die ihre eigenen Modelle betreiben. Zurück kommt eine Datei, mit der du weiterarbeitest, kein Chat zum Abschreiben.",
    get: "Du bekommst",
    quotes: ["„", "“"],
    items: [
      {
        cup: "espresso",
        who: "Eine Entwicklerin mit 24-GB-Grafikkarte",
        ask: "Der Warenkorb-Test scheitert bei jedem zehnten Lauf. Finde heraus, warum, und behebe es.",
        get: "Die Ursache, die Korrektur und einen Test, der ohne sie scheitert.",
        note: "Fertig ist es erst, wenn die Tests in der Sandbox durchlaufen."
      },
      {
        cup: "cortado",
        who: "Ein Anwalt, der Mandantenakten nicht hochladen darf",
        ask: "Welche dieser 40 Verträge verlängern sich vor März von selbst?",
        get: "Eine Tabelle mit Klausel, Datum und Kündigungsfrist.",
        note: "Gescannte Seiten werden auf dem Rechner gelesen. Mit einem lokalen Modell verlässt keine Seite ihn."
      },
      {
        cup: "galao",
        who: "Eine Forscherin mit einem Ordner voller Paper",
        ask: "Bring diese 25 Paper in eine Tabelle: Methode, Stichprobe, Hauptergebnis.",
        get: "Eine Excel-Tabelle, eine Zeile pro Paper.",
        note: "Die Suche über den Ordner läuft auf dem kleinen Modell, das mit der App kommt."
      },
      {
        cup: "americano",
        who: "Jemand mit einem Server zu Hause",
        ask: "Geh jede Nacht um 2 die Backup-Logs durch und schreib auf, was schiefging.",
        get: "Eine laufende Liste in backups.md, eine Zeile pro Nacht.",
        note: "Ein Probelauf zeigt, was Mokun tun würde, bevor es das erste Mal ernst wird."
      },
      {
        cup: "latte",
        who: "Ein Freiberufler vor der Steuer",
        ask: "Hier ist mein Belege-Ordner von diesem Jahr. Sortier ihn für die Steuererklärung.",
        get: "Eine Tabelle nach Steuer-Kategorien, mit Summen.",
        note: "Zu unscharfe Fotos stehen auf einer Liste für dich, statt geraten zu werden."
      },
      {
        cup: "doppio",
        who: "Jemand mit einem Vortrag am Donnerstag",
        ask: "Mach zehn Folien aus diesem Bericht. Ruhig, und die Zahlen groß.",
        get: "Eine PowerPoint-Datei, vor deinen Augen gebaut.",
        note: "Zeig auf eine Folie und sag, was anders werden soll."
      }
    ]
  },
  modes: {
    title: "Chat, Code und Design. Ein Fenster.",
    lede: "Den Modus wechselst du oben im Fenster. Alle drei lesen deine Dateien und nutzen dasselbe Modell.",
    rows: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        title: "Für den Papierkram der Woche.",
        text: [
          "Mokun liest PDFs, Word- und Excel-Dateien, Fotos und Webseiten und schreibt Word, Excel, PowerPoint und PDF — oder bearbeitet die Dateien, die du schon hast, direkt.",
          "Recherchen kommen mit ihren Quellen. Projekte halten Anweisungen und Dateien einer Aufgabe zusammen."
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
          "Mokun liest das Projekt, führt Befehle in einer Sandbox aus, bearbeitet Dateien, lässt Build und Tests laufen oder klickt sich im eigenen Browser durch die Seite. Danach sagt Mokun dir, was gelaufen ist.",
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
          "Folien, eine Landingpage, ein Dashboard oder eine Rechnung, gebaut als Seite neben dem Chat. Zeig auf eine Stelle und sag, was anders werden soll, dann exportier nach PowerPoint oder PDF.",
          "Mokun startet von einer der 147 Vorlagen oder von deinem eigenen Designsystem."
        ],
        templates: {
          caption: "Sechs der 147 Vorlagen, aus dem Open-Source-Projekt OpenDesign.",
          items: [
            ["html-ppt-taste-editorial", "Vorlage für redaktionelle Folien"],
            ["finance-report", "Vorlage für einen Finanzbericht"],
            ["magazine-poster", "Vorlage für ein Magazin-Plakat"],
            ["meeting-notes", "Vorlage für ein Besprechungsprotokoll"],
            ["invoice", "Vorlage für eine Rechnung"],
            ["mobile-app", "Vorlage für einen Handy-Bildschirm"]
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
        "Große Aufgaben teilt Mokun auf Helfer auf, bis zu 16 gleichzeitig. Jeder bekommt einen Kaffeenamen, seine eigene Tasse und, wenn er Code schreibt, seinen eigenen Git-Worktree.",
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
  devices: {
    title: "Am Schreibtisch, auf dem Handy, im Browser.",
    lede: "Die Arbeit läuft auf deinem Computer. Das hier sind die Wege hinein.",
    switchLabel: "Desktop-System",
    os: [
      ["mac", "macOS", "Die native App für Apple Silicon und macOS 26."],
      [
        "windows",
        "Windows",
        "Dieselbe App für Windows auf x64 und ARM, mit einem Installer, der sie aktuell hält."
      ],
      ["linux", "Linux", "Dieselbe App für Linux auf x64 und ARM, als .deb oder .rpm."]
    ],
    shotAlt:
      "Mokun vergleicht drei Laptop-Angebote in einer Tabelle, empfiehlt eines und nennt die zwei Dokumente, die es geschrieben hat",
    browser: ["Chrome · Edge · Brave", "Die Mokun-Erweiterung fragt, welche Tabs sie nutzen darf"],
    phone: [
      "iPhone",
      "Die Mokun-iPhone-App mit einer entworfenen Mail an die Eltern der Klasse 4b"
    ],
    trio: [
      [
        "Sprich mit Mokun",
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
  open: {
    title: "Open Source, Apache 2.0.",
    paragraphs: [
      "Alles liegt auf GitHub: der Agent, die Apps für Mac, Windows, Linux und iPhone und die Chrome-Erweiterung. Lies es, bau es, ändere es.",
      "Mokun ist auch ein Harness: <code>mokun exec</code> erledigt eine Aufgabe ohne Fenster aus einem Skript oder CI, über <code>mokun mcp</code> geben andere Agenten ihm Arbeit, Hooks umschließen jedes Werkzeug, und deine <code>AGENTS.md</code>, Skills und Claude-Code-Plugins laden so, wie sie sind."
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
    lede: "Kostenlos für jeden Computer, den du hast. Die Desktop-Versionen kommen aus den GitHub-Releases des Projekts.",
    allReleases: "Alle Releases auf GitHub",
    pending:
      "Das erste Release wird gerade fertig. Folge den Releases auf GitHub, dann erfährst du, wann es da ist; danach erscheint hier der passende Download für deinen Computer.",
    phone: {
      text: "Am Handy? Mokun läuft auf deinem Computer.",
      share: "Schick dir den Link",
      subject: "Mokun, für meinen Computer"
    },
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
      soon: "Dem ersten Release folgen",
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
        "Nichts. Mokun ist Open Source unter Apache 2.0. Ein Modell auf deinem eigenen Rechner kostet den Strom, den es zieht; ein Cloud-Modell berechnet dir, was du nutzt."
      ],
      [
        "Warum nicht einfach der Chat in LM Studio oder Open WebUI?",
        "Die betreiben das Modell und chatten mit ihm, und Mokun nutzt sie als seinen Server. Dazu kommt, was eine Aufgabe braucht: deine Ordner, eine Shell in der Sandbox, Office-Dateien, ein Browser, Zeitpläne und eine Prüfung, bevor eine Korrektur als fertig gilt."
      ],
      [
        "Geht es ohne Internet?",
        "Ja, mit einem lokalen Modell. Der Agent, sein Gedächtnis und die kleinen Modelle für Suche, gescannte Seiten und Diktieren laufen alle auf deinem Rechner. Websuche und Connectoren brauchen das Internet und gehen nur nach draußen, wenn du sie einschaltest."
      ],
      [
        "Muss ich programmieren können?",
        "Nein. Das meiste, was Leute Mokun geben, sind Dokumente, Recherchen, Tabellen und E-Mails. Code ist einer von drei Modi."
      ],
      [
        "Kann ich meine alten Chats mitbringen?",
        "Ja, aus ChatGPT, Claude, LibreChat, Open WebUI und LM Studio."
      ],
      [
        "Welche Sprachen spricht die App?",
        "Deutsch, Englisch, Spanisch, Französisch, Chinesisch und Japanisch."
      ]
    ]
  },
  footer: {
    tagline: "Ein Open-Source-KI-Arbeitsplatz, gebaut für lokale Modelle.",
    product: "Produkt",
    openSource: "Open Source",
    legal: "Rechtliches",
    license: "Lizenz Apache 2.0",
    build: "Selbst bauen",
    contact: "Kontakt",
    fine: "© 2026 Mokun · Open Source unter Apache 2.0"
  }
};
