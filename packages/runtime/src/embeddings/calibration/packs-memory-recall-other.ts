/**
 * A German and a Japanese invented workspace for the memory-recall pack
 * (`packs-memory-recall.ts`): a web shop and a note-taking mobile app. The
 * Japanese one is matched by the substring lane, not by FTS.
 */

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

export const HOSHIYOMI: PackWorkspace = {
  hash: "ws-hoshiyomi",
  memories: [
    m(
      "auth-old",
      "decision",
      0.5,
      280,
      "ログインはメールアドレスとパスワードの認証で行う。",
      "認証 ログイン"
    ),
    m(
      "auth",
      "decision",
      0.9,
      15,
      "ログインはパスキー認証に移行済みで、パスワード認証は廃止した。",
      "認証 ログイン"
    ),
    m(
      "push-old",
      "decision",
      0.5,
      300,
      "プッシュ通知は自前のサーバーからAPNsに直接送信する。",
      "通知 APNs"
    ),
    m(
      "push",
      "decision",
      0.9,
      20,
      "プッシュ通知はFirebase経由で送信し、自前の送信サーバーは停止した。",
      "通知 Firebase"
    ),
    m("build-old", "convention", 0.5, 290, "ビルドは開発者のMacで手動で実行する。", "ビルド"),
    m(
      "build",
      "convention",
      0.9,
      11,
      "ビルドはGitHub Actionsで自動実行し、手動ビルドは行わない。",
      "ビルド CI"
    ),
    m(
      "storage",
      "decision",
      0.7,
      230,
      "ユーザーのメモはSQLiteに保存し、端末外へ送る前にAES-256で暗号化する。",
      "メモ 暗号化"
    ),
    m(
      "instruments",
      "context",
      0.9,
      4,
      "メモリ使用量の計測結果はXcodeのInstrumentsで確認し、毎週の会議で共有する。",
      "計測 会議"
    ),
    m(
      "sync",
      "decision",
      0.6,
      260,
      "同期は5分ごとに差分だけを送信し、競合した場合は端末側の変更を優先する。",
      "同期 競合"
    ),
    m(
      "schedule-conflict",
      "context",
      0.9,
      3,
      "会議の日程が競合した場合は、プロダクトオーナーが優先順位を決める。",
      "会議 日程"
    ),
    m(
      "pricing",
      "fact",
      0.6,
      340,
      "月額プランは480円、年額プランは4800円で、価格は設定ファイルpricing.jsonにまとめている。",
      "課金 料金"
    ),
    m(
      "pricing-figma",
      "context",
      0.9,
      7,
      "料金表のスクリーンショットはデザインチームのFigmaに置いている。",
      "デザイン"
    ),
    m(
      "assets",
      "convention",
      0.7,
      180,
      "画像アセットはPDFのベクターで登録し、PNGの書き出しは行わない。",
      "画像 アセット"
    ),
    m(
      "asset-naming",
      "convention",
      0.9,
      9,
      "アセットカタログの命名規則は、機能名とアイコン名をハイフンでつなぐ。",
      "命名 アセット"
    ),
    m(
      "crash",
      "decision",
      0.6,
      210,
      "クラッシュレポートはCrashlyticsで集め、重大なものは当日中にチケット化する。",
      "クラッシュ レポート"
    ),
    m(
      "slides",
      "context",
      0.9,
      6,
      "レポート用のスライドはチームのドライブに置き、毎月末に更新する。",
      "スライド"
    ),
    m(
      "naming",
      "convention",
      0.8,
      55,
      "Swiftの型名は大文字で始め、プロトコル名は能力を表す形容詞か名詞にする。",
      "Swift 命名"
    ),
    m(
      "tests",
      "convention",
      0.9,
      30,
      "ユニットテストはXCTestで書き、ネットワーク通信はモックに差し替える。",
      "テスト XCTest"
    ),
    m(
      "logging",
      "convention",
      0.8,
      85,
      "ログはOSLogで出力し、個人情報は絶対にログへ書かない。",
      "ログ 個人情報"
    ),
    m(
      "release",
      "decision",
      0.9,
      40,
      "リリースは毎月第一水曜日に行い、前日にTestFlightで最終確認をする。",
      "リリース TestFlight"
    ),
    m(
      "min-os",
      "fact",
      1.0,
      9,
      "対応OSはiOS 17以降とし、それより古い端末は対象外にする。",
      "iOS 対応"
    ),
    m(
      "viewmodel",
      "project-structure",
      0.7,
      125,
      "画面ごとにViewとViewModelを分け、ViewModelはFeaturesフォルダに置く。",
      "ViewModel 構成"
    ),
    m(
      "a11y",
      "convention",
      0.8,
      70,
      "すべてのボタンにアクセシビリティラベルを付け、動的な文字サイズに対応する。",
      "アクセシビリティ"
    ),
    m(
      "server-backup",
      "decision",
      0.8,
      95,
      "サーバーのデータベースは毎晩バックアップし、30日間保存する。",
      "バックアップ サーバー"
    )
  ],
  queries: [
    q("ログインの認証方式は何ですか", ["auth"], "pair"),
    q("プッシュ通知はどこから送信しますか", ["push"], "pair"),
    q("ビルドはどのように実行しますか", ["build"], "pair", true),
    q("メモはどこに保存しますか", ["storage"], "stale"),
    q("同期の競合はどう解決しますか", ["sync"], "stale"),
    q("月額プランの料金はいくらですか", ["pricing"], "stale"),
    q("画像アセットの形式は何ですか", ["assets"], "stale", true),
    q("クラッシュレポートはどこで集めますか", ["crash"], "stale", true),
    q("Swiftの型名の付け方は", ["naming"], "plain"),
    q("ユニットテストには何を使いますか", ["tests"], "plain"),
    q("ログに個人情報を書いてもよいですか", ["logging"], "plain"),
    q("リリースはいつ行いますか", ["release"], "plain"),
    q("対応しているiOSの最小バージョンは", ["min-os"], "plain"),
    q("ViewModelはどこに置きますか", ["viewmodel"], "plain"),
    q("アクセシビリティで気をつけることは", ["a11y"], "plain", true),
    q("バックアップは何日間保存しますか", ["server-backup"], "plain", true)
  ]
};
