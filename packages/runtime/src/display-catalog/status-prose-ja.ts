/** Status prose in Japanese (display catalog). */

import { AGENT_REFUSAL_PROSE_JA } from "./agent-refusal-prose-ja.js";
import { EXPORT_NOTE_PROSE_JA } from "./export-note-prose-ja.js";
import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_JA: StatusProseTable = {
  ...AGENT_REFUSAL_PROSE_JA,
  ...EXPORT_NOTE_PROSE_JA,
  "error.notice": "{title}：{detail}",
  "error.stopped_by_user": "ユーザが停止しました",
  "error.title.out_of_credits": "クレジット不足",
  "error.title.rate_limited": "リクエストが多すぎます",
  "error.title.provider_unavailable": "プロバイダを利用できません",
  "error.title.provider_rejected": "プロバイダがリクエストを拒否しました",
  "error.title.circuit_open": "プロバイダを一時停止中",
  "error.title.invalid_layout": "無効なリクエストを停止しました",
  "error.title.model_output_rejected": "回答が拒否されました",
  "error.title.cancelled": "リクエストがキャンセルされました",
  "error.title.malformed_sse": "破損した応答を受信しました",
  "error.title.stream_stalled": "応答の受信が途切れました",
  "error.title.provider_crashed": "モデルが予期せず停止しました",
  "error.title.model_unloaded": "モデルが読み込まれていません",
  "error.title.context_window_too_small": "モデルのコンテキストが小さすぎます",
  "error.title.deployment_not_found": "Azure のデプロイが見つかりません",
  "error.title.local_model_failed": "モデルを起動できませんでした",
  "error.title.model_not_found": "モデルを利用できません",
  "error.title.chatgpt_signin": "ChatGPT へのサインインが必要です",
  "error.title.chatgpt_usage_limit": "ChatGPT の利用上限に達しました",
  "error.title.provider_unselected": "モデルがまだ設定されていません",
  "error.title.provider_not_set_up": "プロバイダが未設定です",
  "error.title.timeout": "応答がタイムアウトしました",
  "error.title.auth_failed": "プロバイダの認証に失敗しました",
  "error.title.unreachable": "プロバイダに接続できません",
  "error.title.response_failed": "応答に失敗しました",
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
    "プロバイダでエラーが繰り返し発生したため、リクエストを一時停止しました。",
  "error.detail.invalid_layout":
    "プロバイダの仕様に合わないリクエストを検出したため、送信前に停止しました。",
  "error.detail.model_output_rejected":
    "プロバイダがモデルの出力を無効として拒否しました（{reason}）。続けると再試行します。",
  "error.detail.no_detail": "詳細は示されていません。",
  "error.detail.cancelled": "プロバイダへのリクエストは完了前にキャンセルされました。",
  "error.detail.malformed_sse":
    "プロバイダから読み取れない形式のデータが返されました。続けると再試行します。",
  "error.detail.stream_stalled": "プロバイダからの応答が途中で途切れました。続けると再試行します。",
  "error.detail.provider_crashed":
    "リクエストの処理中に、モデルを提供しているプログラムが予期せず終了しました。再起動してから続けてください。",
  "error.detail.model_unloaded":
    "プロバイダで選択したモデルを読み込んでから、もう一度お試しください。",
  "error.detail.context_window_too_small":
    "このモデルはコンテキスト {window} トークンで読み込まれていますが、Mokun のチャットには少なくとも {needed} トークンが必要です。コンテキストを大きくして読み込み直す（LM Studio の Context Length）か、別のモデルを選んでください。",
  "error.detail.deployment_not_found":
    "モデル ID にはカタログのモデル名ではなく、Azure のデプロイ名を使ってください（プロバイダ → Azure → デプロイ）。",
  "error.detail.model_not_found":
    "選択したモデルはこのプロバイダでは利用できません。名称変更または提供終了の可能性があります。別のモデルを選んでから、もう一度送信してください。",
  "error.detail.chatgpt_signin":
    "設定の「プロバイダ」から ChatGPT を選び、「Continue with ChatGPT」でサインインしてから、もう一度送信してください。",
  "error.detail.chatgpt_usage_limit":
    "ChatGPT の設定画面「使用状況」（chatgpt.com/settings/usage）で、プランの上限または Mokun 向けに設定した上限を確認してから、もう一度送信してください。",
  "chatgpt.signin.signed_out":
    "ChatGPT にサインインしていません。設定の「プロバイダ」から ChatGPT を選び、「Continue with ChatGPT」でサインインしてください。",
  "chatgpt.signin.needs_reauth":
    "ChatGPT のサインイン有効期限が切れました。設定の「プロバイダ」から ChatGPT を選び、サインインし直してください。",
  "chatgpt.signin.plan_usage_disabled":
    "このサインインでは ChatGPT プランの利用が許可されていません。設定の「プロバイダ」から ChatGPT を選び、再度サインインして許可してください。",
  "chatgpt.signin.client":
    "OpenAI により Mokun の ChatGPT 連携登録が拒否されました。一度サインアウトしてから、再度サインインしてください。",
  "chatgpt.signin.unavailable":
    "OpenAI のサインインサービスに接続できず、ChatGPT のセッションを更新できませんでした。しばらくしてからもう一度お試しください。",
  "chatgpt.signin.declined": "ブラウザでサインインが拒否されました。",
  "chatgpt.signin.not_finished": "サインインが完了しませんでした（{reason}）。",
  "chatgpt.signin.timed_out": "サインインがタイムアウトしました",
  "chatgpt.signin.cancelled": "サインインがキャンセルされました",
  "chatgpt.signin.no_client": "OpenAI がこの登録用のクライアントを発行しませんでした。",
  "chatgpt.signin.other_registration":
    "OpenAI から別の連携登録に対する応答が返されました。もう一度サインインしてください。",
  "chatgpt.signin.no_id_token": "OpenAI が ID トークンを返しませんでした。",
  "chatgpt.signin.other_account":
    "別の ChatGPT アカウントです。アカウントを切り替えるには、先にサインアウトしてください。",
  "chatgpt.signin.exchange_refused":
    "サインインが拒否されました（{detail}）。OpenAI からトークンが発行されませんでした。ご利用のプランまたはワークスペースで、外部アプリからの ChatGPT 利用が許可されていない可能性があります。",
  "chatgpt.signin.failed": "サインインに失敗しました：{detail}",
  "discard.steering_echo":
    "アシスタントが Mokun の内部制御テキストをそのまま出力したため、再試行します。",
  "discard.empty_response": "モデルから空の応答が返されたため、再試行します。",
  "discard.repetition_stopped":
    "同じ内容の出力が繰り返されたため停止しました。指示を短くするか、別のモデルに切り替えてお試しください。",
  "discard.repetition_retry":
    "同じ内容の繰り返しを検出したため応答を中断し、このターンを再試行します。",
  "discard.write_path":
    "許可されていないパスへの書き込みを応答の途中で検出し停止しました。別の方法に切り替えます。",
  "discard.fabricated_result": "モデルがツール結果を独自に捏造し始めたため、ターンを中断しました。",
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
    "ファイルの書き込みがトークン上限に達しました。構造化データ経由で再試行します。",
  "discard.write_limit_replace":
    "ファイルの書き込みがトークン上限に達しました。既存ファイルを読み取ってから置換する方法で再試行します。",
  "discard.write_limit_chunked":
    "ファイルの書き込みがトークン上限に達しました。{tools} で分割して再試行します。",
  "discard.stopped_mid_stream": "応答の途中で中断しました。方法を調整して再試行します。",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "プロバイダがモデルの出力を無効として拒否しました。" : `プロバイダがツール呼び出し（${a.tools}）をモデルの無効な出力として拒否しました。`}${a.inband === undefined ? "再試行します。" : "テキスト内のツール構文で再試行します。"}`,
  "error.detail.provider_unselected": "回答を得るにはモデルを追加してください。",
  "error.detail.provider_not_set_up": "このプロバイダにはまだベース URL がありません。",
  "error.detail.timeout": "プロバイダの応答に時間がかかりすぎました。続けると再試行します。",
  "error.detail.auth_failed":
    "Mokun がプロバイダにサインインできませんでした。設定 › プロバイダで API キーまたは接続を確認してください。",
  "error.detail.provider_keys_pending":
    "キーチェーンからプロバイダの API キーをまだ取得できていません。Mokun によるキーチェーンへのアクセスを許可してから、もう一度送信してください。",
  "error.detail.unreachable":
    "Mokun は選択したプロバイダに接続できませんでした。インターネット接続、またはローカルサーバが起動しているかを確認してください。",
  "error.detail.local_model_out_of_memory":
    "このコンピュータの空き RAM が足りません。会話の長さを短くするか、より小さいバージョンのモデルを選ぶか、ほかのアプリを終了してから続けてください。",
  "error.detail.local_model_unsupported":
    "Mokun 同梱のエンジンは、この種類のモデルにまだ対応していません。別のモデルを選んでください。",
  "error.detail.local_model_damaged":
    "モデルのファイルが破損しています。モデルを削除して、もう一度ダウンロードしてください。",
  "error.detail.local_model_missing":
    "モデルのファイルが見つかりません。保存先のディスクを接続するか、もう一度ダウンロードしてください。",
  "error.detail.local_model_refused_options":
    "このモデルの設定ではエンジンを起動できませんでした。モデルの「上級者向け設定」をリセットするか、Mokun 同梱のエンジンに戻してから続けてください。",
  "error.detail.local_model_not_started": "エンジンが起動しませんでした。続けると再試行します。",
  "error.detail.unreachable_local":
    "{host} で応答がありません。ローカルのモデルサーバが起動していないようです。サーバを起動してから続けてください。",
  "error.detail.unreachable_host":
    "Mokun は {host} に接続できませんでした。インターネット接続とプロバイダの状態を確認してから続けてください。",
  "error.detail.request_failed": "プロバイダへのリクエストに失敗しました。続けると再試行します。",
  "error.detail.request_preparation": "リクエストを作成できませんでした：{reason}",
  "progress.filming_frame": "フレーム {index}/{count} を撮影中",
  "progress.encoding_gif_frame": "GIF フレーム {index}/{count} をエンコード中",
  "progress.encoding_video_frame": "動画フレーム {index}/{count} をエンコード中",
  "progress.encoding_mp4": "MP4 をエンコード中",
  "progress.check.typecheck": "型チェック中",
  "progress.check.eslint": "Lint を実行中",
  "progress.check.python_lint": "Python の Lint を実行中",
  "progress.check.node_syntax": "スクリプトの構文を確認中",
  "progress.check.audit": "依存関係を監査中",
  "progress.check.test": "テストを実行中",
  "progress.running_named": "{check} を実行中",
  "progress.running_check": "{check} チェックを実行中",
  "progress.scanning_code_quality": "コード品質をスキャン中",
  "progress.checking_project_runs": "プロジェクトの動作を確認中",
  "progress.checking_script_integration": "スクリプトの統合を確認中",
  "progress.starting_browser": "ブラウザを起動中",
  "progress.loading_model_little_memory":
    "モデルを読み込み中です。空き RAM が少ないため時間がかかっています。ほかのアプリを閉じると速くなります。",
  "progress.loading_page": "{page} を読み込み中",
  "progress.running_checks_on": (a) => `${a.page} で ${a.count} 件のチェックを実行中`,
  "progress.taking_screenshot": "スクリーンショットを撮影中",
  "progress.reading_scanned_pages": "スキャンページ {range}/{total} を読み取り中（OCR）· {file}",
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
    `ラウンド ${a.round} · 網羅性を確認中（情報源 ${a.count} 件を確認済み）`,
  "progress.round_reframing": "ラウンド {round} · テーマを再設定中：「{reframe}」",
  "progress.cross_checking": "{count} 件の情報源で主張を照合中",
  "resume.already_running": "生成はすでに実行中です。",
  "resume.nothing_to_continue": "再開できる中断済みの生成はありません。",
  "resume.load_model": "続行する前に、選択したモデルを読み込んでください。",
  "resume.pick_model": "続行する前に、モデル選択で別のモデルを選んでください。",
  "resume.pick_provider": "続行する前に、設定でプロバイダを選んでください。",
  "resume.fix_azure": "続行する前に、Azure のデプロイ名を修正してください。",
  "resume.invalid_request": "プロバイダがリクエストを無効として拒否しました。",
  "resume.fix_request":
    "続行する前に、プロバイダまたはモデルへのリクエスト設定を修正してください。",
  "advisory.inline": "{title}：{detail}",
  "advisory.kv_title":
    "KV キャッシュの再利用率が {percent}% にとどまっています。毎ターン履歴が再プリフィルされています",
  "advisory.kv_detail":
    "llama-server では通常、複数スロットが有効になっていることが原因です。KV キャッシュが `--parallel N` で分割され、連続するターンが異なるスロットに割り当てられます。単一の会話には `--parallel 1` を指定してください。モデルファイルがネットワークドライブや外部ボリュームにある場合は、`--no-mmap` も追加してください（ネットワーク越しの重み読み込みによりプリフィルが停滞するためです）。",
  "advisory.envelope_title":
    "モデルのコンテキストが Mokun の設定より小さすぎます：上限 {window} を {over} トークン超過（{prompt} + {completion}）",
  "advisory.envelope_detail":
    "新しいチャットを始めるか、より大きなコンテキストを持つモデルを選ぶか、「設定 › 詳細設定 › コンテキスト」でコンテキストサイズを下げてください。そのままではツール実行の各ターンでサーバの容量を超過し、コンテキストの切り詰めやリクエスト拒否が起きて KV キャッシュが破棄されます。",
  "advisory.overshoot_title":
    "モデルのコンテキストが Mokun の設定より小さすぎます：想定 {prompt} トークンに対し上限は {window}",
  "advisory.overshoot_detail_lmstudio":
    "LM Studio のモデル読み込み設定でコンテキスト長を増やすか、「設定 › 詳細設定 › コンテキスト」でコンテキストサイズを合わせて下げてください。より大きなコンテキストを持つモデルを選ぶことでも解決できます。",
  "advisory.overshoot_detail_server":
    "より大きなコンテキストを持つモデルを選ぶか、「設定 › 詳細設定 › コンテキスト」のコンテキストサイズをサーバ上限に合わせて下げるか、サーバ側のコンテキストサイズ（llama-server の `--ctx-size`）を増やしてください。",
  "advisory.underuse_title":
    "利用可能なコンテキスト {window} トークンのうち {prompt} トークンしか使われていません",
  "advisory.underuse_detail":
    "「設定 › 詳細設定 › コンテキスト」でコンテキストサイズを増やすと、圧縮が行われるまで会話をより長く続けられます。圧縮では一部の情報が失われるため、未使用のコンテキスト枠を活用するのがおすすめです。",
  "advisory.spec_title": "{model} は投機的デコードに対応しています（現在オフ）",
  "advisory.identity_title": "指定したモデル {model} がサーバのモデル一覧に見つかりません",
  "advisory.identity_detail":
    "現在アクティブな {source} モデルは {observed} のみです。Mokun はこれらを同一モデルの別名とはみなしません。モデル固有の機能を利用する場合は、サーバから返されたモデル ID を選ぶか、明示的なモデル参照を追加してください。",
  "advisory.degraded_title": "{model} はこのエンドポイントで機能制限付きで動作しています",
  "advisory.degraded_detail":
    "{reasons}。このままでも動作しますが、ツール呼び出しの確実性や推論精度が低下する可能性があります。プロバイダやルートの設定を確認するか、対応しているルートを選んでください。",
  "harness.rolled_back": "ハーネスが作業をロールバックしました（{subject}）：{cause}",
  "harness.demoted_block": "ハーネスが検証できないブロックの扱いを下げました（{guard}）",
  "error.detail.model_not_in_list":
    "「{model}」は {provider} の現在のモデル一覧にありません。モデル選択で別のモデルを選び、もう一度送信してください。",
  "send.refused.running_elsewhere":
    "このチャットは別の Mokun プロセスで実行中です。その回答が終わってから、もう一度送信してください。",
  "plan.refused.decision": "「承認」か「変更を依頼」を選んでください。",
  "plan.refused.not_plan_mode": "このチャットはもうプランモードではありません。",
  "plan.refused.generating": "現在の回答が終わるまでお待ちください。",
  "plan.refused.no_plan": "承認待ちのプランはありません。",
  "plan.refused.stale": "より新しいプランに置き換えられました。",
  "plan.refused.feedback_required": "先に変更してほしい内容を入力してください。",
  "plan.refused.not_sent": "プランへの回答を送信できませんでした。もう一度お試しください。",
  "plan.refused.answered": "このプランにはすでに回答済みです。",
  "plan.refused.no_steps": "プランのステップを少なくとも 1 つ残してください。",
  "import.error.unreadable": "選択したファイルを読み取れませんでした。",
  "import.error.unrecognized": "このファイル形式は Mokun で読み込めません。",
  "import.error.download_list":
    "このファイルにはチャット本体ではなく、Claude のダウンロードリンクのみが含まれています。Claude にサインイン済みのブラウザでリンクを開き、ダウンロードした ZIP ファイルをこちらで選択してください（リンクの有効期限は 24 時間です）。",
  "design.error.project_not_found": "このデザインが見つかりません。",
  "design.error.no_pages": "このデザインにはまだページがありません。",
  "design.error.invalid_params": "リクエストの内容が不足しています。",
  "design.error.unknown_design_system": "このデザインシステムは存在しません。",
  "design.error.unavailable": "現在は利用できません。",
  "design.error.choose_code_folder": "コードのフォルダを選んでください。",
  "design.error.code_folder_missing": "選択したコードのフォルダが存在しません。",
  "design.error.code_folder_not_a_folder": "選択した項目はフォルダではありません。",
  "design.error.code_folder_reserved":
    "このフォルダは Mokun のシステムデータ用です。別のコードフォルダを選んでください。",
  "design.error.render_failed": "プレビューを生成できませんでした。",
  "design.error.stale":
    "このページは開いた後に変更されました。再読み込みしてもう一度お試しください。",
  "design.error.page_not_found": "このページが見つかりません。",
  "design.error.presentation_not_opened":
    "デザイン画面でプレゼンテーションを開けませんでした：{detail}",
  "design.error.page_busy": "アシスタントがこのページの作業を終えるまでお待ちください。",
  "design.error.nothing_to_undo": "このページで元に戻せる操作はありません。",
  "design.error.nothing_to_redo": "このページでやり直せる操作はありません。",
  "design.error.version_unavailable": "そのバージョンは利用できなくなりました。",
  "design.error.not_a_copy": "このページは他のページのコピーではありません。",
  "design.error.source_gone": "このページのコピー元はすでに存在しません。",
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
    "このテキストはページ側で動的生成されているか、マークアップで分割されています。Mokun に変更を依頼してください。",
  "design.error.edit_text_changed":
    "選択した後にこのテキストが変更されました。もう一度要素を選んでください。",
  "design.error.edit_text_ambiguous":
    "このテキストはページ内に {count} 箇所あります。変更したい箇所を Mokun に伝えてください。",
  "design.error.system_folder_required":
    "デザインシステムは artifacts/ 内の専用フォルダに置いてください。",
  "design.error.add_system_failed": "デザインシステムを追加できませんでした。",
  "design.error.import_failed": "デザインシステムを読み込めませんでした：{detail}",
  "design.error.import_source_missing": "選択した項目はもう存在しません。",
  "design.error.import_unsupported":
    "フォルダ、.zip アーカイブ、Markdown ファイル、Figma の .fig ファイル、または PowerPoint テンプレート（.pptx、.potx）を選んでください。",
  "design.error.import_too_many_files":
    "フォルダ内のファイル数が上限（{count} 件）を超えています。",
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
  "design.error.url_invalid": "Web サイトの URL を入力してください：https://example.com/",
  "design.error.url_refused":
    "公開されている Web サイトではないため、この URL はここからは開けません。",
  "design.error.capture_failed": "Web サイトを取得できませんでした：{detail}",
  "design.error.compare_host_unconfirmed": "Mokun が {host} を開いてよいか確認してください。",
  "design.error.compare_failed": "実行中のアプリと比較できませんでした：{detail}",
  "design.error.choose_file": "ファイルを選んでください。",
  "design.error.too_many_brief_files":
    "1 回のメッセージに添付できるファイルは最大 {count} 件です。",
  "design.error.attach_failed": "ファイルを添付できませんでした：{detail}",
  "design.error.edit_alike_too_many":
    "このページには同じ種類の要素が {count} 個を超えています。変更は Mokun に依頼してください。",
  "design.error.edit_target_missing":
    "この要素はページのソースコード内に見つかりません（スクリプトによる生成、または埋め込みコンテンツ内の要素です）。Mokun に変更を依頼してください。",
  "design.error.edit_not_an_image": "変更する画像を選んでください。",
  "design.error.edit_image_refused":
    "このファイルはページに表示できる画像形式ではありません（対応形式：PNG、JPEG、WebP、GIF、AVIF）。",
  "design.error.deck_not_found": "このページにはスライドがないため、編集できるノートがありません。",
  "design.error.deck_slide_not_found":
    "そのスライドはページから削除されています。スライドを再読み込みしてからもう一度お試しください。",
  "design.error.deck_last_slide": "プレゼンテーションには少なくとも 1 枚のスライドが必要です。",
  "design.error.edit_reorder_unplaceable":
    "レイアウトを崩さずにこの要素を指定位置へ移動することはできません。Mokun に移動を依頼してください。",
  "design.error.edit_align_unplaceable":
    "選択した要素はここでは整列できません（向きに合った flex または grid の親要素が必要です）。Mokun に整列を依頼してください。",
  "design.error.comment_no_anchor": "コメントを紐づける要素がありません。",
  "design.error.comments_full":
    "このページにはすでに {count} 件のコメントがあります。先にいくつか解決または削除してください。",
  "design.error.handoff_failed": "アプリ用のファイルを書き込めませんでした：{detail}",
  "design.error.request_failed": "リクエストを準備できませんでした：{detail}",
  "design.error.send_failed": "リクエストを送信できませんでした。",
  "design.error.nothing_to_send": "送信できるコメントがありません。",
  "design.warning.layout_pictures_partial":
    "{total} 件のレイアウトのうち、画像化できたのは {count} 件のみです。",
  "design.warning.layout_pictures_failed": "レイアウトの画像を作成できませんでした（{detail}）。",
  "design.warning.icons_unsafe":
    "Web ページで安全に扱えないスクリプト、外部参照、スタイル、または要素が含まれていたため、{count} 件の小さな SVG 画像をアイコンセットから除外しました。",
  "design.warning.components_capped":
    "表示対象のスライド {total} 枚のうち、コンポーネント化されたのは先頭の {count} 枚のみです。",
  "design.warning.slide_not_converted":
    "スライド {slide} をコンポーネントに変換できませんでした（{detail}）。",
  "design.warning.component_pictures_failed":
    "コンポーネント {range} の画像を作成できませんでした（{detail}）。",
  "design.warning.component_pictures_partial":
    "{total} 件のコンポーネントのうち {count} 件を画像化できませんでした。",
  "design.warning.code_components_capped":
    "コード内で検出されたコンポーネント {total} 件のうち、取り込まれたのは先頭の {count} 件のみです。",
  "design.warning.code_components_described":
    "{total} 件のコンポーネントのうち {count} 件は描画できなかったため、ソースコードをもとに説明を生成しています（{detail}）。",
  "design.warning.code_components_dropped":
    "{total} 件のコンポーネントのうち {count} 件は描画できず、説明可能なマークアップもないため除外されました（{detail}）。",
  "design.warning.code_components_tailwind_config":
    "Tailwind のテーマを完全には読み取れませんでした（設定、プラグイン、または v3 のスタイルシートをスキップしました）。独自の色やユーティリティが欠けている可能性があります。",
  "design.warning.code_components_tailwind_failed":
    "Tailwind のスタイルをコンパイルできなかったため、各コンポーネント独自の CSS のみが適用されます：{detail}。",
  "design.warning.native_components_no_picture":
    "{total} 件の SwiftUI コンポーネントのうち {count} 件は Web 版で再現されていますが、実機の参照画像がありません（{detail}）。",
  "design.warning.vector_pictures":
    "EMF/WMF のベクター画像はアセットとして保持されますが、HTML ページには表示できません。",
  "design.warning.font_embedding_restricted":
    "このパッケージには {family} が埋め込まれていますが、フォントのライセンス上ドキュメントからのインストールが許可されていないため、フォントファイルは書き出されませんでした。",
  "design.warning.font_embedding_unsupported":
    "このパッケージには {family} が埋め込まれていますが、フォントデータが圧縮されているか未対応の形式のため、フォントファイルは書き出されませんでした。",
  "design.warning.figma_no_colors":
    "この Figma ファイルにはカラースタイルも変数も定義されていないため、各レイヤーでの使用色からカラーを抽出しました。",
  "design.warning.figma_fonts_missing":
    ".fig ファイルにはフォントが含まれていません。読み込むには {families} のフォントファイルを追加してください。",
  "design.warning.icon_sheet_failed":
    "一部のアイコンを描画できなかったため、アイコンシートに画像が表示されません（{detail}）。"
};
