use std::time::{Duration, Instant};

use crate::phone_keep::{PhoneKept, PHONE_KEEP};

#[test]
fn a_wake_keeps_the_runtime_for_the_window_and_a_new_wake_renews_it() {
    let start = Instant::now();
    let mut kept = PhoneKept::default();
    kept.wake("/repo", start, 4);
    assert!(!kept.expire(start + PHONE_KEEP - Duration::from_secs(1)));
    kept.wake("/repo/", start + Duration::from_secs(60), 4);
    assert_eq!(kept.paths(), vec!["/repo/".to_owned()]);
    assert!(!kept.expire(start + PHONE_KEEP));
    assert!(kept.expire(start + PHONE_KEEP + Duration::from_secs(60)));
    assert!(kept.paths().is_empty());
}

#[test]
fn the_slots_bound_drops_the_least_recently_woken() {
    let now = Instant::now();
    let mut kept = PhoneKept::default();
    for path in ["/a", "/b", "/c"] {
        kept.wake(path, now, 3);
    }
    assert_eq!(kept.paths(), vec!["/b".to_owned(), "/c".to_owned()]);
    kept.wake("/b", now, 3);
    assert_eq!(kept.paths(), vec!["/c".to_owned(), "/b".to_owned()]);
    // A pool of one still keeps the newest.
    kept.wake("/d", now, 1);
    assert_eq!(kept.paths(), vec!["/d".to_owned()]);
}

#[test]
fn stopping_the_companion_forgets_every_phone_runtime() {
    let mut kept = PhoneKept::default();
    kept.wake("/a", Instant::now(), 4);
    kept.clear();
    assert!(kept.paths().is_empty());
}
