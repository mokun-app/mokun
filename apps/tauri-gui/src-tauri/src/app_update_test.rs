use mokun_install::Release;

use crate::app_update::shown_version;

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
