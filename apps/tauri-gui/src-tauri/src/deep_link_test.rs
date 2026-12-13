use crate::deep_link::{app_links_in, is_app_link, DeepLinkState};

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|arg| (*arg).to_owned()).collect()
}

#[test]
fn only_links_of_the_app_scheme_count() {
    assert!(is_app_link("mokun://agent/run?name=morning"));
    assert!(is_app_link("MOKUN://agent/run"));
    assert!(!is_app_link("https://example.com/mokun://"));
    assert!(!is_app_link("mokun:agent"));
    assert!(!is_app_link("mokun"));
    assert!(!is_app_link(""));
    // A multi-byte character at the cut point is not a link and does not panic.
    assert!(!is_app_link("mokuné//agent"));
}

#[test]
fn a_second_launch_hands_over_its_link_among_the_arguments() {
    let found = app_links_in(args(&[
        "mokun",
        "--background",
        "mokun://agent/run?name=a",
        "x",
    ]));
    assert_eq!(found, args(&["mokun://agent/run?name=a"]));
    assert!(app_links_in(args(&["mokun"])).is_empty());
}

#[test]
fn links_wait_until_the_webview_drains_then_go_out_at_once() {
    let state = DeepLinkState::default();
    assert_eq!(state.route("mokun://agent/run?name=a".into()), None);
    assert_eq!(state.route("mokun://agent/run?name=b".into()), None);
    assert_eq!(
        state.drain(),
        args(&["mokun://agent/run?name=a", "mokun://agent/run?name=b"])
    );
    // Nothing is delivered twice: after the drain a link is an event, not a queue entry.
    assert_eq!(
        state.route("mokun://agent/run?name=c".into()),
        Some("mokun://agent/run?name=c".to_owned())
    );
    assert!(state.drain().is_empty());
}

#[test]
fn a_reloading_webview_makes_links_wait_again() {
    let state = DeepLinkState::default();
    state.drain();
    assert!(state.route("mokun://agent/run?name=a".into()).is_some());
    state.rearm();
    assert_eq!(state.route("mokun://agent/run?name=b".into()), None);
    assert_eq!(state.drain(), args(&["mokun://agent/run?name=b"]));
}

#[test]
fn the_waiting_queue_is_bounded_and_drops_the_oldest() {
    let state = DeepLinkState::default();
    for index in 0..40 {
        state.route(format!("mokun://agent/run?name=a{index}"));
    }
    let waiting = state.drain();
    assert_eq!(waiting.len(), 16);
    assert_eq!(
        waiting.last().map(String::as_str),
        Some("mokun://agent/run?name=a39")
    );
    assert_eq!(
        waiting.first().map(String::as_str),
        Some("mokun://agent/run?name=a24")
    );
}
