import type { CatalogCopy } from "./catalog-copy-types.js";

export const CATALOG_COPY_DE: CatalogCopy = {
  providers: {
    mokun: "Läuft auf diesem Computer · mit llama.cpp",
    lmstudio: "Modelle lokal mit LM Studio ausführen",
    ollama: "Modelle lokal mit Ollama ausführen",
    llamacpp: "Modelle lokal mit llama-server ausführen",
    openrouter: "Über 200 Modelle über eine einzige API nutzen",
    anthropic: "Claude-Modelle von Anthropic",
    openai: "GPT-5.6, o-Serie und mehr",
    azure: "Deployments von Azure OpenAI und Microsoft Foundry",
    gemini: "Gemini 3.x Pro und Flash",
    deepseek: "DeepSeek V4 und R1 mit Reasoning",
    mistral: "Mistral Large, Codestral und mehr",
    xai: "Grok-Modelle von xAI",
    groq: "Schnelle Inferenz für Open-Source-Modelle",
    together: "Open-Source-Modelle, schnell und günstig",
    fireworks: "Schnelle Inferenz für Fine-Tuning-Modelle",
    edenai: "Ein API-Schlüssel für Modelle vieler Anbieter, abgerechnet über Eden AI",
    cerebras: "Sehr schnelle Inferenz für Open-Weight-Modelle",
    sambanova: "Schnelle Inferenz für Open-Weight-Modelle",
    deepinfra: "Günstiges Hosting für Open-Weight-Modelle",
    novita: "Günstiges Hosting für Open-Weight-Modelle",
    nebius: "Open-Weight-Modelle auf der Nebius Token Factory",
    moonshot: "Kimi-Modelle direkt vom Anbieter",
    zai: "GLM-Modelle direkt vom Anbieter",
    dashscope: "Qwen-Modelle über DashScope",
    minimax: "MiniMax-Modelle direkt vom Anbieter",
    opencodego: "Open-Weight-Modelle fürs Programmieren im OpenCode-Go-Tarif",
    chatgpt: "Dein ChatGPT-Abo – einfach anmelden, ganz ohne API-Schlüssel",
    custom: "Beliebiger OpenAI-kompatibler Endpunkt"
  },
  connectors: {
    higgsfield: "Bild- und Videogenerierung",
    fal: "Bild- und Videomodelle",
    recraft: "Raster- und Vektorbilder generieren",
    bfl: "Bild- und Videogenerierung",
    ideogram: "Bilder generieren und bearbeiten",
    linear: "Issues, Projekte und Zyklen",
    notion: "Seiten und Datenbanken",
    atlassian: "Jira, Confluence und Bitbucket",
    stripe: "Kunden, Rechnungen und Zahlungen",
    square: "Zahlungen, Katalog und Bestellungen",
    canva: "Designs, Assets und Brand Kits",
    miro: "Boards und Zusammenarbeit",
    clickup: "Aufgaben, Dokumente und Spaces",
    todoist: "Aufgaben und Projekte",
    airtable: "Bases, Tabellen und Datensätze",
    paypal: "Handels- und Zahlungsdaten",
    monday: "Boards, Elemente und Updates",
    intercom: "Kundengespräche und Kontakte",
    webflow: "CMS-Einträge und Seitenstruktur",
    wix: "Websites und Geschäftsdaten",
    dropbox: "Dateien, Ordner und Freigaben",
    egnyte: "Unternehmensdateien und Suche",
    zapier: "Zaps und App-Aktionen",
    mixpanel: "Produktanalyse und Events",
    cloudinary: "Assets, Medien und Transformationen",
    calcom: "Buchungen und Verfügbarkeit",
    amplitude: "Diagramme, Dashboards und Experimente",
    sanity: "Inhalte, Schemas und Datensätze",
    contentful: "Einträge, Assets und Inhaltstypen",
    coda: "Dokumente, Seiten und Tabellen",
    trello: "Boards, Listen und Karten",
    basecamp: "Projekte, To-dos und Nachrichten",
    shortcut: "Stories, Epics und Iterationen",
    lucid: "Diagramme und Dokumente",
    typeform: "Formulare, Antworten und Kontakte",
    jotform: "Formulare und Antworten",
    attio: "CRM-Datensätze, Notizen und Aufgaben",
    pipedrive: "Deals, Kontakte und Aktivitäten",
    klaviyo: "Kampagnen, Flows und Profile",
    granola: "Meeting-Notizen und Transkripte",
    fireflies: "Meeting-Transkripte und Zusammenfassungen",
    ramp: "Ausgaben, Karten und Spesen",
    mercury: "Konten, Transaktionen und Karten",
    plaid: "Diagnose und Nutzung der Anbindung",
    make: "Szenarien und Automationen",
    pipedream: "Aktionen in Tausenden von Apps",
    gitlab: "Issues, Merge Requests und CI",
    sentry: "Fehler, Traces und Releases",
    neon: "Postgres-Projekte und Abfragen",
    supabase: "Projekte, Datenbank und Authentifizierung",
    prisma: "Postgres-Projekte und Abfragen",
    vercel: "Projekte, Deployments und Logs",
    netlify: "Websites, Deploys und Builds",
    railway: "Dienste, Deploys und Logs",
    cloudflare: "Workers, KV, D1 und Bindings",
    huggingface: "Hub-Modelle, Datensätze und Spaces",
    datadog: "Metriken, Logs und Monitore",
    buildkite: "Pipelines, Builds und Agents",
    posthog: "Produktanalyse, Flags und Insights",
    grafana: "Metriken, Logs, Dashboards und Alarme",
    newrelic: "Observability-Daten und Alarme",
    honeycomb: "Traces, Abfragen und SLOs",
    incidentio: "Vorfälle, Alarme und Bereitschaftsdienst",
    launchdarkly: "Feature-Flags und Experimente",
    postman: "Collections, APIs und Workspaces",
    aws: "AWS-APIs, Dokumentation und Ressourcen",
    digitalocean: "Apps und Deployments auf der App Platform",
    pulumi: "Stacks, Ressourcen und Deployments",
    planetscale: "Datenbanken, Branches und Abfragen",
    clickhouse: "ClickHouse-Cloud-Dienste und Abfragen",
    motherduck: "DuckDB-Datenbanken und SQL",
    hex: "Projekte und Datenabfragen",
    exa: "Web- und Codesuche",
    tavily: "Websuche, Extraktion und Crawling",
    firecrawl: "Websuche, Scraping und Crawling",
    apify: "Actors, Web-Scraping und Datensätze",
    mapbox: "Karten, Geocodierung und Routen"
  },
  commands: {
    compact: { label: "Komprimieren", detail: "Älteren Kontext jetzt zusammenfassen" },
    goal: { label: "Ziel", detail: "Nicht nachfragen, bis die Aufgabe erledigt ist" },
    clear: { label: "Neuer Chat", detail: "Neuen Chat beginnen; dieser bleibt in der Liste" },
    resume: { label: "Fortsetzen", detail: "Einen früheren Chat finden und weitermachen" },
    model: { label: "Modell", detail: "Modell wählen und wie viel es nachdenkt" },
    context: { label: "Kontext", detail: "Was das Kontextfenster füllt, verbrauchte Token" },
    memory: { label: "Erinnerungen", detail: "Sehen und ändern, was Mokun sich merkt" },
    agents: { label: "Agenten", detail: "Agenten und Automationen sehen, anlegen, ändern" },
    hooks: { label: "Hooks", detail: "Sehen, erlauben und schalten, was hier von selbst läuft" },
    mcp: { label: "Konnektoren", detail: "MCP-Konnektoren sehen, hinzufügen und schalten" },
    skills: { label: "Skills", detail: "Skills und Plugins sehen, hinzufügen und schalten" },
    permissions: {
      label: "Berechtigungen",
      detail: "Was ohne Nachfrage läuft, Regeln und Sandbox"
    },
    dashboard: { label: "Dashboard", detail: "KPIs, Rankings, Geschäfts- oder Betriebsdaten" },
    planner: {
      label: "Planer",
      detail: "Reisen, Zeitpläne, Routen, Programme und Entscheidungspläne"
    },
    tracker: {
      label: "Tracker",
      detail: "Fitness, Gewohnheiten, Gesundheit, Fortschritt, Notizen und Routinen"
    },
    whiteboard: {
      label: "Whiteboard",
      detail: "Rahmen, die du ziehst, skalierst und kommentierst"
    },
    widget: {
      label: "Inline-Widget",
      detail: "Kompakte native Tabelle, Karten, Checkliste, Kennzahlen oder Zeitleiste"
    },
    table: {
      label: "Tabelle",
      detail: "Schneller strukturierter Vergleich oder extrahierte Tabelle im Chat"
    },
    artifact: {
      label: "HTML-Datei",
      detail: "Allgemeine eigenständige App, Seite, Prototyp oder Dokument"
    },
    research: {
      label: "Recherche",
      detail: "Aktuelle Quellen sammeln und Ergebnisse zusammenführen"
    },
    report: {
      label: "Bericht",
      detail: "Gestaltete Berichtsseite aus Quellen oder deinen eigenen Inhalten"
    },
    compare: { label: "Vergleichen", detail: "Kriterien, Abwägungen und Empfehlung" },
    summarize: {
      label: "Zusammenfassen",
      detail: "Kontext zu Entscheidungen und nächsten Schritten verdichten"
    },
    review: { label: "Review", detail: "Gewichtete Befunde und ein Urteil zur Änderung" },
    debug: { label: "Debuggen", detail: "Reproduzieren, Belege prüfen, Ursache beheben" },
    fix: { label: "Beheben", detail: "Gezielte Reparatur mit Überprüfung" },
    test: { label: "Testen", detail: "Gezielte Verhaltenstests hinzufügen oder ausführen" },
    verify: { label: "Prüfen", detail: "Die Umsetzung von Anfang bis Ende prüfen" },
    refactor: { label: "Refactoring", detail: "Struktur verbessern, ohne das Verhalten zu ändern" },
    explain: { label: "Erklären", detail: "Fundierte Erklärung von Code, Dateien oder Konzepten" },
    security: {
      label: "Sicherheit",
      detail: "Injection, Berechtigungen, Secrets, Anmeldung und Datenlecks prüfen"
    },
    commit: {
      label: "Committen",
      detail: "Änderungen in saubere Commits aufteilen und committen"
    },
    init: {
      label: "Projekt einrichten",
      detail: "AGENTS.md für dieses Projekt schreiben oder aktualisieren"
    },
    plan: { label: "Planen", detail: "Annahmen, Schritte, Risiken und Prüfung" },
    prototype: { label: "Prototyp", detail: "Nutzbarer Interaktionsprototyp oder Design-Demo" },
    handoff: {
      label: "Später weitermachen",
      detail: "Fortsetzungszusammenfassung mit Dateien, Stand und nächsten Schritten"
    }
  },
  sharedChatSummary:
    "Ein allgemeiner Chat-Bereich für Fragen, Dateien und kleine Aufgaben zwischendurch."
};
