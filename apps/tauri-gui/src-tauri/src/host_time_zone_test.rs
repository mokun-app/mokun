use crate::host_time_zone::{current, remember, time_zone_header};

#[test]
fn header_value_accepts_iana_names_only() {
    assert_eq!(
        time_zone_header(Some("Europe/Berlin")),
        Some("Europe/Berlin")
    );
    assert_eq!(time_zone_header(Some(" UTC ")), Some("UTC"));
    assert_eq!(time_zone_header(Some("Etc/GMT+5")), Some("Etc/GMT+5"));
    assert_eq!(
        time_zone_header(Some("America/Argentina/Buenos_Aires")),
        Some("America/Argentina/Buenos_Aires")
    );
    assert_eq!(time_zone_header(Some("")), None);
    assert_eq!(time_zone_header(Some("   ")), None);
    assert_eq!(time_zone_header(None), None);
    assert_eq!(
        time_zone_header(Some("Europe/Berlin\r\nX-Mokun-Token: x")),
        None
    );
    assert_eq!(time_zone_header(Some("Europe Berlin")), None);
    assert_eq!(time_zone_header(Some(&"A".repeat(65))), None);
}

#[test]
fn the_last_usable_zone_is_the_one_sent() {
    // One test owns the process-wide value: parallel tests would race on it.
    assert!(remember("Asia/Tokyo"));
    assert_eq!(current().as_deref(), Some("Asia/Tokyo"));
    assert!(!remember("not a zone!"));
    assert_eq!(current().as_deref(), Some("Asia/Tokyo"));
    assert!(remember(" Europe/Berlin "));
    assert_eq!(current().as_deref(), Some("Europe/Berlin"));
}
