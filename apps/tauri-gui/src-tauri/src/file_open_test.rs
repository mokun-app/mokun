//! Opening a path: which files each rule may launch, and the page copy.

use std::fs;
use std::path::{Path, PathBuf};

use crate::file_open::{
    guarded_page, is_page, link_may_launch, project_may_launch, project_path, sweep_page_copies,
    write_page_copy, PAGE_COPY_POLICY,
};

fn temp_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mokun-open-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn file(dir: &Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, b"sample").expect("write");
    path
}

#[test]
fn a_named_path_launches_only_folders_and_documents() {
    let dir = temp_dir();
    for name in [
        "a.pdf", "b.PNG", "c.docx", "d.csv", "e.mp4", "f.txt", "g.md",
    ] {
        assert!(link_may_launch(&file(&dir, name)), "{name}");
    }
    for name in [
        "run.sh",
        "tool.py",
        "setup.exe",
        "page.html",
        "logo.svg",
        "macro.xlsm",
        "archive.zip",
        "Makefile",
    ] {
        assert!(!link_may_launch(&file(&dir, name)), "{name}");
    }
    assert!(link_may_launch(&dir));
    assert!(!link_may_launch(&dir.join("missing.pdf")));
    assert!(is_page(&dir.join("page.HTM")) && !is_page(&dir.join("logo.svg")));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn a_project_file_opens_unless_the_system_would_run_it() {
    let dir = temp_dir();
    for name in [
        "page.html",
        "main.rs",
        "tool.py",
        "run.sh",
        "logo.svg",
        "data.bin",
        "Makefile",
    ] {
        assert!(project_may_launch(&file(&dir, name)), "{name}");
    }
    for name in [
        "setup.EXE",
        "a.msi",
        "b.bat",
        "c.cmd",
        "d.desktop",
        "e.jar",
        "f.lnk",
    ] {
        assert!(!project_may_launch(&file(&dir, name)), "{name}");
    }
    let bundle = dir.join("Tool.app");
    fs::create_dir_all(&bundle).expect("dir");
    assert!(!project_may_launch(&bundle));
    fs::remove_dir_all(dir).ok();
}

#[cfg(unix)]
#[test]
fn an_executable_bit_keeps_a_file_from_launching() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir();
    let run = |name: &str| {
        let path = file(&dir, name);
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).expect("chmod");
        path
    };
    // A project's own document opens from the explorer; a named path never launches with the bit.
    for name in ["report.pdf", "brief.DOCX", "notes.txt"] {
        let document = run(name);
        assert!(project_may_launch(&document), "{name}");
        assert!(!link_may_launch(&document), "{name}");
    }
    for name in ["run.sh", "Makefile", "data.bin", "setup.exe"] {
        let other = run(name);
        assert!(!project_may_launch(&other), "{name}");
        assert!(!link_may_launch(&other), "{name}");
    }
    fs::remove_dir_all(dir).ok();
}

#[test]
fn a_project_path_stays_in_a_project_folder_and_out_of_the_data_folder() {
    let dir = fs::canonicalize(temp_dir()).expect("canonical");
    let (project, data) = (dir.join("project"), dir.join("project/data"));
    fs::create_dir_all(&data).expect("dirs");
    let inside = file(&project, "a.rs");
    let outside = file(&dir, "b.rs");
    let generated = file(&data, "c.rs");
    let roots = [project.clone()];
    assert_eq!(project_path(&inside, &roots, &data), Some(inside.clone()));
    assert_eq!(project_path(&outside, &roots, &data), None);
    assert_eq!(project_path(&project.join("../b.rs"), &roots, &data), None);
    assert_eq!(project_path(&generated, &roots, &data), None);
    fs::remove_dir_all(dir).ok();
}

fn guarded(html: &str) -> String {
    String::from_utf8(guarded_page(html.as_bytes()).expect("guarded")).expect("utf8")
}

#[test]
fn the_policy_comes_before_anything_that_could_run() {
    let meta =
        format!("<meta http-equiv=\"Content-Security-Policy\" content=\"{PAGE_COPY_POLICY}\">");
    assert_eq!(
        guarded("<!DOCTYPE html><html><head></head></html>"),
        format!("<!DOCTYPE html>{meta}<html><head></head></html>")
    );
    let hidden = "<!-- <head> --><script>go()</script>";
    assert_eq!(guarded(hidden), format!("{meta}{hidden}"));
    let late = "<!--><script>go()</script><!-- --><!doctype html>";
    assert_eq!(guarded(late), format!("{meta}{late}"));
    assert_eq!(
        guarded("\u{feff}<p>hi</p>"),
        format!("\u{feff}{meta}<p>hi</p>")
    );
    assert!(guarded_page(&[0xFF, 0xFE, b'<', 0]).is_none());
}

#[test]
fn the_copy_lands_in_the_cache_under_its_own_folder() {
    let cache = temp_dir();
    let one = write_page_copy(&cache, &cache.join("a/report.htm"), b"<p>one</p>")
        .expect("write")
        .expect("copy");
    let two = write_page_copy(&cache, &cache.join("b/report.htm"), b"<p>two</p>")
        .expect("write")
        .expect("copy");
    assert_eq!(one.file_name().unwrap(), "report.html");
    assert_ne!(one, two);
    assert!(fs::read_to_string(one)
        .expect("read")
        .contains("connect-src 'none'"));
    fs::remove_dir_all(cache).ok();
}

#[test]
fn a_page_opened_again_replaces_its_copy_and_a_sweep_removes_all() {
    let cache = temp_dir();
    let page = cache.join("site/report.html");
    let first = write_page_copy(&cache, &page, b"<p>first</p>")
        .expect("write")
        .expect("copy");
    let stray = first.with_file_name("older.html");
    fs::write(&stray, b"older").expect("write");
    let again = write_page_copy(&cache, &page, b"<p>second</p>")
        .expect("write")
        .expect("copy");
    assert_eq!(first, again);
    assert!(!stray.exists());
    assert!(fs::read_to_string(&again).expect("read").contains("second"));
    sweep_page_copies(&cache);
    assert!(!cache.join("open-in-browser").exists());
    // Nothing to sweep is not a failure.
    sweep_page_copies(&cache);
    fs::remove_dir_all(cache).ok();
}

#[cfg(unix)]
#[test]
fn a_page_copy_is_readable_by_its_owner_only() {
    use std::os::unix::fs::PermissionsExt;
    let cache = temp_dir();
    let copy = write_page_copy(&cache, &cache.join("report.html"), b"<p>hi</p>")
        .expect("write")
        .expect("copy");
    let mode = |path: &Path| fs::metadata(path).expect("stat").permissions().mode() & 0o777;
    assert_eq!(mode(&copy), 0o600);
    assert_eq!(mode(copy.parent().unwrap()), 0o700);
    assert_eq!(mode(&cache.join("open-in-browser")), 0o700);
    fs::remove_dir_all(cache).ok();
}
