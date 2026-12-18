/** The runtime's own questions in Japanese (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_JA: AskProseTable = {
  "ask.mcp_connect.question":
    "{title} に接続しますか？\n\nアシスタントが {title}（{subtitle}）を使おうとしています。接続するとコネクタに追加され、{vendor} にサインインするためにブラウザが開きます。",
  "ask.mcp_connect.approve": "接続",
  "ask.mcp_connect.deny": "今はしない",
  "ask.memory_offer.question": "一般チャットのメモリをオンにしますか？",
  "ask.memory_offer.reason":
    "オンにすると、Mokun はプロジェクト外のチャットをまたいで、長く役立つ事実や好みを覚えられます。設定でいつでも変更できます。",
  "ask.memory_offer.approve": "オンにする",
  "ask.memory_offer.deny": "今はしない",
  "ask.mcp.from_server": "[MCP サーバ：{server}] {message}",
  "ask.mcp.needs_decision": "この MCP サーバは、続行する前に判断を必要としています。",
  "ask.mcp.required": "{title}（必須）",
  "ask.mcp.continue": "続行",
  "ask.mcp.decline": "拒否",
  "ask.mcp.yes": "はい",
  "ask.mcp.no": "いいえ",
  "ask.mcp.number": "数値",
  "ask.permission.write_outside":
    "`{tool}` がプロジェクトフォルダの外に書き込もうとしています（`{path}`）。確認が必要です。",
  "ask.permission.read_outside":
    "`{tool}` がプロジェクトフォルダの外を読み取ろうとしています（{paths}）。確認が必要です。",
  "ask.permission.read_credential":
    "`{tool}` が認証情報ファイルを読み取ろうとしています（{paths}）。内容がモデルに渡されます。確認が必要です。",
  "ask.permission.egress_signed_in":
    "`{tool}` がサインイン済みのブラウザ状態で {url} を開こうとしています。確認が必要です。",
  "ask.permission.egress_probe":
    "`{tool}` が Mokun 自身からサンドボックスの外で {url} に接続しようとしています。確認が必要です。",
  "ask.permission.unsandboxed_code":
    "`{tool}` がこのマシン上でコードを実行しようとしていますが、OS のサンドボックスが有効でないため、実行を制限するものがありません。確認が必要です。",
  "ask.permission.save_project_document":
    "`{tool}` が「{name}」（{file}）をプロジェクトドキュメントとして保存しようとしています。コンテキスト内に保持され、このプロジェクトのすべてのチャットから見つけて開けます。以降、Mokun は読み取りのみで、変更はできません。確認が必要です。",
  "ask.permission.git_control_changed":
    "`{tool}` が git を実行しようとしていますが、リポジトリの git 制御ファイルが前回の承認以降に変更されています（{changes}）。フック、フィルター、設定内のコマンドは、お使いのマシン上でプログラムを実行します。確認が必要です。",
  "ask.permission.publish_git_push":
    "`{tool}` がブランチ {branch} を {remote} にプッシュしようとしています。このコンピュータの外に公開されるため、確認が必要です。",
  "ask.permission.publish_git_pr":
    "`{tool}` がホスティングサービスでプルリクエスト「{title}」を作成しようとしています。このコンピュータの外に公開されるため、確認が必要です。",
  "ask.permission.publish_mcp_write":
    "コネクタはこのツールの動作を示していません。送信、投稿、変更が行われる可能性があります。承認が必要です。",
  "ask.permission.publish_mcp_open_world":
    "コネクタによると、このツールはこのコンピュータの外で動作し、そこで送信、投稿、変更を行うことがあります。承認が必要です。",
  "ask.permission.publish_mcp_destructive":
    "コネクタによると、このツールはデータを削除または上書きできます。毎回承認が必要です。",
  "ask.permission.consent_config_write":
    "`{tool}` が `{path}` を変更しようとしています。このファイルは、Mokun が環境全体を使って実行するコマンドを設定します。承認するとファイルが書き込まれます。フックは Mokun のプロジェクトフック設定で承認するまで無効のままです。",
  "ask.permission.browser_control_grant":
    "このサイトで「常に」を選ぶと、エージェントは {host} でクリック、入力、スクリプトの実行もできるようになります。",
  "ask.permission.browser_chat_grant":
    "「許可」すると、このチャットの間は {hosts} で再確認しません。",
  "ask.permission.private_network":
    "ローカルネットワーク上のデバイス（{hosts}）にアクセス：{detail}",
  "ask.permission.leave_sandbox": "OS サンドボックスの外で実行：{detail}",
  "ask.permission.sandbox_widening_grant":
    "このプログラムの以前の実行は、サンドボックスが {what} を閉じているため失敗しました。許可すると、このプロジェクトで {what} だけが開き（以降のチャットでも有効）、サンドボックスは有効なままです。",
  "ask.permission.shell_file_access":
    "シェル経由のファイルアクセス（通常は workspace_read / workspace_search を使います）：{detail}",
  "ask.permission.untrusted_destination":
    "このサイトへのアクセスをこのチャットの間許可します。指定されたサイトではなく、これまでの結果にも含まれていません：{detail}",
  "ask.permission.untrusted_data_flow":
    "信頼できない内容があっても実行。この操作は Web／ツール結果のテキストを再利用します：{detail}",
  "ask.permission.untrusted_shell_host":
    "実行。このコマンドは {host} にアクセスします。このホストは Web／ツール結果にしか現れず、指定されたものではありません：{detail}",
  "ask.permission.untrusted_shell_download_run":
    "実行。このコマンドは Web／ツール結果からダウンロードしたファイルを実行します：{detail}",
  "ask.permission.untrusted_shell_install":
    "実行。このコマンドはパッケージをインストールします。このチャットには Web／ツール結果があり、そこで指定された可能性があります：{detail}",
  "ask.permission.untrusted_host_grant":
    "「はい」を選ぶと、このチャットで同じホストにアクセスする以降のコマンドにも適用されます。ダウンロードしたファイルの実行、パッケージのインストール、常設ファイルについては引き続き確認します。",
  "ask.permission.untrusted_reuse_grant":
    "「はい」を選ぶと、このチャットで{source}からこのファイルへ取り込む以降のテキストにも適用されます。",
  "ask.permission.untrusted_shell_reuse_grant":
    "「はい」を選ぶと、このチャットでサンドボックス内で同じ内容を再利用する以降のコマンドにも適用されます。ただし、ネットワークツールを起動せず、ダウンロードしたファイルを実行せず、指示や常設ファイルを指定しない場合に限ります。",
  "ask.permission.untrusted_upload":
    "信頼できない内容があってもファイルを送信。このチャットには Web／ツール結果があり、ページがそれを収集する可能性があります：{detail}",
  "ask.permission.untrusted_standing_instruction":
    "保存する。テキストは{source}から取り込まれており、今後のチャットを左右します：{detail}",
  "ask.permission.untrusted_write_instruction":
    "`{path}` を書き込む。テキストにコマンドが含まれ、{source}から取り込まれています",
  "ask.permission.untrusted_write_ci":
    "`{path}` を書き込む。このファイルはプッシュのたびに自動で実行され、テキストは{source}から取り込まれています",
  "ask.permission.untrusted_write_hook":
    "`{path}` を書き込む。このファイルはコミットやプッシュなどの Git 操作で自動実行され、テキストは{source}から取り込まれています",
  "ask.permission.untrusted_write_manifest":
    "`{path}` を書き込む。このファイル内のスクリプトはインストール時に自動実行され、テキストは{source}から取り込まれています",
  "ask.permission.untrusted_write_host":
    "`{path}` を書き込む。テキストは指定されていないサイト {host} を指しており、{source}から取り込まれています",
  "ask.permission.untrusted_write_publish":
    "公開する。テキストは{source}から取り込まれています：{detail}",
  "ask.permission.project_instructions": "このプロジェクトの常設指示を変更：{detail}",
  "ask.permission.project_instructions_replaces":
    "このプロジェクトの常設指示を変更（{count}文字を置き換え）：{detail}",
  "ask.permission.subjects_one": "{tool}：{path}",
  "ask.permission.subjects_many": "{tool}（{count}件）：\n{paths}",
  "ask.permission.subjects_more": "ほか{count}件",
  "ask.permission.subjects_recursive": "{detail}\nフォルダは中身ごと削除されます。",
  "ask.permission.git_commit_paths": "「{message}」をコミット：\n{paths}",
  "ask.permission.git_commit_all": "すべての変更をコミット：「{message}」",
  "ask.permission.git_commit_staged": "ステージ済みの変更をコミット：「{message}」",
  "ask.permission.git_push_branch": "{branch} を {remote} にプッシュ",
  "ask.permission.git_push_current": "現在のブランチを {remote} にプッシュ",
  "ask.permission.git_pr_create": "プルリクエストを作成：「{title}」",
  "ask.permission.move": "{from} を {to} に移動",
  "ask.permission.stdin_label": "シェルタスク {action} · {task} · {effects}",
  "ask.permission.appends_newline": "改行を追加",
  "ask.permission.no_newline": "改行なし",
  "ask.permission.closes_stdin": "{effect}、stdin を閉じる",
  "ask.permission.stdin_input": "{label}：{input}",
  "ask.permission.stdin_no_input": "{label}：入力なし",
  "ask.browser.unknown_action": "不明なブラウザ操作「{action}」",
  "ask.browser.no_action": "操作名のないブラウザ操作",
  "ask.browser.open": "{url} を開く",
  "ask.browser.open_no_url": "ページを開く（URL が指定されていません。呼び出しは失敗します）",
  "ask.browser.open_new_tab": "新しいタブで {url} を開く",
  "ask.browser.new_empty_tab": "新しい空のタブを開く",
  "ask.browser.click": "{target}をクリック",
  "ask.browser.click_no_target": "クリック（使用できる対象がありません。呼び出しは失敗します）",
  "ask.browser.click_right": "{target}を右クリック",
  "ask.browser.click_middle": "{target}を中クリック",
  "ask.browser.click_double": "{target}をダブルクリック",
  "ask.browser.click_triple": "{target}をトリプルクリック",
  "ask.browser.click_times": "{action}（{count} 回）",
  "ask.browser.click_holding": "{action}（{keys} を押しながら）",
  "ask.browser.hover": "{target}にカーソルを合わせる",
  "ask.browser.hover_no_target":
    "カーソルを合わせる（使用できる対象がありません。呼び出しは失敗します）",
  "ask.browser.drag": "{from}を{to}へドラッグ",
  "ask.browser.drag_no_target":
    "ドラッグ（開始位置と終了位置の対象が必要です。呼び出しは失敗します）",
  "ask.browser.set_value": "{target}を「{text}」に設定",
  "ask.browser.set_on": "{target}をオンにする",
  "ask.browser.set_off": "{target}をオフにする",
  "ask.browser.select_options": "{target}で{options}を選択",
  "ask.browser.set_value_none":
    "フィールドの値を設定（使用できるフィールドまたは値がありません。呼び出しは失敗します）",
  "ask.browser.find": "ページ上の要素を探す",
  "ask.browser.viewport": "ページの表示サイズを変更：{details}",
  "ask.browser.viewport_none":
    "ページの表示サイズを変更（変更内容が指定されていません。呼び出しは失敗します）",
  "ask.browser.batch": "ブラウザの {count} 個の手順を順に実行：\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none":
    "ブラウザの手順を実行（手順が指定されていません。呼び出しは失敗します）",
  "ask.browser.type_no_text": "入力（テキストが指定されていません。呼び出しは失敗します）",
  "ask.browser.type_into": "{target}に「{text}」と入力",
  "ask.browser.focused_field": "フォーカス中のフィールド",
  "ask.browser.unusable_target": "使用できない対象（呼び出しは失敗します）",
  "ask.browser.replacing": "{action}（既存の内容を置き換え）",
  "ask.browser.then_enter": "{action}、その後 Enter を押す",
  "ask.browser.press": "{key} を押す",
  "ask.browser.press_no_key": "キーを押す（指定されていません。呼び出しは失敗します）",
  "ask.browser.scroll_to": "{target}までスクロール",
  "ask.browser.scroll_screen": "1 画面分下にスクロール",
  "ask.browser.scroll_up": "{px} px 上にスクロール",
  "ask.browser.scroll_down": "{px} px 下にスクロール",
  "ask.browser.scroll_up_at": "{target}の位置で {px} px 上にスクロール",
  "ask.browser.scroll_down_at": "{target}の位置で {px} px 下にスクロール",
  "ask.browser.switch_tab": "タブ{tab}に切り替え",
  "ask.browser.close_tab": "タブ{tab}を閉じる",
  "ask.browser.switch_tab_none": "タブを切り替え（指定なし）",
  "ask.browser.close_tab_none": "タブを閉じる（指定なし）",
  "ask.browser.switch_tab_missing": "タブ「{ref}」に切り替え（存在しません）",
  "ask.browser.close_tab_missing": "タブ「{ref}」を閉じる（存在しません）",
  "ask.browser.tab_titled": "「{title}」（{location}）",
  "ask.browser.tab_untitled": "無題（{location}）",
  "ask.browser.back": "戻る",
  "ask.browser.forward": "進む",
  "ask.browser.reload": "ページを再読み込み",
  "ask.browser.close": "ブラウザを閉じる",
  "ask.browser.wait_for": "「{text}」を待つ",
  "ask.browser.wait_page": "ページを待つ",
  "ask.browser.read_page": "ページを読み取る",
  "ask.browser.record_start": "フロー「{workflow}」の記録を開始",
  "ask.browser.record_start_no_name":
    "フローの記録を開始（名前がありません。呼び出しは失敗します）",
  "ask.browser.record_stop": "記録したフローを保存",
  "ask.browser.run_workflow": "フロー「{workflow}」を実行",
  "ask.browser.run_workflow_no_name": "フローを実行（名前がありません。呼び出しは失敗します）",
  "ask.browser.run_workflow_steps":
    "フロー「{workflow}」を実行（{count} 個の手順を順に）：\n{steps}",
  "ask.browser.list_workflows": "保存済みフローを一覧表示",
  "ask.browser.screenshot": "スクリーンショットを撮る",
  "ask.browser.console": "ページのコンソールを読み取る",
  "ask.browser.network": "ページのネットワークリクエストを読み取る",
  "ask.browser.evaluate": "ページコードを実行：{code}",
  "ask.browser.evaluate_no_code": "ページコードを実行（式がありません。呼び出しは失敗します）",
  "ask.browser.tabs": "開いているタブを一覧表示",
  "ask.browser.dialog_accept": "ページのダイアログを承認：「{message}」",
  "ask.browser.dialog_accept_text": "ページのダイアログ「{message}」を承認し、「{text}」と回答",
  "ask.browser.dialog_dismiss": "ページのダイアログをキャンセル：「{message}」",
  "ask.browser.dialog_none":
    "ページのダイアログに応答（開いているものがありません。呼び出しは失敗します）",
  "ask.browser.dialog_no_answer":
    "ページのダイアログに応答（承認もキャンセルも指定されていません。呼び出しは失敗します）",
  "ask.browser.upload": "{files}をページにアップロード",
  "ask.browser.upload_into": "{files}を{target}にアップロード",
  "ask.browser.upload_no_files":
    "ファイルをアップロード（ファイルがありません。呼び出しは失敗します）",
  "ask.browser.downloads": "ダウンロード済みファイルを一覧表示",
  "ask.browser.pdf": "ページを PDF として保存",
  "ask.browser.on_page": "{action}\nページ：{location}",
  "ask.browser.no_page": "{action}\n（まだページが開かれていません）",
  "ask.target.element": "要素「{selector}」",
  "ask.target.role_named": "{role}「{name}」",
  "ask.target.role": "{role} 要素",
  "ask.target.text": "テキスト「{text}」",
  "ask.target.point": "座標（{x}, {y}）",
  "ask.target.nth": "{target}（{n} 番目の一致）",
  "ask.safety.secret_write": "注意：このコマンドは{reason}。",
  "ask.safety.secret_write_inside": "注意：このコマンドはプロジェクト内で{reason}。",
  "ask.safety.secret_write_outside": "注意：このコマンドはプロジェクトフォルダの外で{reason}。",
  "ask.safety.secret_exposure":
    "注意：このコマンドは{reason}。値がモデルのコンテキストに入ります。",
  "ask.safety.secret_exposure_inside":
    "注意：このコマンドはプロジェクト内で{reason}。値がモデルのコンテキストに入ります。",
  "ask.safety.secret_exposure_outside":
    "注意：このコマンドはプロジェクトフォルダの外で{reason}。値がモデルのコンテキストに入ります。",
  "ask.safety.destructive": "破壊的操作：{reason}。元に戻せません。",
  "ask.safety.destructive_inside": "破壊的操作：プロジェクト内での{reason}。元に戻せません。",
  "ask.safety.destructive_outside":
    "破壊的操作：プロジェクトフォルダの外での{reason}。元に戻せません。",
  "ask.safety_reason.rm_recursive_or_forced": "再帰的/強制的な削除",
  "ask.safety_reason.rm_recursive_forced": "再帰的な強制削除",
  "ask.safety_reason.raw_disk_write": "ディスクへの直接書き込み",
  "ask.safety_reason.filesystem_format": "ファイルシステムのフォーマット",
  "ask.safety_reason.unrecoverable_overwrite": "復元できない上書き",
  "ask.safety_reason.file_truncation": "ファイルの切り詰め",
  "ask.safety_reason.recursive_permission_change": "権限の再帰的な変更",
  "ask.safety_reason.discards_uncommitted": "未コミットの作業の破棄",
  "ask.safety_reason.deletes_untracked": "未追跡ファイルの削除",
  "ask.safety_reason.force_push": "リモート履歴を上書きする強制プッシュ",
  "ask.safety_reason.raw_device_write": "デバイスへの直接書き込み",
  "ask.safety_reason.no_preserve_root": "ルート保護の無効化",
  "ask.safety_reason.find_delete": "find -delete によるファイル削除",
  "ask.safety_reason.docker_volume_rm": "Docker ボリュームの削除（データ損失）",
  "ask.safety_reason.docker_system_prune": "Docker システムリソースの削除",
  "ask.safety_reason.docker_container_remove": "Docker コンテナの強制削除または強制終了",
  "ask.safety_reason.docker_compose_down_volumes": "ボリューム削除を含む compose down",
  "ask.safety_reason.kubectl_delete": "Kubernetes リソースの削除",
  "ask.safety_reason.sql_drop_table": "DROP TABLE によるテーブルデータの削除",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE によるテーブルデータの削除",
  "ask.safety_reason.sql_drop_database": "DROP DATABASE / SCHEMA によるデータベース全体の削除",
  "ask.safety_reason.helm_uninstall": "Helm リリースのアンインストール",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB による Redis データの消去",
  "ask.safety_reason.pipe_to_shell": "ダウンロードした内容のシェルへのパイプ",
  "ask.safety_reason.shell_substitution": "シェル置換によるダウンロード内容の実行",
  "ask.safety_reason.process_substitution": "プロセス置換によるダウンロード内容の実行",
  "ask.safety_reason.secret_into_file": "API キーやトークンのような値をファイルに書き込みます",
  "ask.safety_reason.dumps_env": "環境変数を出力します",
  "ask.safety_reason.prints_credential_var": "認証情報を含む環境変数を出力します",
  "ask.safety_reason.reads_credentials_file": "認証情報ファイルを読み取ります",
  "ask.safety_reason.reads_key_file": "鍵または証明書ファイルを読み取ります",
  "ask.safety_reason.reads_keychain": "macOS キーチェーンの認証情報を読み取ります",
  "ask.safety_reason.reads_defaults": "macOS の設定ファイル（plist）の機密情報を読み取ります",
  "ask.safety_reason.osascript":
    "キーチェーン、ダイアログ、ネットワークにアクセスできる osascript を使います",
  "ask.safety_reason.xattr_keychain": "キーチェーン領域の拡張属性を読み取ります",
  "ask.safety_reason.dscl": "ディレクトリサービスの認証情報を読み取ります",
  "ask.safety_reason.csrutil": "システム整合性の設定を調べます",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}、{rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    "スキル「{skill}」はフックを宣言しています：スキルが有効な間、Mokun がこのコンピュータで実行するシェルコマンドです。{containment}",
  "ask.skill_hook.containment.sandboxed":
    "これらはエージェントのシェルコマンドと同じサンドボックス内で実行されます：書き込めるのはそれらと同じ場所（プロジェクト、一時・ツールチェーンのキャッシュ、スキルの状態フォルダ）だけで、Mokun のパッケージのコピーには決して書き込めず、ネットワークアクセスと環境も同じです。",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "これらはエージェントのシェルコマンドと同じサンドボックス内で実行されます。Windows ではこのサンドボックス（srt-win）はセッションポリシーのみを適用します。コマンドごとの書き込み制限も、Mokun 自身のファイルのコマンドごとの非表示もありません。",
  "ask.skill_hook.containment.sandbox_off":
    "Mokun の設定でシェルサンドボックスがオフになっているため、エージェントのシェルコマンドと同様に、サンドボックスなしでユーザ権限で実行されます。",
  "ask.skill_hook.containment.no_sandbox_helper":
    "このコンピュータでは OS サンドボックスを利用できないため、エージェントのシェルコマンドと同様に、サンドボックスなしでユーザ権限で実行されます。",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "シェルサンドボックスが必須ですが、このコンピュータでは利用できないため、これらは実行されません（エージェントのシェルコマンドも同様です）。",
  "ask.skill_hook.package": "スキルパッケージ：{dir}",
  "ask.skill_hook.would_run":
    "実行されるもの（各コマンドは宣言どおり、プロジェクトフォルダを作業ディレクトリとして実行）：",
  "ask.skill_hook.hook": "フック {n}（{trigger}）：",
  "ask.skill_hook.trigger_matcher": "{event}、マッチャー {matcher}",
  "ask.skill_hook.trigger_tools": "{event}、マッチャー {matcher} → {tools}",
  "ask.skill_hook.every_tool": "すべてのツール",
  "ask.skill_hook.mcp_prefix": "MCP サーバ {server} の {prefix} で始まるツール",
  "ask.skill_hook.mcp_server": "MCP サーバ {server} のすべてのツール",
  "ask.skill_hook.placeholders":
    "Mokun はパスのプレースホルダー `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT`（許可したときに作られるこのパッケージの非公開コピー）、`$CLAUDE_PROJECT_DIR`（このプロジェクト）、`$CLAUDE_PLUGIN_DATA`（スキルの状態フォルダ）をそれぞれのパスに置き換えます。`$MOKUN_SKILL_ROOT` はコピーを指します。",
  "ask.skill_hook.placeholders_shown":
    "Mokun はコマンド内のこれらのパスのプレースホルダーを、表示されたパス（シェル用に引用符付き）に置き換えます。`$MOKUN_SKILL_ROOT` はコピーを指します：",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`、`$CLAUDE_PLUGIN_ROOT` → 許可したときに Mokun が作るこのパッケージの非公開コピー：{path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → このプロジェクト：{path}",
  "ask.skill_hook.placeholder_data": "- `$CLAUDE_PLUGIN_DATA` → スキルの状態フォルダ：{path}",
  "ask.skill_hook.never_header": "非対応（実行されません。短縮して表示）：\n{block}",
  "ask.skill_hook.never_more": "…ほか、実行されないもの {n} 件",
  "ask.skill_hook.approving":
    "承認で固定されるのはこのパッケージそのものであり、そのコマンドがパッケージの外で触れるものではありません。プロジェクト内で実行されるコマンドは、エージェントが変更できるコードを実行できます：git フックと git 設定（`core.hooksPath`、`core.fsmonitor`）、`make`、`npx`、テストランナー、リンターとその設定ファイル、プロジェクト内の任意のファイル、またはスキルの状態フォルダ。サンドボックス内では、そのコードはエージェント自身のシェルコマンド以上のことはできません。サンドボックスがない場合は、ユーザ権限で実行されます。このスキルとこれらのコマンドを信頼できる場合にのみ許可してください。",
  "ask.skill_hook.ask_again":
    "パッケージが変更されると再度確認します。拒否した場合、フックは無効のままで、Mokun は再起動後に再度確認します。",
  "ask.skill_hook.approve": "これらのフックを許可",
  "ask.skill_hook.deny": "実行しない",
  "ask.card.title_blocked": "この操作はブロックされています",
  "ask.card.title_outside_write": "プロジェクト外への書き込み",
  "ask.card.title_approval": "承認が必要",
  "ask.card.title_batch": "{count} 件の変更を適用しますか？",
  "ask.card.mode_why": "承認モード：編集前に確認",
  "ask.card.title_browser": "このブラウザ操作を許可しますか？",
  "ask.card.title_stdin": "シェルタスクへの入力を承認しますか？",
  "ask.card.title_command": "このコマンドを実行しますか？",
  "ask.card.title_dry_run": "シミュレーション：{tool} を実際に実行しますか？",
  "ask.card.dry_run_explain":
    "接続したアプリのツールです。何を変更するかは Mokun には分かりません。",
  "ask.card.sub_agent": "サブエージェント {name} · {detail}",
  "ask.card.sub_agent_only": "サブエージェント {name}",
  "ask.card.shell_stdin": "シェルタスク · stdin",
  "ask.card.browser": "ブラウザ",
  "ask.card.always": "常に許可",
  "ask.card.always_path": "{folder} 内のすべて",
  "ask.card.always_chat": "{label}：このチャットのみ",
  "ask.card.always_on": "{label} で常に許可",
  "ask.card.always_prefix": "{first} で始まるコマンド",
  "ask.card.always_prefix_more": "{first} で始まるコマンドとその他 {count} 件",
  "ask.card.always_mcp_tool": "このツール：{tool}",
  "ask.card.always_mode": "このチャットで編集を許可",
  "ask.card.help_path": "{folder} への書き込みを常に許可",
  "ask.card.help_chat":
    "このチャットでのみ {label} を許可します。何も保存されず、チャットとともに終了します。",
  "ask.card.help_on": "{label} で常に許可",
  "ask.card.help_browser":
    "{label} でのこのようなブラウザ操作を常に許可します。「設定 › 許可するコマンド › 権限ルール」で削除できます。",
  "ask.card.help_browser_control":
    "{label} でのクリック、文字入力、スクリプトを常に許可します。「設定 › 許可するコマンド › 権限ルール」で削除できます。",
  "ask.card.help_prefix": "常に許可：{commands}",
  "ask.card.help_mcp_tool": "この MCP ツールを常に許可",
  "ask.card.help_mode": "このチャットを「編集を許可」に切り替えます",
  "ask.field.yes": "はい",
  "ask.field.no": "いいえ",
  "ask.field.hidden": "非表示",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => `ほか ${a.count} 項目`
};
