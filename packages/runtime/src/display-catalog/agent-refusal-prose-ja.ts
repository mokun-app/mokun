import type { PhraseTemplate } from "./step-prose-en.js";
import type { AgentRefusalProseKey } from "./agent-refusal-prose-en.js";

/** The handle and rule refusals in the catalog language "ja". */
export const AGENT_REFUSAL_PROSE_JA: Readonly<Record<AgentRefusalProseKey, PhraseTemplate>> = {
  "handle.error.characters": "英数字、- と _ が使えます（{max} 文字まで、先頭は英数字）。",
  "handle.error.length": "英数字、- と _ が使えます（{max} 文字まで、先頭は英数字）。",
  "handle.error.reserved": "このハンドル名は組み込みのサブエージェントに予約されています。",
  "handle.error.taken":
    "別のオートメーションがこのハンドル名を使用しています。@{name} を試してください。",
  "grant.error.not_a_connection": "「{name}」はこのアプリの接続ではありません",
  "grant.error.tool_not_of": "「{tool}」は「{server}」のツールではありません",
  "grant.error.tool_not_listed": "「{tool}」は現在一覧にあるツールではありません",
  "grant.error.folder_needs_path": "フォルダにはパスが必要です",
  "grant.error.folder_is_home": "ホームフォルダ内のフォルダを指定してください",
  "grant.error.folder_not_absolute": "絶対パス、または ~/ で始まるパスを指定してください。",
  "grant.error.folder_too_broad":
    "このフォルダは範囲が広すぎます。サブフォルダを選んでください（ホームフォルダ、ドライブ、ボリュームそのものは指定できません）。",
  "grant.error.folder_system_folder":
    "システムフォルダや、認証情報・アプリのデータがあるフォルダ（~/.ssh、~/Library、Mokun の設定）は指定できません。",
  "grant.error.folder_outside_home":
    "フォルダはホームフォルダ内か、マウントされたボリューム（/Volumes、/mnt、/media、別のドライブ）にある必要があります。",
  "grant.error.folder_hidden_folder":
    "ホームフォルダ直下のドットで始まるフォルダ（~/.config）は指定できません。",
  "grant.error.not_a_website": "「{host}」は Web アドレスではありません",
  "grant.error.local_needs_port":
    "「{host}」はこのコンピュータです。{host}:5173 のようにポートを指定してください",
  "grant.error.shared_suffix":
    "「{host}」は配下のすべてのサイトを指します。サイトを 1 つ指定してください",
  "grant.error.not_public_site": "「{host}」は公開されている Web サイトではありません",
  "grant.error.command_empty": "コマンドのルールにはコマンドが必要です",
  "grant.error.command_not_plain":
    "「{command}」は単一のコマンドではありません。リダイレクトや入れ子のシェルを使わず、コマンドを 1 つずつ許可してください",
  "grant.error.command_not_rule": "「{command}」はコマンドのルールではありません",
  "grant.error.not_a_rule": "「{rule}」は権限ルールではありません",
  "grant.error.too_many_rules": "オートメーションに設定できるルールは {max} 件までです",
  "grant.error.rule_too_long": "ルールが長すぎます",
  "run.error.attachment_gone": "添付ファイルは利用できなくなりました。もう一度添付してください。",
  "run.error.script_attachments": "スクリプトのオートメーションには添付ファイルを付けられません。",
  "run.error.script_dry_run": "スクリプトのオートメーションはシミュレーションで確認できません。",
  "run.error.wrong_runtime":
    "オートメーションはコードプロジェクトではなく、Mokun のチャットで実行されます。",
  "trigger.error.folder_refused": "フォルダ {folder} は監視できません。{reason}",
  "trigger.error.folder_unwatchable": "Mokun はフォルダ {folder} を監視できません：{detail}",
  "trigger.error.watch_stopped": "Mokun はフォルダ {folder} の監視を停止しました。",
  "trigger.error.pull_request_unreachable":
    "Mokun は GitHub のプルリクエストを読み取れません：{detail}",
  "trigger.error.pull_request_no_project":
    "プルリクエストのトリガーは、コードプロジェクトでのみ動作します。"
};
