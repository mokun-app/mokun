use crate::desktop::fitted_size;

#[test]
fn a_window_that_fits_stays() {
    assert_eq!(fitted_size((2560, 1640), (3840, 2100)), None);
}

#[test]
fn only_the_dimension_that_overflows_shrinks() {
    // 1280 x 820 logical at 200 % on a 1080p screen with a 96 px taskbar.
    assert_eq!(fitted_size((1800, 1640), (1920, 984)), Some((1800, 924)));
    assert_eq!(fitted_size((2560, 900), (1920, 984)), Some((1804, 900)));
}

/// `#rrggbb` of `--mokun-sidebar-background` in a generated palette stylesheet.
fn css_ground(css: &str) -> (u8, u8, u8) {
    let hex = css
        .lines()
        .find_map(|line| line.trim().strip_prefix("--mokun-sidebar-background: #"))
        .expect("sidebar background in the palette css")
        .trim_end_matches(';');
    let byte = |at: usize| u8::from_str_radix(&hex[at..at + 2], 16).expect("hex");
    (byte(0), byte(2), byte(4))
}

#[test]
fn the_window_ground_is_the_palette_sidebar_background() {
    use crate::desktop::{window_ground, DARK_GROUND, LIGHT_GROUND};
    assert_eq!(
        LIGHT_GROUND,
        css_ground(include_str!(
            "../../src/ui/theme/palette-light.generated.css"
        ))
    );
    assert_eq!(
        DARK_GROUND,
        css_ground(include_str!(
            "../../src/ui/theme/palette-dark.generated.css"
        ))
    );
    assert_eq!(window_ground(tauri::Theme::Dark), DARK_GROUND);
    assert_eq!(window_ground(tauri::Theme::Light), LIGHT_GROUND);
}

/// The Windows config merges over `tauri.conf.json` and replaces its window list whole, so its
/// main window must be the base window plus `transparent` (the Mica backdrop), nothing else.
#[test]
fn the_windows_main_window_is_the_base_window_made_transparent() {
    let window = |text: &str| {
        let config: serde_json::Value = serde_json::from_str(text).expect("config json");
        config["app"]["windows"][0].clone()
    };
    let mut base = window(include_str!("../tauri.conf.json"));
    let windows = window(include_str!("../tauri.windows.conf.json"));
    base["transparent"] = serde_json::Value::Bool(true);
    assert_eq!(windows, base);
}
