//! Windows taskbar theme for the tray glyph (`SystemUsesLightTheme`).

use super::policy::{parse_reg_dword, windows_tone, Tone};

/// Current glyph tone; a dark taskbar when the registry value cannot be read.
pub fn current_tone() -> Tone {
    windows_tone(read_system_uses_light_theme())
}

#[cfg(windows)]
fn read_system_uses_light_theme() -> Option<bool> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            "/v",
            "SystemUsesLightTheme",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    parse_reg_dword(&String::from_utf8_lossy(&output.stdout))
}

#[cfg(not(windows))]
fn read_system_uses_light_theme() -> Option<bool> {
    let _ = parse_reg_dword;
    None
}
