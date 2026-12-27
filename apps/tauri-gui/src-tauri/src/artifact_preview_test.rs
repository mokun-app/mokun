use super::artifact_preview::*;

#[test]
fn path_validation_accepts_deliverables_and_rejects_escapes() {
    assert!(validate_relative_path("artifacts/report.html").is_ok());
    assert!(validate_relative_path("skill_output/data.csv").is_ok());
    assert!(validate_relative_path("uploads/photo.png").is_ok());
    assert!(validate_relative_path("library/deck/index.html").is_ok());
    for rejected in [
        "",
        "artifacts",
        "library",
        "chats/s1/artifacts/a.html",
        "library/../chats/s2/x.md",
        "uploads/./x.png",
        "/abs/library/x.md",
        "/etc/passwd",
        "../escape.md",
        "artifacts/../escape.md",
        "artifacts//empty.md",
        "artifacts/./dot.md",
        "workspace/code.ts",
        "artifacts\\win.md",
        "artifacts/nul\0.md",
    ] {
        assert_eq!(
            validate_relative_path(rejected),
            Err(PreviewError::PathRejected),
            "should reject {rejected:?}"
        );
    }
}

#[test]
fn ref_validation_takes_fs_absolute_paths_and_keeps_the_chat_grammar() {
    for accepted in [
        "artifacts/report.html",
        "library/deck/index.html",
        "@fs/Users/me/notes/plan.md",
        "@fs/Users/me/my%20notes/a b.md",
        "@fs/C:/Users/me/notes/plan.md",
        "@fs/tmp/x",
    ] {
        assert_eq!(validate_ref(accepted), Ok(()), "should accept {accepted:?}");
    }
    for rejected in [
        "",
        "@fs",
        "@fs/",
        "@fs/C:",
        "@fs//Users/me/a.md",
        "@fs/Users//me/a.md",
        "@fs/Users/me/",
        "@fs/Users/../etc/passwd",
        "@fs/Users/./me/a.md",
        "@fs/Users/me/..",
        "@fs\\Users\\me\\a.md",
        "@fs/Users/me\\a.md",
        "@fs/Users/me/nul\0.md",
        "@FS/Users/me/a.md",
        "@fsx/Users/me/a.md",
        "/@fs/Users/me/a.md",
        "/Users/me/a.md",
        "Users/me/a.md",
        "workspace/code.ts",
        "artifacts/../escape.md",
        "../@fs/Users/me/a.md",
    ] {
        assert_eq!(
            validate_ref(rejected),
            Err(PreviewError::PathRejected),
            "should reject {rejected:?}"
        );
    }
}

#[test]
fn only_the_ref_grammar_takes_fs_while_the_chat_file_grammar_stays_strict() {
    // Exports and the registry's callers that need a chat file keep the strict check.
    assert_eq!(
        validate_relative_path("@fs/Users/me/a.md"),
        Err(PreviewError::PathRejected)
    );
    let registry = PreviewRegistry::new();
    let handle = registry
        .register("s1", "@fs/Users/me/a.md", "", b"# hi".to_vec())
        .expect("an @fs ref registers");
    assert_eq!(handle.mime_type, "text/markdown");
    assert_eq!(
        registry.register("s1", "@fs/Users/../a.md", "", Vec::new()),
        Err(PreviewError::PathRejected)
    );
}

#[test]
fn mime_classification_maps_known_types_and_flags_html_for_source_only() {
    assert_eq!(
        classify_mime("image/png; charset=binary"),
        PreviewKind::Image
    );
    assert_eq!(classify_mime("application/pdf"), PreviewKind::Pdf);
    assert_eq!(classify_mime("text/plain"), PreviewKind::Text);
    assert_eq!(classify_mime("image/svg+xml"), PreviewKind::Html);
    assert_eq!(classify_mime("text/html"), PreviewKind::Html);
    assert_eq!(classify_mime("application/zip"), PreviewKind::Unsupported);
}

#[test]
fn resolve_mime_prefers_the_server_value_then_the_extension() {
    assert_eq!(resolve_mime("image/png", "artifacts/a.txt"), "image/png");
    assert_eq!(
        resolve_mime("application/octet-stream", "artifacts/a.html"),
        "text/html"
    );
    assert_eq!(resolve_mime("", "skill_output/data.csv"), "text/csv");
}

