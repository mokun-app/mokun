//! The OS opener is handed web links and mail drafts, nothing else.

use super::shell_commands::external_scheme_allowed;

#[test]
fn allows_web_and_mailto_schemes() {
    for scheme in ["http", "https", "HTTPS", "mailto", "MailTo"] {
        assert!(external_scheme_allowed(scheme), "{scheme}");
    }
}

#[test]
fn refuses_filesystem_and_custom_schemes() {
    for scheme in ["file", "javascript", "data", "tel", "mokun-design", "ssh"] {
        assert!(!external_scheme_allowed(scheme), "{scheme}");
    }
}
