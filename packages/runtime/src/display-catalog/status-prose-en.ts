/**
 * Status prose in the base language: provider failure copy, live tool
 * progress and the resume verdicts — the English source; every other
 * language's table is typed complete over these keys. Part of `StepProseKey`
 * (`step-prose-en.ts`), rendered by the same `render-phrase.ts`.
 */

import { AGENT_REFUSAL_PROSE_EN } from "./agent-refusal-prose-en.js";
import { EXPORT_NOTE_PROSE_EN } from "./export-note-prose-en.js";
import type { PhraseTemplate } from "./step-prose-en.js";

export const STATUS_PROSE_EN = {
  ...AGENT_REFUSAL_PROSE_EN,
  ...EXPORT_NOTE_PROSE_EN,
  "error.notice": "{title}: {detail}",
  "error.stopped_by_user": "Stopped by user",
  "error.title.out_of_credits": "Out of credits",
  "error.title.rate_limited": "Too many requests",
  "error.title.provider_unavailable": "Provider unavailable",
  "error.title.provider_rejected": "Provider rejected the request",
  "error.title.circuit_open": "Provider temporarily paused",
  "error.title.invalid_layout": "Mokun stopped an invalid request",
  "error.title.model_output_rejected": "The answer was refused",
  "error.title.cancelled": "Provider request cancelled",
  "error.title.malformed_sse": "The answer arrived damaged",
  "error.title.stream_stalled": "The answer stopped arriving",
  "error.title.provider_crashed": "The model stopped unexpectedly",
  "error.title.model_unloaded": "Model unloaded",
  "error.title.context_window_too_small": "Model context too small",
  "error.title.deployment_not_found": "Azure deployment not found",
  "error.title.local_model_failed": "The model could not start",
  "error.title.model_not_found": "Model not available",
  "error.title.chatgpt_signin": "ChatGPT sign-in needed",
  "error.title.chatgpt_usage_limit": "ChatGPT usage limit reached",
  "error.title.provider_unselected": "No model set up yet",
  "error.title.provider_not_set_up": "Provider not set up",
  "error.title.timeout": "The answer is taking too long",
  "error.title.auth_failed": "Sign-in to the provider failed",
  "error.title.unreachable": "Provider unreachable",
  "error.title.response_failed": "Response failed",
  "error.title.request_failed": "Provider request failed",
  "error.title.request_preparation": "Could not prepare the request",
  "error.detail.out_of_credits":
    "The selected provider has no remaining token balance. Top up the account, then continue.",
  "error.detail.rate_limited":
    "The provider is temporarily limiting requests. Wait a moment, then continue.",
  "error.detail.server_error": "The provider had a server error. Try again in a moment.",
  "error.detail.http_rejected": "The provider refused the request (HTTP {status}). {reason}",
  "error.detail.rejected_before_start":
    "The provider rejected this request before generation started.",
  "error.detail.circuit_open": "The provider failed repeatedly, so Mokun paused requests briefly.",
  "error.detail.invalid_layout":
    "Mokun stopped before sending a request that violates the provider contract.",
  "error.detail.model_output_rejected":
    "The provider refused the model's output as invalid: {reason} Continue to retry.",
  "error.detail.no_detail": "no detail was given.",
  "error.detail.cancelled": "The provider request was cancelled before completion.",
  "error.detail.malformed_sse":
    "The provider sent data Mokun could not read. Continue to try again.",
  "error.detail.stream_stalled":
    "The provider stopped sending the answer part way. Continue to try again.",
  "error.detail.provider_crashed":
    "The program serving the model stopped during the request. Restart it, then continue.",
  "error.detail.model_unloaded": "Load the selected model in the provider, then try again.",
  "error.detail.context_window_too_small":
    "This model is loaded with a context of {window} tokens; Mokun needs at least {needed} for a chat. Reload it with a larger context (LM Studio: Context Length) or choose another model.",
  "error.detail.deployment_not_found":
    "Use your Azure deployment name as the model id (Providers → Azure → Deployments), not the catalog model name.",
  "error.detail.model_not_found":
    "The provider does not offer the selected model — it may have been renamed or retired. Pick another model in the model picker, then send again.",
  "error.detail.chatgpt_signin":
    "Open Providers, choose ChatGPT and select Continue with ChatGPT, then send again.",
  "error.detail.chatgpt_usage_limit":
    "Review the limit of your ChatGPT plan or the one set for Mokun under Usage in ChatGPT settings (chatgpt.com/settings/usage), then send again.",
  "chatgpt.signin.signed_out":
    "Not signed in with ChatGPT. Open Providers, choose ChatGPT and select Continue with ChatGPT.",
  "chatgpt.signin.needs_reauth":
    "The ChatGPT sign-in expired. Open Providers, choose ChatGPT and sign in again.",
  "chatgpt.signin.plan_usage_disabled":
    "ChatGPT plan usage is not enabled for this sign-in. Open Providers, choose ChatGPT and sign in again to allow it.",
  "chatgpt.signin.client":
    "OpenAI rejected Mokun's ChatGPT registration. Sign out and sign in again.",
  "chatgpt.signin.unavailable":
    "OpenAI's sign-in service could not be reached to renew the ChatGPT session. Try again shortly.",
  "chatgpt.signin.declined": "The sign-in was declined in the browser.",
  "chatgpt.signin.not_finished": "The sign-in did not finish ({reason}).",
  "chatgpt.signin.timed_out": "Sign-in timed out",
  "chatgpt.signin.cancelled": "Sign-in was cancelled",
  "chatgpt.signin.no_client": "OpenAI did not issue a client for this registration.",
  "chatgpt.signin.other_registration":
    "OpenAI answered for a different registration; sign in again.",
  "chatgpt.signin.no_id_token": "OpenAI returned no ID token.",
  "chatgpt.signin.other_account":
    "That is a different ChatGPT account. Sign out first to switch accounts.",
  "chatgpt.signin.exchange_refused":
    "{detail}. OpenAI refused to issue tokens for this sign-in; that can mean the account's plan or team does not allow ChatGPT plan usage in other apps.",
  "chatgpt.signin.failed": "{detail}",
  "discard.steering_echo": "Assistant echoed harness steering — retrying without the echo.",
  "discard.empty_response": "The model returned an empty response. Mokun is retrying.",
  "discard.repetition_stopped":
    "Mokun stopped after repeated identical output. Try a shorter instruction or switch models.",
  "discard.repetition_retry": "Mokun stopped a repetitive response and is retrying this turn.",
  "discard.write_path": "Mokun stopped a forbidden write path mid-stream and is redirecting.",
  "discard.fabricated_result":
    "Mokun stopped the turn: the model started writing its own tool result.",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "Tool call was incomplete or malformed. Retrying."
      : `Tool call was incomplete or malformed (${a.tools}). Retrying.`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "Tool call was incomplete or malformed. Retrying with in-band tool syntax."
      : `Tool call was incomplete or malformed (${a.tools}). Retrying with in-band tool syntax.`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "Tool call was incomplete or malformed. Retrying with structured tool output."
      : `Tool call was incomplete or malformed (${a.tools}). Retrying with structured tool output.`,
  "discard.cut_call":
    "The {tool} call was cut off before it was complete and did not run. Retrying.",
  "discard.write_limit_artifact":
    "File write hit the token limit — retrying via the artifact tool path.",
  "discard.write_limit_data":
    "File write hit the token limit — retrying via the structured data path.",
  "discard.write_limit_replace":
    "File write hit the token limit — retrying with read-then-replace on the existing path.",
  "discard.write_limit_chunked": "File write hit the token limit — retrying with chunked {tools}.",
  "discard.stopped_mid_stream": "Stopped mid-stream — retrying with a corrected approach.",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "The provider rejected the model output as invalid." : `The provider rejected the tool call (${a.tools}) as invalid model output.`}${a.inband === undefined ? " Retrying." : " Retrying with in-band tool syntax."}`,
  "error.detail.provider_unselected": "Add a model to get answers.",
  "error.detail.provider_not_set_up": "This provider has no base URL yet.",
  "error.detail.timeout": "The provider took too long to answer. Continue to try again.",
  "error.detail.auth_failed":
    "Mokun could not sign in to the provider. Check your API key or connection in Settings › Providers.",
  "error.detail.provider_keys_pending":
    "Mokun has not received the provider keys from the Keychain yet. Allow Mokun to use the Keychain, then send again.",
  "error.detail.unreachable":
    "Mokun could not reach the selected provider. Check your internet connection, or that your local server is running.",
  "error.detail.local_model_out_of_memory":
    "It needs more memory than this computer has free. Choose a shorter conversation length or a smaller version of the model, or close other apps, then continue.",
  "error.detail.local_model_unsupported":
    "The engine that comes with Mokun cannot run this kind of model yet. Pick another model.",
  "error.detail.local_model_damaged":
    "The model’s file is damaged. Delete the model and download it again.",
  "error.detail.local_model_missing":
    "The model’s file is no longer there. Connect the drive it is on, or download it again.",
  "error.detail.local_model_refused_options":
    "The engine could not start the way it is set up for this model. Reset the model’s expert settings or go back to the engine that comes with Mokun, then continue.",
  "error.detail.local_model_not_started": "The engine did not start. Continue to try again.",
  "error.detail.unreachable_local":
    "Nothing is listening at {host}, so the local model server is not running. Start it, then continue.",
  "error.detail.unreachable_host":
    "Mokun could not reach {host}. Check your internet connection and that the provider is available, then continue.",
  "error.detail.request_failed": "The request to the provider failed. Continue to try again.",
  "error.detail.request_preparation": "Mokun could not build the request: {reason}",
  "progress.filming_frame": "Filming frame {index} of {count}",
  "progress.encoding_gif_frame": "Encoding GIF frame {index} of {count}",
  "progress.encoding_video_frame": "Encoding video frame {index} of {count}",
  "progress.encoding_mp4": "Encoding MP4",
  "progress.check.typecheck": "Type-checking",
  "progress.check.eslint": "Linting",
  "progress.check.python_lint": "Linting Python",
  "progress.check.node_syntax": "Checking script syntax",
  "progress.check.audit": "Auditing dependencies",
  "progress.check.test": "Running tests",
  "progress.running_named": "Running {check}",
  "progress.running_check": "Running {check} check",
  "progress.scanning_code_quality": "Scanning code quality",
  "progress.checking_project_runs": "Checking that the project runs",
  "progress.checking_script_integration": "Checking script integration",
  "progress.starting_browser": "Starting browser",
  "progress.loading_model_little_memory":
    "Loading the model. This is slow because little memory is free; closing other apps helps.",
  "progress.loading_page": "Loading {page}",
  "progress.running_checks_on": (a) =>
    `Running ${a.count} check${a.count === 1 ? "" : "s"} on ${a.page}`,
  "progress.taking_screenshot": "Taking screenshot",
  "progress.reading_scanned_pages": "Reading scanned pages {range} of {total} (OCR) · {file}",
  "progress.transcribing": "Transcribing {file}",
  "progress.converting_for_transcription": "Converting {file} for transcription",
  "progress.transcribing_percent": "Transcribing {file} · {percent}%",
  "progress.summarizing": "Summarizing {host}",
  "progress.read_pages": "Read {done} of {total} pages · {host}",
  "progress.rendering_in_browser": "Rendering {host} in a browser",
  "progress.loading_host": "Loading {host}",
  "progress.collecting_page": "Collecting page {index} of {count} · {host}",
  "progress.crawling_page": "Crawling page {index} of up to {max} · depth {depth} · {host}",
  "progress.planning_queries": "Planning search queries",
  "progress.round_searching": (a) =>
    `Round ${a.round} · searching “${a.query}”${Number(a.more) > 0 ? ` +${a.more} more` : ""}`,
  "progress.round_reading": (a) =>
    `Round ${a.round} · reading ${a.count} page${a.count === 1 ? "" : "s"} (${a.hosts})`,
  "progress.round_coverage": (a) =>
    `Round ${a.round} · checking coverage (${a.count} source${a.count === 1 ? "" : "s"} read)`,
  "progress.round_reframing": "Round {round} · reframing the topic: “{reframe}”",
  "progress.cross_checking": "Cross-checking claims across {count} sources",
  "resume.already_running": "Generation is already running.",
  "resume.nothing_to_continue": "There is no interrupted generation to continue.",
  "resume.load_model": "Load the selected model before continuing.",
  "resume.pick_model": "Pick another model in the model picker before continuing.",
  "resume.pick_provider": "Choose a provider in Settings before continuing.",
  "resume.fix_azure": "Fix the Azure deployment name before continuing.",
  "resume.invalid_request": "The provider rejected the request as invalid.",
  "resume.fix_request": "Fix the provider/model request before continuing.",
  "advisory.inline": "{title} — {detail}",
  "advisory.kv_title":
    "KV cache reuse is only {percent}% — history is being re-prefilled every turn",
  "advisory.kv_detail":
    "On llama-server this is usually more than one slot: the KV cache is split across `--parallel N` and consecutive turns land in different slots. Serve a single conversation with `--parallel 1`. If the model file sits on a network or external volume, add `--no-mmap` as well — paging weights over the network stalls prefill.",
  "advisory.envelope_title":
    "The model's context is too small for Mokun's settings: {over} tokens over the {window} served ({prompt} + {completion})",
  "advisory.envelope_detail":
    "Start a new chat, pick a model with a larger context, or lower the context size in Settings › Advanced › Context. Until then every tool turn asks the server for more room than it has, so it shifts or rejects the request and the KV cache is thrown away.",
  "advisory.overshoot_title":
    "The model's context is too small for Mokun's settings: {prompt} tokens planned, {window} served",
  "advisory.overshoot_detail_lmstudio":
    "Raise the context length in LM Studio's model load settings, or lower the context size in Settings › Advanced › Context to match. A model with a larger context works too.",
  "advisory.overshoot_detail_server":
    "Pick a model with a larger context, lower the context size in Settings › Advanced › Context to what is served, or raise the server's context size (llama-server `--ctx-size`).",
  "advisory.underuse_title": "Only {prompt} of {window} served context tokens are in use",
  "advisory.underuse_detail":
    "Raising Settings › Advanced › Context › Context size lets conversations run longer before compaction. Compaction is lossy, so unused window is wasted headroom.",
  "advisory.spec_title": "{model} supports speculative decoding — currently off",
  "advisory.identity_title": "Requested model {model} is not reported by the server",
  "advisory.identity_detail":
    "The only active {source} model is {observed}. Mokun will not assume those ids are aliases. Select the reported model id or add an explicit model reference before relying on catalog-specific behavior.",
  "advisory.degraded_title": "{model} runs degraded on this endpoint",
  "advisory.degraded_detail":
    "{reasons}. Mokun keeps working without it, but tool forcing or reasoning may be weaker. Check the provider/route settings or pick a route that supports it.",
  "harness.rolled_back": "Harness rolled back work ({subject}): {cause}",
  "harness.demoted_block": "Harness demoted an unverifiable block ({guard})",
  "error.detail.model_not_in_list":
    "“{model}” is not in {provider}'s current model list. Pick another model in the model picker, then send again.",
  "send.refused.running_elsewhere":
    "This chat is running in another Mokun process. Wait for that answer to finish, then send again.",
  "plan.refused.decision": "Choose Approve or Request changes.",
  "plan.refused.not_plan_mode": "This chat is no longer in plan mode.",
  "plan.refused.generating": "Wait for the current answer to finish.",
  "plan.refused.no_plan": "There is no plan waiting for approval.",
  "plan.refused.stale": "A newer plan replaced this one.",
  "plan.refused.feedback_required": "Describe the changes you want first.",
  "plan.refused.not_sent": "The plan could not be answered. Try again.",
  "plan.refused.answered": "This plan was already answered.",
  "plan.refused.no_steps": "Keep at least one step of the plan.",
  "import.error.unreadable": "The selected files could not be read.",
  "import.error.unrecognized": "This is not an export Mokun can read.",
  "import.error.download_list":
    "This file holds no chats, only Claude’s download links. Open the links in it in the browser where you are signed in to Claude, then choose the downloaded ZIP files here. The links work for 24 hours.",
  "design.error.project_not_found": "This design was not found.",
  "design.error.no_pages": "This design has no pages yet.",
  "design.error.invalid_params": "The request is incomplete.",
  "design.error.unknown_design_system": "This design system no longer exists.",
  "design.error.unavailable": "This isn't available right now.",
  "design.error.choose_code_folder": "Choose a code folder.",
  "design.error.code_folder_missing": "The chosen code folder does not exist.",
  "design.error.code_folder_not_a_folder": "The chosen code folder is not a folder.",
  "design.error.code_folder_reserved":
    "Mokun keeps its own data in this folder. Choose a code folder of your own.",
  "design.error.render_failed": "The preview could not be rendered.",
  "design.error.stale": "This page changed since you opened it. Reload it and try again.",
  "design.error.page_not_found": "This page was not found.",
  "design.error.presentation_not_opened":
    "The presentation could not be opened in Design: {detail}",
  "design.error.page_busy": "Wait until the assistant has finished with this page.",
  "design.error.nothing_to_undo": "There is nothing to undo on this page.",
  "design.error.nothing_to_redo": "There is nothing to redo on this page.",
  "design.error.version_unavailable": "That version is no longer available.",
  "design.error.not_a_copy": "This page is not a copy of another page.",
  "design.error.source_gone": "The page this one was copied from is no longer there.",
  "design.error.save_failed": "The change could not be saved.",
  "design.error.duplicate_failed": "The design could not be copied.",
  "design.error.name_required": "Enter a name.",
  "design.error.edit_no_text": "Pick an element with text to change.",
  "design.error.edit_not_styleable": "That element cannot be styled here.",
  "design.error.edit_property_refused": "Edit mode does not change “{property}”.",
  "design.error.edit_value_refused": "“{value}” is not a value Edit mode can write.",
  "design.error.edit_not_a_token": "“{name}” is not a design token.",
  "design.error.edit_tweak_unknown": "“{id}” is not a tweak of this page.",
  "design.error.edit_tweak_value": "The value does not fit the tweak “{id}”.",
  "design.error.edit_text_split":
    "This text is built by the page or split by markup — ask Mokun to change it.",
  "design.error.edit_text_changed":
    "This text changed since you picked it — pick the element again.",
  "design.error.edit_text_ambiguous":
    "This text appears {count} times in the page — ask Mokun to change the one you mean.",
  "design.error.system_folder_required":
    "Keep the design system in a folder of its own under artifacts/.",
  "design.error.add_system_failed": "The design system could not be added.",
  "design.error.import_failed": "The design system could not be imported: {detail}",
  "design.error.import_source_missing": "The selected item no longer exists.",
  "design.error.import_unsupported":
    "Choose a folder, a .zip archive, a Markdown file, a Figma .fig file or a PowerPoint template (.pptx, .potx).",
  "design.error.import_too_many_files": "The folder has more than {count} files.",
  "design.error.folder_too_large": "The folder is larger than the size limit.",
  "design.error.archive_too_large": "The archive is larger than the size limit.",
  "design.error.file_too_large": "{file} is larger than the size limit.",
  "design.error.import_no_system":
    "No design system found: expected design-system.json, tokens.json, DESIGN.md or README.md.",
  "design.error.import_empty": "{file} is empty.",
  "design.error.github_url_invalid":
    "Use a GitHub repository URL: https://github.com/<owner>/<repo>[/tree/<branch>/<folder>].",
  "design.error.repo_too_large": "The repository is larger than the size limit.",
  "design.error.fetch_failed": "The repository could not be fetched: {detail}",
  "design.error.url_invalid": "Use the web address of a site: https://example.com/",
  "design.error.url_refused":
    "This address cannot be opened from here: it is not a public website.",
  "design.error.capture_failed": "The website could not be captured: {detail}",
  "design.error.compare_host_unconfirmed": "Confirm that Mokun may open {host}.",
  "design.error.compare_failed": "The running app could not be compared: {detail}",
  "design.error.choose_file": "Choose a file.",
  "design.error.too_many_brief_files": "A message carries at most {count} files.",
  "design.error.attach_failed": "The file could not be attached: {detail}",
  "design.error.edit_alike_too_many":
    "This page has more than {count} elements of this kind — ask Mokun to change them.",
  "design.error.edit_target_missing":
    "That element is not in the page's source (a script builds it, or it sits in an embedded part) — ask Mokun to change it.",
  "design.error.edit_not_an_image": "Pick an image to change.",
  "design.error.edit_image_refused":
    "That file is not an image a page can show (PNG, JPEG, WebP, GIF or AVIF).",
  "design.error.deck_not_found":
    "There is no slide deck on this page, so there are no notes to edit.",
  "design.error.deck_slide_not_found":
    "That slide is not on the page any more — reload the deck and try again.",
  "design.error.deck_last_slide": "A deck keeps at least one slide.",
  "design.error.edit_reorder_unplaceable":
    "That element cannot be moved next to the one you chose without changing the page layout — ask Mokun to move it.",
  "design.error.edit_align_unplaceable":
    "The selection cannot be aligned here (it needs a flex or grid parent and a direction that fits) — ask Mokun to align it.",
  "design.error.comment_no_anchor": "The comment has no element to pin to.",
  "design.error.comments_full":
    "This page already holds {count} comments — resolve or remove some first.",
  "design.error.handoff_failed": "The files for the app could not be written: {detail}",
  "design.error.request_failed": "The request could not be prepared: {detail}",
  "design.error.send_failed": "The request could not be sent.",
  "design.error.nothing_to_send": "There are no comments to send.",
  "design.warning.layout_pictures_partial":
    "Only {count} of {total} layouts could be rendered to pictures.",
  "design.warning.layout_pictures_failed":
    "The layouts have no pictures: they could not be rendered ({detail}).",
  "design.warning.icons_unsafe": (a) =>
    `${a.count} small SVG ${a.count === 1 ? "picture was" : "pictures were"} left out of the icon set: ${a.count === 1 ? "its file carries" : "their files carry"} scripts, external references, styles or elements that cannot be made safe for a web page.`,
  "design.warning.components_capped":
    "Only the first {count} of {total} shown slides became components.",
  "design.warning.slide_not_converted":
    "Slide {slide} has no component: it could not be converted ({detail}).",
  "design.warning.component_pictures_failed":
    "Components {range} have no pictures: they could not be rendered ({detail}).",
  "design.warning.component_pictures_partial":
    "{count} of {total} components could not be rendered to pictures.",
  "design.warning.code_components_capped":
    "Only the first {count} of {total} components found in the code became components.",
  "design.warning.code_components_described":
    "{count} of {total} components are described from their source, not rendered: {detail}.",
  "design.warning.code_components_dropped":
    "{count} of {total} components are left out: they neither rendered nor have markup to describe ({detail}).",
  "design.warning.code_components_tailwind_config":
    "The Tailwind theme could not be read in full (a config, plugin or v3 sheet was skipped), so custom colors or utilities may be missing.",
  "design.warning.code_components_tailwind_failed":
    "The Tailwind styles could not be compiled, so the components keep only their own CSS: {detail}.",
  "design.warning.native_components_no_picture":
    "{count} of {total} SwiftUI components have a web recreation but no reference picture of the real component: {detail}.",
  "design.warning.vector_pictures":
    "EMF/WMF vector pictures are kept as assets but cannot be shown in an HTML page.",
  "design.warning.font_embedding_restricted":
    "The package embeds {family}, but the font's own license does not allow installing it from a document: no font file was written for it.",
  "design.warning.font_embedding_unsupported":
    "The package embeds {family}, but its font data is compressed or in a format Mokun cannot read: no font file was written for it.",
  "design.warning.figma_no_colors":
    "The Figma file declares no color styles or variables; the colors were read from how its layers use them.",
  "design.warning.figma_fonts_missing":
    "A .fig file does not contain fonts: add the font files for {families} to load them.",
  "design.warning.icon_sheet_failed":
    "Some icons have no picture on the icon sheets: they could not be rendered ({detail})."
} satisfies Record<string, PhraseTemplate>;

export type StatusProseKey = keyof typeof STATUS_PROSE_EN;

/** One language's status prose, complete over every key. */
export type StatusProseTable = { readonly [K in StatusProseKey]: PhraseTemplate };

export const STATUS_PROSE_REQUIRED_ARGS: Partial<Record<StatusProseKey, readonly string[]>> = {
  "progress.running_checks_on": ["count", "page"],
  "progress.round_searching": ["round", "query", "more"],
  "progress.round_reading": ["round", "count", "hosts"],
  "progress.round_coverage": ["round", "count"],
  "design.warning.icons_unsafe": ["count"]
};
