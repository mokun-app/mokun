use std::path::Path;

use crate::startup_warm::startup_files;

#[test]
fn lists_the_recorded_files_under_the_runtime_root() {
    let root = Path::new("runtime");
    let files = startup_files(
        root,
        "cli-dist/bin.js\nnode_modules/garden-kit/index.js\n\n",
    );
    assert_eq!(
        files,
        vec![
            root.join("cli-dist/bin.js"),
            root.join("node_modules/garden-kit/index.js")
        ]
    );
}

#[test]
fn skips_lines_that_leave_the_root() {
    let root = Path::new("runtime");
    let files = startup_files(
        root,
        "../outside.js\n/etc/hosts\ncli-dist/../../escape.js\n",
    );
    assert!(files.is_empty(), "{files:?}");
}

#[test]
fn reading_a_root_without_a_list_does_nothing() {
    crate::startup_warm::warm(Path::new("no-such-runtime-root"));
}
