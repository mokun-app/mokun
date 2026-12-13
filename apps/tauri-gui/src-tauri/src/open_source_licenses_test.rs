use super::open_source_licenses::*;
use std::fs;

#[test]
fn chunks_end_on_line_breaks_and_join_back_to_the_text() {
    let text = "MIT License\nCopyright (c) Example Co\n\nPermission is hereby granted\n".repeat(40);
    let chunks = chunk_text(&text, 200);
    assert!(chunks.len() > 5);
    assert!(chunks.iter().all(|chunk| chunk.ends_with('\n')));
    assert!(chunks.iter().all(|chunk| chunk.len() <= 200 + 40));
    assert_eq!(chunks.concat(), text);
}

#[test]
fn a_line_longer_than_a_chunk_stays_whole() {
    let long = "x".repeat(500);
    let text = format!("short\n{long}\nshort\n");
    let chunks = chunk_text(&text, 100);
    assert!(chunks.iter().any(|chunk| chunk.contains(&long)));
    assert_eq!(chunks.concat(), text);
}

#[test]
fn search_finds_lines_case_insensitively_with_their_chunk() {
    let chunks = vec![
        "alpha\nGNU Lesser General Public License\n".to_owned(),
        "beta\nlesser gpl notice\nunrelated\n".to_owned(),
    ];
    let hits = search_chunks(&chunks, "  LESSER ", 10);
    assert_eq!(
        hits,
        vec![
            LicenseHit {
                chunk: 0,
                preview: "GNU Lesser General Public License".to_owned()
            },
            LicenseHit {
                chunk: 1,
                preview: "lesser gpl notice".to_owned()
            },
        ]
    );
    assert!(search_chunks(&chunks, "   ", 10).is_empty());
    assert_eq!(search_chunks(&chunks, "e", 1).len(), 1);
}

#[test]
fn reads_the_staged_files_in_order_and_none_when_absent() {
    let dir = std::env::temp_dir().join(format!("mokun-licenses-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    assert_eq!(read_staged(&dir), None);
    fs::write(dir.join("THIRD_PARTY_NOTICES"), "notices").unwrap();
    assert_eq!(read_staged(&dir).as_deref(), Some("notices"));
    fs::write(dir.join("LICENSE"), "apache").unwrap();
    assert_eq!(read_staged(&dir).as_deref(), Some("apache\n\nnotices"));
    fs::remove_dir_all(&dir).ok();
}
