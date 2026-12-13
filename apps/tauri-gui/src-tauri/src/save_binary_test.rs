use super::save_binary::*;

#[test]
fn rejects_an_empty_payload() {
    assert_eq!(validate_payload(&[]), Err("nothing to save".to_owned()));
}

#[test]
fn accepts_a_png_sized_payload_and_rejects_one_past_the_limit() {
    assert!(validate_payload(&vec![0u8; 1024 * 1024]).is_ok());
    assert!(validate_payload(&vec![0u8; MAX_SAVE_BYTES]).is_ok());
    let error = validate_payload(&vec![0u8; MAX_SAVE_BYTES + 1]).expect_err("too large");
    assert!(error.contains("too large"), "{error}");
}

#[test]
fn writes_the_bytes_unchanged() {
    let dir = std::env::temp_dir().join(format!("mokun-save-binary-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).expect("temp dir");
    let target = dir.join("diagram.png");
    // PNG signature plus bytes that are not valid UTF-8.
    let png = [
        0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0xFF, 0xFE, 0x00,
    ];
    write_file(&target, &png).expect("write");
    assert_eq!(std::fs::read(&target).expect("read back"), png);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn reports_an_unwritable_destination() {
    let missing = std::env::temp_dir()
        .join(format!("mokun-save-binary-{}", uuid::Uuid::new_v4()))
        .join("absent")
        .join("diagram.png");
    let error = write_file(&missing, b"x").expect_err("parent missing");
    assert!(error.starts_with("could not save the file"), "{error}");
}
