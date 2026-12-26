/**
 * The invented note-taking mobile app workspace (Japanese) of the memory-recall pack
 * (`packs-memory-recall.ts`), matched by the substring lane, not by FTS. Every
 * project, host and number is fictional.
 */

import { m, q, type PackWorkspace } from "./packs-memory-recall-types.js";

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
