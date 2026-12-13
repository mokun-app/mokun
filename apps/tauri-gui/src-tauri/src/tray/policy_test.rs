use super::policy::*;

#[test]
fn macos_has_no_tray_windows_always_does() {
    assert_eq!(tray_mode(Platform::Macos, true), TrayMode::Unsupported);
    assert_eq!(tray_mode(Platform::Windows, true), TrayMode::Tray);
}

#[test]
fn a_tray_that_cannot_be_created_means_minimize_on_every_platform() {
    assert_eq!(tray_mode(Platform::Windows, false), TrayMode::Minimize);
    assert_eq!(tray_mode(Platform::Linux, false), TrayMode::Minimize);
}

#[test]
fn a_hidden_window_comes_back_whenever_no_tray_is_shown() {
    // Tray removed (keep-alive ended) or never shown, window hidden: show it.
    assert_eq!(window_step(false, false, false, false), WindowStep::Show);
    assert_eq!(
        window_step(true, false, false, false),
        WindowStep::ShowMinimized
    );
    // Nothing hidden, nothing to do.
    assert_eq!(window_step(false, false, false, true), WindowStep::Leave);
    assert_eq!(window_step(true, false, false, true), WindowStep::Leave);
    // With the tray in place a hidden window is the tray's business.
    assert_eq!(window_step(true, true, false, false), WindowStep::Leave);
}

#[test]
fn an_autostarted_launch_goes_to_the_tray_or_the_taskbar_only_while_kept_alive() {
    assert_eq!(window_step(true, true, true, true), WindowStep::Hide);
    assert_eq!(window_step(true, false, true, true), WindowStep::Minimize);
    assert_eq!(window_step(false, false, true, true), WindowStep::Show);
}

#[test]
fn linux_needs_a_registered_host() {
    assert_eq!(tray_mode(Platform::Linux, true), TrayMode::Tray);
    assert_eq!(tray_mode(Platform::Linux, false), TrayMode::Minimize);
}

#[test]
fn closing_quits_unless_keep_alive_holds() {
    for mode in [TrayMode::Tray, TrayMode::Minimize, TrayMode::Unsupported] {
        assert_eq!(close_action(false, mode), CloseAction::Quit);
    }
    assert_eq!(close_action(true, TrayMode::Tray), CloseAction::HideToTray);
    assert_eq!(
        close_action(true, TrayMode::Minimize),
        CloseAction::Minimize
    );
    assert_eq!(close_action(true, TrayMode::Unsupported), CloseAction::Quit);
}

#[test]
fn the_app_stays_for_keep_alive_a_waiting_run_or_a_global_pause() {
    assert!(!stays_alive(false, false, false));
    assert!(stays_alive(true, false, false));
    // A waiting run and "all agents paused" keep the tray even when the runtime reports no keep-alive,
    // so "Resume" and the waiting card stay reachable.
    assert!(stays_alive(false, true, false));
    assert!(stays_alive(false, false, true));
    assert_eq!(
        close_action(stays_alive(false, false, true), TrayMode::Tray),
        CloseAction::HideToTray
    );
    assert!(prevent_exit(
        stays_alive(false, true, false),
        TrayMode::Minimize,
        false
    ));
}

#[test]
fn exit_is_prevented_only_for_the_implicit_last_window_exit() {
    assert!(prevent_exit(true, TrayMode::Tray, false));
    assert!(prevent_exit(true, TrayMode::Minimize, false));
    assert!(!prevent_exit(true, TrayMode::Tray, true));
    assert!(!prevent_exit(false, TrayMode::Tray, false));
    assert!(!prevent_exit(true, TrayMode::Unsupported, false));
}

#[test]
fn windows_tone_follows_the_taskbar_theme() {
    assert_eq!(windows_tone(Some(true)), Tone::Black);
    assert_eq!(windows_tone(Some(false)), Tone::White);
    assert_eq!(windows_tone(None), Tone::White);
}

#[test]
fn pixmap_is_white_unless_a_light_scheme_meets_a_light_panel() {
    assert_eq!(pixmap_tone(Some(2), "KDE"), Tone::Black);
    assert_eq!(pixmap_tone(Some(2), "X-Cinnamon"), Tone::Black);
    assert_eq!(pixmap_tone(Some(2), "ubuntu:GNOME"), Tone::White);
    assert_eq!(pixmap_tone(Some(2), "Pantheon"), Tone::White);
    assert_eq!(pixmap_tone(Some(1), "KDE"), Tone::White);
    assert_eq!(pixmap_tone(Some(0), "KDE"), Tone::White);
    assert_eq!(pixmap_tone(None, ""), Tone::White);
}

#[test]
fn registry_output_is_parsed() {
    let light =
        "\r\nHKEY_CURRENT_USER\\Software\\X\r\n    SystemUsesLightTheme    REG_DWORD    0x1\r\n";
    let dark = "    SystemUsesLightTheme    REG_DWORD    0x0\n";
    assert_eq!(parse_reg_dword(light), Some(true));
    assert_eq!(parse_reg_dword(dark), Some(false));
    assert_eq!(
        parse_reg_dword("ERROR: unable to find the specified registry key"),
        None
    );
}

#[test]
fn frames_follow_display_scale() {
    assert_eq!(target_pixels(Platform::Windows, 1.0), 16);
    assert_eq!(target_pixels(Platform::Windows, 1.5), 24);
    assert_eq!(target_pixels(Platform::Windows, 2.0), 32);
    assert_eq!(target_pixels(Platform::Linux, 2.0), 48);
    assert_eq!(nearest_frame(16), 16);
    assert_eq!(nearest_frame(22), 24);
    assert_eq!(nearest_frame(36), 40);
    assert_eq!(nearest_frame(200), 96);
}

