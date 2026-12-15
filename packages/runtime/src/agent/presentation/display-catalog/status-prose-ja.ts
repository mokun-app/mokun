/** Status prose in Japanese (display catalog). */

import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_JA: StatusProseTable = {
  "error.notice": "{title}：{detail}",
  "error.stopped_by_user": "ユーザが停止しました",
  "error.title.out_of_credits": "クレジット不足",
  "error.title.rate_limited": "リクエストが多すぎます",
  "error.title.provider_unavailable": "プロバイダを利用できません",
  "error.title.provider_rejected": "プロバイダがリクエストを拒否しました",
  "error.title.circuit_open": "プロバイダを一時停止中",
  "error.title.invalid_layout": "無効なリクエストを Mokun が止めました",
  "error.title.model_output_rejected": "回答が拒否されました",
  "error.title.cancelled": "リクエストがキャンセルされました",
  "error.title.malformed_sse": "回答が壊れた状態で届きました",
  "error.title.stream_stalled": "回答が届かなくなりました",
  "error.title.provider_crashed": "モデルが予期せず停止しました",
  "error.title.model_unloaded": "モデルがアンロードされています",
  "error.title.context_window_too_small": "モデルのコンテキストが小さすぎます",
  "error.title.deployment_not_found": "Azure のデプロイが見つかりません",
  "error.title.model_not_found": "モデルを利用できません",
  "error.title.chatgpt_signin": "ChatGPT へのサインインが必要です",
  "error.title.chatgpt_usage_limit": "ChatGPT の利用上限に達しました",
  "error.title.provider_unselected": "モデルがまだ設定されていません",
  "error.title.timeout": "回答に時間がかかりすぎています",
  "error.title.auth_failed": "プロバイダの認証に失敗しました",
  "error.title.unreachable": "プロバイダに接続できません",
  "error.title.request_failed": "リクエストに失敗しました",
  "error.title.request_preparation": "リクエストを準備できませんでした",
  "error.detail.out_of_credits":
    "選択したプロバイダのトークン残高がありません。アカウントにチャージしてから続けてください。",
  "error.detail.rate_limited":
    "プロバイダが一時的にリクエストを制限しています。少し待ってから続けてください。",
  "error.detail.server_error":
    "プロバイダでサーバエラーが発生しました。しばらくしてからもう一度お試しください。",
  "error.detail.http_rejected": "プロバイダがリクエストを拒否しました（HTTP {status}）。{reason}",
  "error.detail.rejected_before_start": "生成の開始前にプロバイダがこのリクエストを拒否しました。",
  "error.detail.circuit_open":
    "プロバイダが繰り返し失敗したため、Mokun はリクエストを一時停止しました。",
  "error.detail.invalid_layout":
    "プロバイダの規約に反するリクエストを送信する前に Mokun は停止しました。",
  "error.detail.model_output_rejected":
    "プロバイダがモデルの出力を無効として拒否しました：{reason} 続けると再試行します。",
  "error.detail.no_detail": "詳細は示されていません。",
  "error.detail.cancelled": "プロバイダへのリクエストは完了前にキャンセルされました。",
  "error.detail.malformed_sse":
    "Mokun が読み取れないデータがプロバイダから送られました。続けると再試行します。",
  "error.detail.stream_stalled": "プロバイダが回答の途中で送信を止めました。続けると再試行します。",
  "error.detail.provider_crashed":
    "リクエスト中に、モデルを提供しているプログラムが停止しました。再起動してから続けてください。",
  "error.detail.model_unloaded":
    "プロバイダで選択したモデルを読み込んでから、もう一度お試しください。",
  "error.detail.context_window_too_small":
    "このモデルはコンテキスト {window} トークンで読み込まれていますが、Mokun のチャットには少なくとも {needed} トークンが必要です。コンテキストを大きくして読み込み直す（LM Studio: Context Length）か、別のモデルを選んでください。",
  "error.detail.deployment_not_found":
    "モデル ID にはカタログのモデル名ではなく、Azure のデプロイ名を使ってください（プロバイダ → Azure → デプロイ）。",
  "error.detail.model_not_found":
    "プロバイダは選択したモデルを提供していません。名前が変わったか提供終了の可能性があります。モデル選択で別のモデルを選び、もう一度送信してください。",
  "error.detail.chatgpt_signin":
    "プロバイダを開いて ChatGPT を選び、「Continue with ChatGPT」を選択してから、もう一度送信してください。",
  "error.detail.chatgpt_usage_limit":
    "ChatGPT の設定の「使用状況」（chatgpt.com/settings/usage）で、ChatGPT のプランまたは Mokun に設定した上限を確認してから、もう一度送信してください。",
  "chatgpt.signin.signed_out":
    "ChatGPT にサインインしていません。プロバイダを開いて ChatGPT を選び、「Continue with ChatGPT」を選択してください。",
  "chatgpt.signin.needs_reauth":
    "ChatGPT のサインインの有効期限が切れました。プロバイダを開いて ChatGPT を選び、もう一度サインインしてください。",
  "chatgpt.signin.plan_usage_disabled":
    "このサインインでは ChatGPT プランの利用が有効になっていません。プロバイダを開いて ChatGPT を選び、もう一度サインインして許可してください。",
  "chatgpt.signin.client":
    "OpenAI が Mokun の ChatGPT 登録を拒否しました。サインアウトしてから、もう一度サインインしてください。",
  "chatgpt.signin.unavailable":
    "OpenAI のサインインサービスに接続できず、ChatGPT のセッションを更新できませんでした。しばらくしてからもう一度お試しください。",
  "chatgpt.signin.declined": "ブラウザでサインインが拒否されました。",
  "chatgpt.signin.not_finished": "サインインが完了しませんでした（{reason}）。",
  "chatgpt.signin.timed_out": "サインインがタイムアウトしました",
  "chatgpt.signin.cancelled": "サインインがキャンセルされました",
  "chatgpt.signin.no_client": "OpenAI がこの登録用のクライアントを発行しませんでした。",
  "chatgpt.signin.other_registration":
    "OpenAI が別の登録に対して応答しました。もう一度サインインしてください。",
  "chatgpt.signin.no_id_token": "OpenAI が ID トークンを返しませんでした。",
  "chatgpt.signin.other_account":
    "別の ChatGPT アカウントです。アカウントを切り替えるには、先にサインアウトしてください。",
  "chatgpt.signin.exchange_refused":
    "サインインが拒否されました（{detail}）。OpenAI がこのサインインのトークンを発行しませんでした。アカウントのプランまたはワークスペースで、他のアプリでの ChatGPT の利用が許可されていない可能性があります。",
  "chatgpt.signin.failed": "サインインに失敗しました：{detail}",
  "discard.steering_echo":
    "アシスタントが Mokun の制御テキストを繰り返しました。繰り返しなしで再試行します。",
  "discard.empty_response": "モデルが空の応答を返しました。Mokun が再試行します。",
  "discard.repetition_stopped":
    "同じ出力が繰り返されたため、Mokun は停止しました。指示を短くするか、モデルを切り替えてください。",
  "discard.repetition_retry": "Mokun が繰り返しの応答を止め、このターンを再試行します。",
  "discard.write_path":
    "Mokun が許可されていない書き込み先を応答の途中で止め、別の方法に切り替えます。",
  "discard.fabricated_result":
    "Mokun がターンを止めました。モデルがツールの結果を自分で書き始めたためです。",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "ツール呼び出しが不完全または不正でした。再試行します。"
      : `ツール呼び出しが不完全または不正でした（${a.tools}）。再試行します。`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "ツール呼び出しが不完全または不正でした。テキスト内のツール構文で再試行します。"
      : `ツール呼び出しが不完全または不正でした（${a.tools}）。テキスト内のツール構文で再試行します。`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "ツール呼び出しが不完全または不正でした。構造化されたツール出力で再試行します。"
      : `ツール呼び出しが不完全または不正でした（${a.tools}）。構造化されたツール出力で再試行します。`,
  "discard.cut_call": "{tool} の呼び出しが完了前に途切れ、実行されませんでした。再試行します。",
  "discard.write_limit_artifact":
    "ファイルの書き込みがトークン上限に達しました。ファイル用ツール経由で再試行します。",
  "discard.write_limit_data":
    "ファイルの書き込みがトークン上限に達しました。構造化データの経路で再試行します。",
  "discard.write_limit_replace":
    "ファイルの書き込みがトークン上限に達しました。既存のパスを読み取ってから置き換える方法で再試行します。",
  "discard.write_limit_chunked":
    "ファイルの書き込みがトークン上限に達しました。{tools} で分割して再試行します。",
  "discard.stopped_mid_stream": "応答の途中で停止しました。方法を修正して再試行します。",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "プロバイダがモデルの出力を無効として拒否しました。" : `プロバイダがツール呼び出し（${a.tools}）をモデルの無効な出力として拒否しました。`}${a.inband === undefined ? "再試行します。" : "テキスト内のツール構文で再試行します。"}`,
  "error.detail.provider_unselected": "回答を得るにはモデルを追加してください。",
  "error.detail.timeout": "プロバイダの応答に時間がかかりすぎました。続けると再試行します。",
  "error.detail.auth_failed":
    "Mokun がプロバイダにサインインできませんでした。設定 › プロバイダで API キーまたは接続を確認してください。",
  "error.detail.provider_keys_pending":
    "Mokun はキーチェーンからプロバイダのキーをまだ受け取っていません。Mokun にキーチェーンの使用を許可してから、もう一度送信してください。",
  "error.detail.unreachable":
    "Mokun は選択したプロバイダに接続できませんでした。インターネット接続、またはローカルサーバが起動しているかを確認してください。",
  "error.detail.unreachable_local":
    "{host} で待ち受けているものがありません。ローカルのモデルサーバが起動していません。起動してから続けてください。",
  "error.detail.unreachable_host":
    "Mokun は {host} に接続できませんでした。インターネット接続とプロバイダの状態を確認してから続けてください。",
  "error.detail.request_failed": "プロバイダへのリクエストに失敗しました。続けると再試行します。",
  "error.detail.request_preparation": "Mokun がリクエストを構築できませんでした：{reason}",
  "progress.filming_frame": "フレーム {index}/{count} を撮影中",
  "progress.encoding_gif_frame": "GIF フレーム {index}/{count} をエンコード中",
  "progress.encoding_video_frame": "動画フレーム {index}/{count} をエンコード中",
  "progress.encoding_mp4": "MP4 をエンコード中",
  "progress.check.typecheck": "型チェック中",
  "progress.check.eslint": "Lint を実行中",
  "progress.check.python_lint": "Python を Lint 中",
  "progress.check.node_syntax": "スクリプトの構文を確認中",
  "progress.check.audit": "依存関係を監査中",
  "progress.check.test": "テストを実行中",
  "progress.running_named": "{check} を実行中",
  "progress.running_check": "{check} チェックを実行中",
  "progress.scanning_code_quality": "コード品質をスキャン中",
  "progress.checking_project_runs": "プロジェクトが動作するか確認中",
  "progress.checking_script_integration": "スクリプトの統合を確認中",
  "progress.starting_browser": "ブラウザを起動中",
  "progress.loading_page": "{page} を読み込み中",
  "progress.running_checks_on": (a) => `${a.page} で ${a.count} 件のチェックを実行中`,
  "progress.taking_screenshot": "スクリーンショットを撮影中",
  "progress.reading_scanned_pages":
    "スキャンしたページ {range}/{total} を読み取り中（OCR）· {file}",
  "progress.transcribing": "{file} を文字起こし中",
  "progress.converting_for_transcription": "文字起こし用に {file} を変換中",
  "progress.transcribing_percent": "{file} を文字起こし中 · {percent}%",
  "progress.summarizing": "{host} を要約中",
  "progress.read_pages": "{done}/{total} ページを読み取り済み · {host}",
  "progress.rendering_in_browser": "{host} をブラウザで描画中",
  "progress.loading_host": "{host} を読み込み中",
  "progress.collecting_page": "ページ {index}/{count} を収集中 · {host}",
  "progress.crawling_page": "ページ {index}/最大 {max} をクロール中 · 深さ {depth} · {host}",
  "progress.planning_queries": "検索クエリを計画中",
  "progress.round_searching": (a) =>
    `ラウンド ${a.round} · 「${a.query}」を検索中${Number(a.more) > 0 ? ` ほか ${a.more} 件` : ""}`,
  "progress.round_reading": (a) =>
    `ラウンド ${a.round} · ${a.count} ページを読み取り中（${a.hosts}）`,
  "progress.round_coverage": (a) =>
    `ラウンド ${a.round} · カバー範囲を確認中（${a.count} 件の情報源を読み取り済み）`,
  "progress.round_reframing": "ラウンド {round} · テーマを捉え直し中：「{reframe}」",
  "progress.cross_checking": "{count} 件の情報源で主張を照合中",
  "resume.already_running": "生成はすでに実行中です。",
  "resume.nothing_to_continue": "再開できる中断された生成はありません。",
  "resume.load_model": "続行する前に、選択したモデルを読み込んでください。",
  "resume.pick_model": "続行する前に、モデル選択で別のモデルを選んでください。",
  "resume.pick_provider": "続行する前に、設定でプロバイダを選んでください。",
  "resume.fix_azure": "続行する前に、Azure のデプロイ名を修正してください。",
  "resume.invalid_request": "プロバイダがリクエストを無効として拒否しました。",
  "resume.fix_request": "続行する前に、プロバイダ/モデルへのリクエストを修正してください。",
  "advisory.inline": "{title}：{detail}",
  "advisory.kv_title":
    "KV キャッシュの再利用率は {percent}% のみです。毎ターン履歴が再プリフィルされています",
  "advisory.kv_detail":
    "llama-server では通常スロットが複数あることが原因です。KV キャッシュが `--parallel N` に分割され、連続するターンが別々のスロットに入ります。1 つの会話を `--parallel 1` で提供してください。モデルファイルがネットワークや外部ボリューム上にある場合は `--no-mmap` も追加してください。ネットワーク越しの重みのページングはプリフィルを停滞させます。",
  "advisory.envelope_title":
    "モデルのコンテキストが Mokun の設定に対して小さすぎます：提供されている {window} を {over} トークン超過（{prompt} + {completion}）",
  "advisory.envelope_detail":
    "新しいチャットを始めるか、コンテキストの大きいモデルを選ぶか、設定 › コンテキストの最大コンテキストトークンを下げてください。それまでは、ツールの各ターンがサーバの容量を超える領域を要求するため、リクエストがシフトまたは拒否され、KV キャッシュが破棄されます。",
  "advisory.overshoot_title":
    "モデルのコンテキストが Mokun の設定に対して小さすぎます：{prompt} トークンを想定、提供されているのは {window}",
  "advisory.overshoot_detail_lmstudio":
    "LM Studio のモデル読み込み設定でコンテキスト長を増やすか、設定 › コンテキストの最大コンテキストトークンを合わせて下げてください。コンテキストの大きいモデルでも解決できます。",
  "advisory.overshoot_detail_server":
    "コンテキストの大きいモデルを選ぶか、設定 › コンテキストの最大コンテキストトークンを提供される値まで下げるか、サーバのコンテキストサイズ（llama-server `--ctx-size`）を増やしてください。",
  "advisory.underuse_title":
    "提供されている {window} コンテキストトークンのうち {prompt} しか使われていません",
  "advisory.underuse_detail":
    "設定 → 最大コンテキストトークンを増やすと、圧縮までに会話を長く続けられます。圧縮は情報を失うため、使われないウインドウは無駄な余裕です。",
  "advisory.spec_title": "{model} は投機的デコードに対応しています（現在オフ）",
  "advisory.identity_title": "要求したモデル {model} はサーバから報告されていません",
  "advisory.identity_detail":
    "アクティブな {source} モデルは {observed} のみです。Mokun はこれらの ID を別名とはみなしません。カタログ固有の動作に頼る前に、報告されたモデル ID を選ぶか、明示的なモデル参照を追加してください。",
  "advisory.degraded_title": "{model} はこのエンドポイントで機能制限付きで動作しています",
  "advisory.degraded_detail":
    "{reasons}。Mokun はそれなしでも動作しますが、ツールの強制や推論が弱くなる可能性があります。プロバイダ/ルートの設定を確認するか、対応するルートを選んでください。",
  "harness.rolled_back": "ハーネス が作業をロールバックしました（{subject}）：{cause}",
  "harness.relaxed_guard": "ハーネス が {subject} に対する繰り返しのガード（{guard}）を緩めました",
  "harness.demoted_block": "ハーネス が検証できないブロックを格下げしました（{guard}）",
  "error.detail.model_not_in_list":
    "「{model}」は {provider} の現在のモデル一覧にありません。モデル選択で別のモデルを選び、もう一度送信してください。",
  "plan.refused.decision": "「承認」か「変更を依頼」を選んでください。",
  "plan.refused.not_plan_mode": "このチャットはもうプランモードではありません。",
  "plan.refused.generating": "現在の回答が終わるまでお待ちください。",
  "plan.refused.no_plan": "承認待ちのプランはありません。",
  "plan.refused.stale": "より新しいプランに置き換えられました。",
  "plan.refused.feedback_required": "先に変更してほしい内容を入力してください。",
  "plan.refused.not_sent": "プランへの回答を送信できませんでした。もう一度お試しください。",
  "plan.refused.answered": "このプランにはすでに回答済みです。",
  "import.error.unreadable": "選択したファイルを読み取れませんでした。",
  "import.error.unrecognized": "この書き出しは Mokun では読み込めません。",
  "import.error.download_list":
    "このファイルにチャットは含まれず、Claude のダウンロードリンクだけが入っています。Claude にサインインしているブラウザでリンクを開き、ダウンロードした ZIP ファイルをここで選択してください。リンクは 24 時間有効です。",
  "design.error.project_not_found": "このデザインが見つかりません。",
  "design.error.no_pages": "このデザインにはまだページがありません。",
  "design.error.invalid_params": "リクエストの内容が不足しています。",
  "design.error.unknown_design_system": "このデザインシステムは存在しません。",
  "design.error.unavailable": "現在は利用できません。",
  "design.error.choose_code_folder": "コードのフォルダを選んでください。",
  "design.error.code_folder_missing": "選択したコードのフォルダが存在しません。",
  "design.error.code_folder_not_a_folder": "選択したコードのフォルダはフォルダではありません。",
  "design.error.code_folder_reserved":
    "このフォルダには Mokun 自身のデータがあります。ご自身のコードのフォルダを選んでください。",
  "design.error.render_failed": "プレビューを生成できませんでした。",
  "design.error.stale":
    "このページは開いた後に変更されました。再読み込みしてもう一度お試しください。",
  "design.error.page_not_found": "このページが見つかりません。",
  "design.error.presentation_not_opened":
    "プレゼンテーションをデザインで開けませんでした：{detail}",
  "design.error.page_busy": "アシスタントがこのページの作業を終えるまでお待ちください。",
  "design.error.nothing_to_undo": "このページで元に戻せる操作はありません。",
  "design.error.nothing_to_redo": "このページでやり直せる操作はありません。",
  "design.error.version_unavailable": "そのバージョンは利用できなくなりました。",
  "design.error.not_a_copy": "このページは他のページのコピーではありません。",
  "design.error.source_gone": "このページのコピー元のページはなくなりました。",
  "design.error.save_failed": "変更を保存できませんでした。",
  "design.error.duplicate_failed": "デザインをコピーできませんでした。",
  "design.error.name_required": "名前を入力してください。",
  "design.error.edit_no_text": "変更したいテキストを含む要素を選んでください。",
  "design.error.edit_not_styleable": "この要素はここではスタイルを変更できません。",
  "design.error.edit_property_refused": "編集モードでは「{property}」を変更できません。",
  "design.error.edit_value_refused": "「{value}」は編集モードで書き込める値ではありません。",
  "design.error.edit_not_a_token": "「{name}」はデザイントークンではありません。",
  "design.error.edit_tweak_unknown": "「{id}」はこのページの調整項目ではありません。",
  "design.error.edit_tweak_value": "この値は調整項目「{id}」には使えません。",
  "design.error.edit_text_split":
    "このテキストはページが生成したか、マークアップで分割されています。Mokun に変更を依頼してください。",
  "design.error.edit_text_changed":
    "選択した後にこのテキストが変更されました。もう一度要素を選んでください。",
  "design.error.edit_text_ambiguous":
    "このテキストはページ内に {count} 回あります。変更したい箇所を Mokun に伝えてください。",
  "design.error.system_folder_required":
    "デザインシステムは artifacts/ 内の専用フォルダに置いてください。",
  "design.error.add_system_failed": "デザインシステムを追加できませんでした。",
  "design.error.import_failed": "デザインシステムを読み込めませんでした：{detail}",
  "design.error.import_source_missing": "選択した項目はもう存在しません。",
  "design.error.import_unsupported":
    "フォルダ、.zip アーカイブ、Markdown ファイル、Figma の .fig ファイル、または PowerPoint テンプレート（.pptx、.potx）を選んでください。",
  "design.error.import_too_many_files": "フォルダ内のファイルが {count} 個を超えています。",
  "design.error.folder_too_large": "フォルダがサイズ上限を超えています。",
  "design.error.archive_too_large": "アーカイブがサイズ上限を超えています。",
  "design.error.file_too_large": "{file} がサイズ上限を超えています。",
  "design.error.import_no_system":
    "デザインシステムが見つかりません。design-system.json、tokens.json、DESIGN.md、README.md のいずれかが必要です。",
  "design.error.import_empty": "{file} は空です。",
  "design.error.github_url_invalid":
    "GitHub リポジトリの URL を入力してください：https://github.com/<owner>/<repo>[/tree/<branch>/<folder>]",
  "design.error.repo_too_large": "リポジトリがサイズ上限を超えています。",
  "design.error.fetch_failed": "リポジトリを取得できませんでした：{detail}",
  "design.error.url_invalid": "サイトの Web アドレスを入力してください：https://example.com/",
  "design.error.url_refused":
    "このアドレスはここから開けません。公開されている Web サイトではありません。",
  "design.error.capture_failed": "Web サイトを取得できませんでした：{detail}",
  "design.error.compare_host_unconfirmed": "Mokun が {host} を開いてよいか確認してください。",
  "design.error.compare_failed": "実行中のアプリと比較できませんでした：{detail}",
  "design.error.choose_file": "ファイルを選んでください。",
  "design.error.too_many_brief_files":
    "1 通のメッセージに添付できるファイルは最大 {count} 個です。",
  "design.error.attach_failed": "ファイルを添付できませんでした：{detail}",
  "design.error.edit_target_missing":
    "この要素はページのソースにありません（スクリプトが生成したか、埋め込み部分の中にあります）。Mokun に変更を依頼してください。",
  "design.error.edit_not_an_image": "変更する画像を選んでください。",
  "design.error.edit_image_refused":
    "このファイルはページに表示できる画像ではありません（PNG、JPEG、WebP、GIF、AVIF）。",
  "design.error.deck_not_found": "このページにはスライドがないため、編集できるノートがありません。",
  "design.error.deck_slide_not_found":
    "そのスライドはもうページにありません。デッキを再読み込みして、もう一度お試しください。",
  "design.error.edit_reorder_unplaceable":
    "レイアウトを変えずに、この要素を選んだ要素の隣へ移動することはできません。Mokun に移動を依頼してください。",
  "design.error.edit_align_unplaceable":
    "この選択はここでは整列できません（向きが合う flex または grid の親が必要です）。Mokun に整列を依頼してください。",
  "design.error.comment_no_anchor": "コメントを固定する要素がありません。",
  "design.error.comments_full":
    "このページにはすでに {count} 件のコメントがあります。先にいくつか解決または削除してください。",
  "design.error.handoff_failed": "アプリ用のファイルを書き込めませんでした：{detail}",
  "design.error.request_failed": "リクエストを準備できませんでした：{detail}",
  "design.error.send_failed": "リクエストを送信できませんでした。",
  "design.error.nothing_to_send": "送信できるコメントがありません。",
  "design.warning.layout_pictures_partial":
    "{total} 件のレイアウトのうち、画像にできたのは {count} 件だけです。",
  "design.warning.layout_pictures_failed":
    "レイアウトの画像がありません。描画できませんでした（{detail}）。",
  "design.warning.icons_unsafe":
    "{count} 件の小さな SVG 画像をアイコンセットから除外しました。ファイルに、Web ページで安全に扱えないスクリプト、外部参照、スタイル、要素が含まれています。",
  "design.warning.components_capped":
    "表示されるスライド {total} 枚のうち、コンポーネントになったのは最初の {count} 枚だけです。",
  "design.warning.slide_not_converted":
    "スライド {slide} にはコンポーネントがありません。変換できませんでした（{detail}）。",
  "design.warning.component_pictures_failed":
    "コンポーネント {range} の画像がありません。描画できませんでした（{detail}）。",
  "design.warning.component_pictures_partial":
    "{total} 件のコンポーネントのうち {count} 件を画像にできませんでした。",
  "design.warning.code_components_capped":
    "コードで見つかったコンポーネント {total} 件のうち、取り込まれたのは最初の {count} 件だけです。",
  "design.warning.code_components_described":
    "{total} 件のコンポーネントのうち {count} 件は、描画されずソースコードから記述されています（{detail}）。",
  "design.warning.code_components_dropped":
    "{total} 件のコンポーネントのうち {count} 件は、描画されず、記述できるマークアップもないため除外されました（{detail}）。",
  "design.warning.code_components_tailwind_config":
    "Tailwind のテーマを完全には読み取れませんでした（設定、プラグイン、または v3 のスタイルシートをスキップしました）。独自の色やユーティリティが欠けている可能性があります。",
  "design.warning.code_components_tailwind_failed":
    "Tailwind のスタイルをコンパイルできなかったため、コンポーネントには各自の CSS だけが残ります：{detail}。",
  "design.warning.native_components_no_picture":
    "{total} 件の SwiftUI コンポーネントのうち {count} 件は、Web 版の再現はありますが、実物の参照画像がありません（{detail}）。",
  "design.warning.vector_pictures":
    "EMF/WMF のベクター画像はアセットとして保持されますが、HTML ページには表示できません。",
  "design.warning.font_embedding_restricted":
    "このパッケージには {family} が埋め込まれていますが、フォント自体のライセンスではドキュメントからのインストールが許可されていないため、フォントファイルは書き出されませんでした。",
  "design.warning.font_embedding_unsupported":
    "このパッケージには {family} が埋め込まれていますが、フォントデータが圧縮されているか Mokun が読み取れない形式のため、フォントファイルは書き出されませんでした。",
  "design.warning.figma_no_colors":
    "この Figma ファイルにはカラースタイルも変数もありません。色はレイヤーでの使われ方から読み取りました。",
  "design.warning.figma_fonts_missing":
    ".fig ファイルにはフォントが含まれていません。読み込むには {families} のフォントファイルを追加してください。",
  "design.warning.icon_sheet_failed":
    "一部のアイコンはアイコンシートに画像がありません。描画できませんでした（{detail}）。"
};
