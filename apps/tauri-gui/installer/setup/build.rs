use std::fs;
use std::path::Path;

use base64::Engine;

fn main() {
    println!("cargo:rerun-if-changed=ui/index.html");
    println!("cargo:rerun-if-env-changed=MOKUN_RELEASE_PUBLIC_KEY");
    println!("cargo:rerun-if-env-changed=MOKUN_UPDATE_FEED");
    inline_ui();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon_with_id("../../src-tauri/icons/icon.ico", "1");
        res.set_manifest(include_str!("setup.manifest"));
        res.set("ProductName", "Mokun");
        res.set("FileDescription", "Mokun Setup");
        res.compile().expect("compile Windows resources");
    }
}

/// The window loads its page from memory, so every file the page names by a
/// relative `url("../…")` is embedded as a `data:` URI. The page keeps pointing
/// at the app's fonts and the brand's drawings where they live, and opens as is
/// in a browser for design work.
fn inline_ui() {
    const OPEN: &str = "url(\"";
    let ui = Path::new("ui");
    let html = fs::read_to_string(ui.join("index.html")).expect("read ui/index.html");
    let mut out = String::with_capacity(html.len() * 2);
    let mut rest = html.as_str();
    while let Some(at) = rest.find("url(\"../") {
        let start = at + OPEN.len();
        let end = start
            + rest[start..]
                .find('"')
                .expect("unterminated url() in ui/index.html");
        let path = ui.join(&rest[start..end]);
        println!("cargo:rerun-if-changed={}", path.display());
        let bytes = fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        out.push_str(&rest[..start]);
        out.push_str(&format!(
            "data:{};base64,{}",
            mime(&path),
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ));
        rest = &rest[end..];
    }
    out.push_str(rest);
    let target = Path::new(&std::env::var("OUT_DIR").expect("OUT_DIR")).join("index.html");
    fs::write(target, out).expect("write inlined ui");
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("woff2") => "font/woff2",
        Some("otf") => "font/otf",
        Some("svg") => "image/svg+xml",
        other => panic!("ui/index.html: no MIME type for {other:?}"),
    }
}
