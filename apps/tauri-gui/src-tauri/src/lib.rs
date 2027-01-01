//! Mokun Tauri desktop shell.
//!
//! Thin native layer only: sidecar process lifecycle, authenticated HTTP/WS
//! transport, OS credential storage, and scoped artifact preview resources.
//! Agent, tool, memory, session, and presentation policy all stay in
//! `packages/runtime` — this crate never re-implements them.

mod app_builder;
mod app_state;
pub mod app_update;
mod artifact_commands;
pub mod artifact_export;
pub mod artifact_preview;
mod audio_input;
mod browser_pane_files;
mod chat_attachments;
mod chat_projects;
pub mod companion;
mod companion_admin;
mod companion_answer;
mod companion_wake;
mod crash_log;
mod credential_commands;
pub mod credentials;
pub mod credentials_local;
pub mod deep_link;
mod design_handoff;
pub mod design_preview;
mod design_sources;
pub mod desktop;
pub mod diagnostics_export;
mod file_open;
mod grant_actions;
mod grants;
pub mod host_time_zone;
mod import_assistants;
mod indexed_roots;
mod install_layout;
pub mod keep_alive;
mod keep_alive_handover;
mod keep_alive_tray;
pub mod key_seed;
mod launch_flags;
mod managed_paths;
pub mod mcp_app_view;
mod mcp_bundle;
pub mod media_permission;
pub mod media_stream;
mod model_folders;
mod open_source_licenses;
mod package_commands;
pub mod pdf_export;
mod phone_keep;
pub mod process;
#[cfg(unix)]
mod process_linux;
#[cfg(windows)]
mod process_windows;
mod project_addressing;
pub mod ready_line;
pub mod recent_workspaces;
mod renderer_paths;
mod runtime_actions;
pub mod runtime_connection;
mod runtime_lifecycle;
pub mod runtime_log;
pub mod runtime_pool;
mod runtime_stderr;
mod runtime_successor;
mod save_binary;
mod save_dialogs;
mod scheme_responses;
mod settings_secrets;
mod setup_share;
mod shell_commands;
pub mod sidecar;
pub mod speech_bridge;
pub mod startup_warm;
pub mod terminal_runtimes;
pub mod tray;
pub mod window_menu;
mod workspace_commands;

#[cfg(test)]
mod app_state_test;
#[cfg(test)]
mod app_update_test;
#[cfg(test)]
mod artifact_export_test;
#[cfg(test)]
mod artifact_preview_test;
#[cfg(test)]
mod audio_input_test;
#[cfg(test)]
mod browser_pane_files_test;
#[cfg(test)]
mod chat_attachments_test;
#[cfg(test)]
mod chat_projects_test;
#[cfg(test)]
mod command_permissions_test;
#[cfg(test)]
mod companion_test;
#[cfg(test)]
mod companion_wake_test;
#[cfg(test)]
mod credentials_test;
#[cfg(test)]
mod deep_link_test;
#[cfg(test)]
mod design_handoff_test;
#[cfg(test)]
mod design_preview_test;
#[cfg(test)]
mod design_sources_test;
#[cfg(test)]
mod desktop_test;
#[cfg(test)]
mod external_url_test;
#[cfg(test)]
mod file_open_test;
#[cfg(test)]
mod host_time_zone_test;
#[cfg(test)]
mod import_assistants_test;
#[cfg(test)]
mod indexed_roots_test;
#[cfg(test)]
mod install_layout_test;
#[cfg(test)]
mod keep_alive_handover_test;
#[cfg(test)]
mod keep_alive_test;
#[cfg(test)]
mod key_seed_test;
#[cfg(test)]
mod launch_flags_test;
#[cfg(test)]
mod mcp_app_view_test;
#[cfg(test)]
mod media_permission_test;
#[cfg(test)]
mod media_stream_test;
#[cfg(test)]
mod model_folders_test;
#[cfg(test)]
mod open_source_licenses_test;
#[cfg(test)]
mod phone_keep_test;
#[cfg(test)]
mod project_addressing_test;
#[cfg(test)]
mod ready_line_test;
#[cfg(test)]
mod renderer_paths_test;
#[cfg(test)]
mod runtime_connection_test;
#[cfg(test)]
mod runtime_log_test;
#[cfg(test)]
mod runtime_pool_test;
#[cfg(test)]
mod runtime_stderr_test;
#[cfg(test)]
mod runtime_successor_test;
#[cfg(test)]
mod save_binary_test;
#[cfg(test)]
mod settings_secret_injection_test;
#[cfg(test)]
mod sidecar_test;
#[cfg(test)]
mod speech_bridge_test;
#[cfg(test)]
mod startup_warm_test;
#[cfg(test)]
mod terminal_runtimes_test;
#[cfg(test)]
mod window_menu_test;

pub(crate) use app_state::run_blocking;
pub use app_state::AppState;
pub use credential_commands::CredentialStatus;
pub(crate) use grants::{consume_grant, grant_ttl, PathGrant};
pub use grants::{FilePickerOptions, GrantPurpose, SelectedPathGrant};
pub(crate) use managed_paths::ensure_managed_path;
pub(crate) use runtime_actions::resolve_project_root;
pub(crate) use runtime_lifecycle::spawn_owned_runtime;
pub use save_dialogs::SaveTextOptions;
pub use shell_commands::ClientCapabilities;

