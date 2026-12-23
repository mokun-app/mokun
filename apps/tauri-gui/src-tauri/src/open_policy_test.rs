use std::path::Path;

use crate::open_policy::opens_with_system;

#[test]
fn documents_and_media_open_with_their_app() {
    for name in ["report.pdf", "Chart.PNG", "notes.md", "sheet.xlsx"] {
        assert!(opens_with_system(Path::new(name)), "{name}");
    }
}

#[test]
fn anything_the_system_could_run_is_only_revealed() {
    for name in [
        "setup.exe",
        "run.bat",
        "run.cmd",
        "build.ps1",
        "tool.js",
        "tool.py",
        "job.sh",
        "app.desktop",
        "page.html",
        "macro.docm",
        "shortcut.lnk",
        "binary",
        ".bashrc",
    ] {
        assert!(!opens_with_system(Path::new(name)), "{name}");
    }
}

#[test]
fn a_folder_opens_in_the_file_manager() {
    assert!(opens_with_system(&std::env::temp_dir()));
}
