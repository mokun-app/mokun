//! Launch-time flags the webview cannot read itself: the process arguments and
//! environment. Native code only reports them; what onboarding does with the
//! flag is the client's business.

use serde::Serialize;

const ONBOARDING_ARG: &str = "--onboarding";
const ONBOARDING_ENV: &str = "MOKUN_ONBOARDING";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchFlags {
    /// Show first-run onboarding although it was completed before.
    pub onboarding: bool,
}

/// `--onboarding` on the command line, or `MOKUN_ONBOARDING` set to anything
/// but empty / `0` / `false`.
pub fn launch_flags_from(args: impl IntoIterator<Item = String>, env: Option<&str>) -> LaunchFlags {
    let by_env = env.is_some_and(|value| {
        let value = value.trim();
        !(value.is_empty() || value == "0" || value.eq_ignore_ascii_case("false"))
    });
    LaunchFlags {
        onboarding: by_env || args.into_iter().any(|arg| arg == ONBOARDING_ARG),
    }
}

#[tauri::command]
pub fn get_launch_flags() -> LaunchFlags {
    launch_flags_from(
        std::env::args(),
        std::env::var(ONBOARDING_ENV).ok().as_deref(),
    )
}