/// Every command the webview may invoke. The list stays in this file:
/// `command_permissions_test` reads it here.
macro_rules! native_commands {
    () => {
        tauri::generate_handler![
            runtime_lifecycle::connect_runtime,
            runtime_actions::execute_runtime_action,
            runtime_actions::cancel_runtime_action,
            deep_link::take_pending_deep_links,
            artifact_commands::read_browser_pane_frame,
            speech_bridge::speech_stream_open,
            speech_bridge::speech_stream_cancel,
            speech_bridge::speech_talk_audio,
            speech_bridge::speech_dictate,
            audio_input::microphone_list,
            audio_input::microphone_start,
            audio_input::microphone_stop,
            grant_actions::attach_project_document_from_grant,
            grant_actions::attach_project_read_only_path_from_grant,
            grant_actions::get_folder_index_plan_from_grant,
            grant_actions::import_design_system_from_grant,
            grant_actions::prepare_design_system_setup_from_grants,
            design_handoff::prepare_design_handoff_into_workspace,
            design_sources::link_design_repository,
            grant_actions::set_working_folder_from_grant,
            model_folders::use_model_folder_from_grant,
            model_folders::use_listed_model_folder,
            model_folders::open_model_folder,
            model_folders::show_model_file,
            chat_attachments::show_chat_attachment_picker,
            chat_attachments::attach_chat_file_from_grant,
            chat_attachments::attach_brief_file_from_grant,
            chat_attachments::add_project_library_file_from_grant,
            browser_pane_files::answer_browser_file_prompt,
            shell_commands::open_external_url,
            runtime_actions::disconnect_runtime,
            runtime_lifecycle::stop_runtime,
            shell_commands::get_desktop_capabilities,
            desktop::set_window_ground_theme,
            window_menu::show_window_system_menu,
            app_update::app_update_status,
            app_update::app_update_check,
            app_update::app_update_restart,
            launch_flags::get_launch_flags,
            grants::show_file_picker,
            save_dialogs::save_text_file,
            save_binary::save_binary_file,
            open_source_licenses::open_source_licenses_info,
            open_source_licenses::open_source_licenses_chunk,
            open_source_licenses::open_source_licenses_search,
            save_dialogs::save_pdf_file,
            package_commands::install_skill_from_grant,
            mcp_bundle::preview_mcp_bundle_from_grant,
            mcp_bundle::install_mcp_bundle,
            package_commands::export_skill_to_save_dialog,
            package_commands::export_mokun_backup_to_save_dialog,
            package_commands::import_mokun_backup_from_grant,
            setup_share::export_setup_bundle_to_save_dialog,
            setup_share::preview_setup_bundle_from_grant,
            setup_share::import_setup_bundle_from_grant,
            import_assistants::preview_import_from_picker,
            import_assistants::preview_import_from_drop,
            import_assistants::forget_import_paths,
            workspace_commands::prepare_chat_workspace,
            workspace_commands::list_recent_workspaces,
            keep_alive::set_keep_alive_workspaces,
            runtime_pool::probe_workspace_runtimes,
            runtime_pool::busy::probe_running_work,
            runtime_pool::sleep_workspace_runtime,
            terminal_runtimes::terminal_action,
            recent_workspaces::resolve_folder_paths,
            keep_alive_tray::background_chat_status,
            keep_alive_tray::background_chat_action,
            workspace_commands::list_chat_project_recents,
            workspace_commands::open_recent_workspace,
            workspace_commands::remove_recent_workspace,
            workspace_commands::reveal_workspace,
            managed_paths::open_managed_path,
            file_open::open_page_in_browser,
            file_open::open_project_file,
            managed_paths::save_managed_file_copy,
            artifact_export::save_artifact_export,
            artifact_export::cancel_artifact_export,
            diagnostics_export::save_diagnostics_export,
            grants::open_selected_path,
            artifact_commands::prepare_artifact_preview,
            artifact_commands::read_artifact_preview,
            artifact_commands::close_artifact_preview,
            mcp_app_view::stage_mcp_app_view,
            mcp_app_view::release_mcp_app_view,
            design_preview::stage_design_preview,
            design_preview::release_design_preview,
            managed_paths::stage_media_stream,
            managed_paths::release_media_stream,
            credential_commands::credential_status,
            credential_commands::set_credential,
            credential_commands::clear_credential,
            companion::companion_status,
            companion::companion_set_enabled,
            companion::companion_set_port,
            companion::companion_set_network_access,
            companion::companion_new_pairing,
            companion::companion_revoke_device,
            companion::companion_revoke_all,
            companion::companion_set_allow_code_chats,
            companion::companion_pairing_link,
            host_time_zone::set_host_time_zone,
            tray::tray_update,
            tray::tray_status,
            tray::tray_quit,
            tray::tray_quit_cancel,
            tray::tray_set_unsaved,
            tray::autostart_status,
            tray::autostart_set,
        ]
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    app_builder::builder()
        .invoke_handler(native_commands!())
        .build(tauri::generate_context!())
        .expect("error while building the Mokun Tauri application")
        .run(app_builder::handle_run_event);
}
