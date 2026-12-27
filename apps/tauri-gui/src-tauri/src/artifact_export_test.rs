//! Export single-flight and cancellation.

use crate::artifact_export::ExportJobs;
use crate::artifact_preview::ExportOptions;

#[test]
fn one_export_runs_at_a_time_and_the_slot_frees_itself() {
    let jobs = ExportJobs::default();
    let first = jobs.claim().expect("first export");
    assert!(jobs.claim().is_err(), "a second export waits");
    drop(first);
    assert!(jobs.claim().is_ok(), "the slot is free again");
}

#[tokio::test]
async fn cancel_reaches_the_export_in_flight_even_before_it_waits() {
    let jobs = ExportJobs::default();
    assert!(!jobs.cancel(), "nothing runs");
    let slot = jobs.claim().expect("export");
    assert!(jobs.cancel());
    tokio::time::timeout(std::time::Duration::from_secs(2), slot.cancel.notified())
        .await
        .expect("a cancel sent while the save dialog was open still lands");
}

#[test]
fn recording_options_stay_within_what_the_runtime_takes() {
    let ok = ExportOptions {
        duration: Some(10),
        fps: Some(30),
        device: Some("phone".to_owned()),
    };
    assert_eq!(ok.clone().validated(), Ok(ok));
    assert!(ExportOptions::default().validated().is_ok());
    for bad in [
        ExportOptions {
            duration: Some(121),
            ..ExportOptions::default()
        },
        ExportOptions {
            fps: Some(0),
            ..ExportOptions::default()
        },
        ExportOptions {
            fps: Some(61),
            ..ExportOptions::default()
        },
        ExportOptions {
            device: Some("watch".to_owned()),
            ..ExportOptions::default()
        },
    ] {
        assert!(bad.clone().validated().is_err(), "{bad:?}");
    }
}
