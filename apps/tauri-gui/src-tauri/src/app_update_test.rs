use mokun_install::Release;

use crate::app_update::{ready_status, shown_version, UpdateStatus};

fn release(version: &str, build: u64) -> Release {
    Release {
        schema: 1,
        product: "Mokun".into(),
        version: version.into(),
        build,
        commit: "abc".into(),
        target: "aarch64-pc-windows-msvc".into(),
        exe: "Mokun.exe".into(),
        components: vec![],
        notes: None,
    }
}

#[test]
fn a_new_version_shows_alone_and_a_rebuild_shows_its_build() {
    assert_eq!(
        shown_version(&release("0.2.0", 9), &release("0.1.0", 5)),
        "0.2.0"
    );
    assert_eq!(
        shown_version(&release("0.1.0", 9), &release("0.1.0", 5)),
        "0.1.0 (9)"
    );
}

#[test]
fn a_ready_update_carries_the_notes_of_its_release() {
    let mut next = release("0.2.0", 9);
    next.notes = Some("## Fixed\n\n- A thing".into());
    let status = ready_status(&next, &release("0.1.0", 5));
    assert_eq!(
        status,
        UpdateStatus::Ready {
            version: "0.2.0".into(),
            notes: Some("## Fixed\n\n- A thing".into()),
        }
    );
    let json = serde_json::to_value(&status).unwrap();
    assert_eq!(json["state"], "ready");
    assert_eq!(json["notes"], "## Fixed\n\n- A thing");
}

#[test]
fn a_release_without_notes_reports_null_notes() {
    let status = ready_status(&release("0.2.0", 9), &release("0.1.0", 5));
    assert_eq!(
        serde_json::to_value(&status).unwrap()["notes"],
        serde_json::Value::Null
    );
}
