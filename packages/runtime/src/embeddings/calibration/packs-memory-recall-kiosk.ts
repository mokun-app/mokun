/** The invented web shop workspace (German) of the memory-recall pack (`packs-memory-recall.ts`). Every project, host and number is fictional. */

import { m, q, type PackWorkspace } from "./packs-memory-recall-types.js";

export const KIOSK: PackWorkspace = {
  hash: "ws-kiosk",
  memories: [
    m(
      "zahlung-alt",
      "decision",
      0.5,
      280,
      "Zahlungen laufen über den Anbieter Paylane mit dem alten SOAP-Client.",
      "zahlung paylane"
    ),
    m(
      "zahlung",
      "decision",
      0.9,
      16,
      "Zahlungen laufen über Stripe; der Paylane-Client wurde entfernt.",
      "zahlung stripe"
    ),
    m(
      "cache-alt",
      "fact",
      0.5,
      300,
      "Als Cache dient Memcached auf dem Server web-02.",
      "cache memcached"
    ),
    m(
      "cache",
      "fact",
      0.9,
      21,
      "Als Cache dient Redis; Memcached wurde abgeschaltet.",
      "cache redis"
    ),
    m(
      "deploy-alt",
      "decision",
      0.5,
      310,
      "Deployments erfolgen per FTP auf den Produktionsserver.",
      "deploy ftp"
    ),
    m(
      "deploy",
      "decision",
      0.9,
      12,
      "Deployments laufen über die GitLab-Pipeline als Container; FTP ist abgeschafft.",
      "deploy gitlab"
    ),
    m(
      "versand",
      "fact",
      0.7,
      220,
      "Der Versand ist ab 60 Euro Bestellwert kostenlos, darunter berechnen wir 4,90 Euro pauschal.",
      "versand kosten"
    ),
    m(
      "staging-bestellwert",
      "context",
      0.9,
      4,
      "Der Bestellwert der Testbestellungen wird im Staging auf null gesetzt, damit keine Mails rausgehen.",
      "staging test"
    ),
    m(
      "rueckgabe",
      "decision",
      0.6,
      260,
      "Rücksendungen sind 30 Tage nach Lieferung möglich; die Erstattung erfolgt über dasselbe Zahlungsmittel.",
      "rücksendung erstattung"
    ),
    m(
      "staging-lieferung",
      "context",
      0.9,
      3,
      "Die Lieferung der Staging-Daten dauert lange; die Rücksendung der Testmails ist deaktiviert.",
      "staging mails"
    ),
    m(
      "steuer",
      "fact",
      0.6,
      350,
      "Der Mehrwertsteuersatz beträgt 19 Prozent, für Bücher und Lebensmittel 7 Prozent; die Sätze stehen in config/tax.yaml.",
      "steuer mehrwertsteuer"
    ),
    m(
      "buchempfehlung",
      "context",
      0.9,
      8,
      "Bücher zur Architektur liegen im Wiki; neue Mitarbeitende lesen das Buch zu Domain-Driven Design zuerst.",
      "wiki onboarding"
    ),
    m(
      "bilder",
      "convention",
      0.7,
      170,
      "Produktbilder werden als WebP mit maximal 1200 Pixel Breite abgelegt; Originale bleiben im Bucket shop-originals.",
      "bilder webp"
    ),
    m(
      "commit-format",
      "convention",
      0.9,
      6,
      "Das Format der Commit-Nachrichten ist festgelegt; Bilder in Pull Requests werden als PNG angehängt.",
      "git commit"
    ),
    m(
      "suche",
      "decision",
      0.6,
      200,
      "Die Produktsuche nutzt Meilisearch; der Index wird nachts um 03:00 Uhr komplett neu aufgebaut.",
      "suche meilisearch index"
    ),
    m(
      "log-suche",
      "context",
      0.9,
      5,
      "Die Suche nach Fehlern im Log geht schneller mit der Run-ID; nachts läuft die Datensicherung.",
      "log datensicherung"
    ),
    m(
      "namen",
      "convention",
      0.8,
      50,
      "Controller heißen nach der Ressource im Singular und enden auf Controller, zum Beispiel OrderController.",
      "controller namen"
    ),
    m(
      "tests",
      "convention",
      0.9,
      28,
      "Tests laufen mit PHPUnit; Datenbanktests verwenden die SQLite-Datei in tests/var.",
      "tests phpunit"
    ),
    m(
      "mails",
      "fact",
      0.7,
      95,
      "Transaktionsmails werden über Postmark versendet; Vorlagen liegen in templates/mail.",
      "mails postmark"
    ),
    m(
      "sprache",
      "preference",
      1.0,
      40,
      "Kommentare und Commit-Nachrichten schreiben wir auf Englisch, Oberflächentexte auf Deutsch.",
      "sprache"
    ),
    m(
      "backup",
      "decision",
      0.8,
      65,
      "Die Datenbank wird stündlich gesichert, Sicherungen bleiben sieben Tage erhalten.",
      "backup datenbank"
    ),
    m(
      "feature-flags",
      "convention",
      0.8,
      33,
      "Neue Funktionen werden hinter Feature-Flags in config/flags.yaml ausgeliefert und erst nach einer Woche entfernt.",
      "flags release"
    ),
    m(
      "logging",
      "convention",
      0.7,
      110,
      "Logs gehen als JSON an stdout; personenbezogene Daten dürfen nie im Log landen.",
      "logging datenschutz"
    ),
    m(
      "php",
      "fact",
      1.0,
      8,
      "Das Projekt läuft auf PHP 8.3; ältere Syntax wird im Review abgelehnt.",
      "php version"
    )
  ],
  queries: [
    q("über welchen Anbieter laufen die Zahlungen", ["zahlung"], "pair"),
    q("welcher Cache wird verwendet", ["cache"], "pair"),
    q("wie wird deployt", ["deploy"], "pair", true),
    q("ab welchem Bestellwert ist der Versand kostenlos", ["versand"], "stale"),
    q("wie lange kann ein Kunde Ware zurücksenden", ["rueckgabe"], "stale"),
    q("welcher Mehrwertsteuersatz gilt für Bücher", ["steuer"], "stale"),
    q("in welchem Format werden Produktbilder gespeichert", ["bilder"], "stale", true),
    q("wann wird der Suchindex neu aufgebaut", ["suche"], "stale", true),
    q("wie heißen Controller", ["namen"], "plain"),
    q("womit laufen die Tests", ["tests"], "plain"),
    q("wo liegen die Mailvorlagen", ["mails"], "plain"),
    q("in welcher Sprache schreiben wir Commit-Nachrichten", ["sprache"], "plain"),
    q("wie oft wird die Datenbank gesichert", ["backup"], "plain"),
    q("wie werden neue Funktionen ausgeliefert", ["feature-flags"], "plain"),
    q("dürfen personenbezogene Daten im Log stehen", ["logging"], "plain", true),
    q("welche PHP-Version nutzen wir", ["php"], "plain", true)
  ]
};