#[test]
fn embedded_frames_decode_for_every_tone() {
    use super::icons::decode_rgba;
    for attention in [false, true] {
        for tone in [Tone::Black, Tone::White] {
            for pixels in FRAME_PIXELS {
                let (rgba, width, height) =
                    decode_rgba(attention, tone, pixels).expect("frame decodes");
                assert_eq!((width, height), (pixels, pixels));
                assert_eq!(rgba.len(), (pixels * pixels * 4) as usize);
            }
        }
    }
}

#[test]
fn argb_puts_alpha_first() {
    assert_eq!(
        super::icons::rgba_to_argb(&[1, 2, 3, 4, 5, 6, 7, 8]),
        vec![4, 1, 2, 3, 8, 5, 6, 7]
    );
}

#[test]
fn a_portal_answer_is_on_only_when_granted_and_said_so() {
    assert_eq!(
        portal_answer(0, Some(true), Some(true)),
        PortalAnswer {
            background: true,
            autostart: true
        }
    );
    assert_eq!(
        portal_answer(0, Some(true), None),
        PortalAnswer {
            background: true,
            autostart: false
        }
    );
    for response in [1, 2] {
        assert_eq!(
            portal_answer(response, Some(true), Some(true)),
            PortalAnswer {
                background: false,
                autostart: false
            }
        );
    }
}

#[test]
fn menu_labels_keep_a_literal_ampersand() {
    assert_eq!(escape_mnemonic("Q&A digest"), "Q&&A digest");
    assert_eq!(escape_mnemonic("plain"), "plain");
    assert_eq!(escape_mnemonic("&&"), "&&&&");
}

#[test]
fn a_background_launch_is_told_by_its_flag() {
    assert!(is_background_launch(["mokun", "--background"]));
    assert!(!is_background_launch(["mokun", "mokun://agent/run?name=a"]));
    assert!(!is_background_launch(Vec::<String>::new()));
}

#[test]
fn the_notice_marker_is_written_only_after_the_notice_was_shown() {
    let dir = std::env::temp_dir().join(format!("mokun-show-once-{}", std::process::id()));
    let marker = dir.join("notice");
    let _ = std::fs::remove_dir_all(&dir);
    assert!(!show_once(&marker, || false));
    assert!(!marker.exists());
    assert!(show_once(&marker, || true));
    assert!(marker.exists());
    assert!(!show_once(&marker, || panic!("shown twice")));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn the_portal_starts_this_executable_in_the_background() {
    assert_eq!(
        portal_commandline("/app/bin/mokun"),
        vec!["/app/bin/mokun".to_owned(), "--background".to_owned()]
    );
}

#[test]
fn quit_asks_only_while_scheduled_agents_would_stop() {
    let open = UnsavedGate::Open;
    // Scheduled agents, a window to ask in, not asked yet: ask.
    assert_eq!(quit_step(true, false, open, true, false), QuitStep::Confirm);
    // Nothing is scheduled, or everything is paused anyway: no prompt.
    assert_eq!(quit_step(false, false, open, true, false), QuitStep::Exit);
    assert_eq!(quit_step(true, true, open, true, false), QuitStep::Exit);
    // No window to ask in, or the question already stands unanswered: Quit is not held back.
    assert_eq!(quit_step(true, false, open, false, false), QuitStep::Exit);
    assert_eq!(quit_step(true, false, open, true, true), QuitStep::Exit);
}

#[test]
fn unsaved_edits_hold_a_quit_until_answered_and_never_hang_it() {
    assert_eq!(unsaved_gate(true, true, 0), UnsavedGate::Ask);
    // A double click on close arrives before the dialog: asked again, not let through.
    assert_eq!(unsaved_gate(true, true, 1), UnsavedGate::Ask);
    // A webview that stays silent cannot hold the exit.
    assert_eq!(
        unsaved_gate(true, true, UNSAVED_ASK_LIMIT),
        UnsavedGate::Escape
    );
    assert_eq!(unsaved_gate(false, true, 0), UnsavedGate::Open);
    assert_eq!(unsaved_gate(true, false, 0), UnsavedGate::Open);
    assert_eq!(
        quit_step(false, false, UnsavedGate::Ask, true, false),
        QuitStep::ConfirmUnsaved
    );
    // Unsaved wins over the agents question, which the dialog then names itself.
    assert_eq!(
        quit_step(true, false, UnsavedGate::Ask, true, false),
        QuitStep::ConfirmUnsaved
    );
    assert_eq!(
        quit_step(true, false, UnsavedGate::Escape, true, false),
        QuitStep::Exit
    );
    assert!(agents_stop(true, false));
    assert!(!agents_stop(true, true));
}

#[test]
fn a_window_close_asks_about_unsaved_edits_only_when_it_ends_the_process() {
    assert_eq!(
        close_unsaved_gate(CloseAction::Quit, UnsavedGate::Ask),
        UnsavedGate::Ask
    );
    assert_eq!(
        close_unsaved_gate(CloseAction::Quit, UnsavedGate::Escape),
        UnsavedGate::Escape
    );
    // Hiding or minimizing keeps the webview and its buffers.
    assert_eq!(
        close_unsaved_gate(CloseAction::HideToTray, UnsavedGate::Ask),
        UnsavedGate::Open
    );
    assert_eq!(
        close_unsaved_gate(CloseAction::Minimize, UnsavedGate::Ask),
        UnsavedGate::Open
    );
}