#[test]
fn registry_registers_reads_and_closes_handles() {
    let registry = PreviewRegistry::new();
    let handle = registry
        .register("s1", "artifacts/a.png", "image/png", vec![1, 2, 3])
        .expect("registered");
    assert_eq!(handle.kind, PreviewKind::Image);
    assert_eq!(handle.byte_length, 3);
    assert_eq!(
        registry.bytes(&handle.preview_id).as_deref(),
        Some(&vec![1, 2, 3])
    );
    assert!(registry.close(&handle.preview_id));
    assert!(!registry.close(&handle.preview_id));
    assert!(registry.bytes(&handle.preview_id).is_none());
}

#[test]
fn registry_rejects_oversized_payloads_and_evicts_oldest() {
    let registry = PreviewRegistry::new();
    assert_eq!(
        registry.register(
            "s1",
            "artifacts/big.bin",
            "application/octet-stream",
            vec![0; MAX_PREVIEW_BYTES + 1]
        ),
        Err(PreviewError::TooLarge)
    );
    let mut ids = Vec::new();
    for index in 0..MAX_PREVIEW_ENTRIES + 1 {
        let handle = registry
            .register(
                "s1",
                &format!("artifacts/{index}.txt"),
                "text/plain",
                vec![index as u8],
            )
            .expect("registered");
        ids.push(handle.preview_id);
    }
    assert!(registry.handle(&ids[0]).is_none(), "oldest evicted");
    assert!(registry.handle(ids.last().unwrap()).is_some());
}

#[test]
fn export_file_names_follow_the_page() {
    assert_eq!(
        export_file_name("artifacts/deck/Pitch Deck.html", "pdf").as_deref(),
        Some("Pitch Deck.pdf")
    );
    assert_eq!(
        export_file_name("artifacts/a/a.HTM", "zip").as_deref(),
        Some("a.zip")
    );
    assert_eq!(
        export_file_name("artifacts/deck/deck.html", "pptx").as_deref(),
        Some("deck.pptx")
    );
    assert_eq!(
        export_file_name("artifacts/deck/deck.html", "pptx_image").as_deref(),
        Some("deck.pptx")
    );
    assert_eq!(export_file_name("artifacts/a/a.html", "exe"), None);
    assert_eq!(export_file_name("artifacts/a/notes.md", "pdf"), None);
    assert_eq!(export_file_name("artifacts/a/.html", "pdf"), None);
}

#[test]
fn video_exports_name_their_container_and_bound_the_recording() {
    for (format, name) in [
        ("mp4", "motion.mp4"),
        ("gif", "motion.gif"),
        ("webm", "motion.webm"),
    ] {
        assert_eq!(
            export_file_name("artifacts/anim/motion.html", format).as_deref(),
            Some(name)
        );
        assert!(is_video_export(format));
    }
    assert!(!is_video_export("pdf"));
    assert_eq!(validate_export_duration(None), Ok(None));
    assert_eq!(validate_export_duration(Some(1)), Ok(Some(1)));
    assert_eq!(validate_export_duration(Some(120)), Ok(Some(120)));
    assert!(validate_export_duration(Some(0)).is_err());
    assert!(validate_export_duration(Some(121)).is_err());
}

#[test]
fn export_formats_and_ranges_match_the_contract() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/artifact-export-formats.json"
    ))
    .expect("contract parses");
    let formats = contract["formats"].as_array().expect("formats");
    let ids: Vec<&str> = formats
        .iter()
        .map(|format| format["id"].as_str().expect("id"))
        .collect();
    assert_eq!(ids, EXPORT_FORMATS);
    for format in formats {
        let id = format["id"].as_str().expect("id");
        assert_eq!(is_video_export(id), format["kind"] == "video", "{id}");
    }
    // The client sends whole seconds, so the shortest is one.
    let seconds = &contract["durationSeconds"];
    assert_eq!(
        u64::from(*EXPORT_DURATION_RANGE.start()),
        seconds["min"].as_f64().expect("min").ceil() as u64
    );
    assert_eq!(
        Some(u64::from(*EXPORT_DURATION_RANGE.end())),
        seconds["max"].as_u64()
    );
    let fps = (
        contract["fps"]["min"].as_u64(),
        contract["fps"]["max"].as_u64(),
    );
    assert_eq!(
        (
            Some(u64::from(*EXPORT_FPS_RANGE.start())),
            Some(u64::from(*EXPORT_FPS_RANGE.end()))
        ),
        fps
    );
}

#[test]
fn export_devices_match_the_preview_device_contract() {
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../contracts/design-preview-devices.json"
    ))
    .expect("contract parses");
    let ids: Vec<&str> = contract["devices"]
        .as_array()
        .expect("devices")
        .iter()
        .map(|device| device["id"].as_str().expect("id"))
        .collect();
    assert_eq!(ids, EXPORT_DEVICES);
}
