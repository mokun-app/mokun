//! Whether a displayed path may be handed to the system's default app. Links
//! and cards name files the model wrote, so opening is an allowlist of types
//! their app shows without running anything; everything else is shown in the
//! file manager. The same list as the Mac's `FileLinkOpenPolicy.systemExtensions`.

use std::path::Path;

const SYSTEM_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff", "bmp", "ico", "pdf", "txt",
    "md", "markdown", "rtf", "csv", "tsv", "json", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "odt", "ods", "odp", "pages", "numbers", "key", "mp3", "m4a", "wav", "aac", "flac", "aiff",
    "ogg", "mp4", "mov", "m4v", "webm",
];

/// `target` is the resolved path, so a link cannot borrow a document
/// extension. A folder opens in the file manager.
pub fn opens_with_system(target: &Path) -> bool {
    if target.is_dir() {
        return true;
    }
    target
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            SYSTEM_EXTENSIONS
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        })
}
