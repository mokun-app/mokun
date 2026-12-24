//! What "open" does with a path, by who names it.
//!
//! A path in an answer, a card or a list of generated files is data the model
//! may have written, and the system's default program for a script or an active
//! document runs it: only folders and the documents of
//! `contracts/canvas-renderers.json` (`systemOpen`) leave the app. The explorer
//! and the editor act on the person's own project, so there every file of a
//! project folder goes to its default program except what the system would run.
//! Everything else is shown in its folder.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::artifact_preview::{self, ExportOptions};
use crate::{ensure_managed_path, indexed_roots, recent_workspaces, AppState};

const CONTRACT: &str = include_str!("../../../../contracts/canvas-renderers.json");

/// The network policy of a served page, carried inside the copy: a `file://`
/// document has no response headers, so without it the page would reach the
/// network from the user's browser.
pub const PAGE_COPY_POLICY: &str = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data:; font-src data:; img-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Contract {
    extensions: std::collections::HashMap<String, Vec<String>>,
    system_open: Vec<String>,
    programs: Vec<String>,
}

fn contract() -> Contract {
    // The file is compiled in and pinned by tests; an unreadable one launches nothing.
    serde_json::from_str(CONTRACT).unwrap_or_default()
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

fn lists(list: &[String], extension: &str) -> bool {
    list.iter().any(|entry| entry == extension)
}

/// Whether the file is a web page the Canvas renders.
pub fn is_page(path: &Path) -> bool {
    contract()
        .extensions
        .get("html")
        .is_some_and(|list| lists(list, &extension_of(path)))
}

#[cfg(unix)]
fn is_executable(metadata: &fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    metadata.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn is_executable(_metadata: &fs::Metadata) -> bool {
    false
}

/// Windows' own list of what runs when opened, and what the shell searches as a command.
#[cfg(windows)]
fn system_runs(extension: &str) -> bool {
    #[link(name = "shlwapi")]
    extern "system" {
        fn AssocIsDangerous(association: *const u16) -> i32;
    }
    if extension.is_empty() {
        return false;
    }
    let dotted = format!(".{extension}");
    let wide: Vec<u16> = dotted.encode_utf16().chain(Some(0)).collect();
    // SAFETY: a NUL-terminated UTF-16 string that outlives the call.
    let dangerous = unsafe { AssocIsDangerous(wide.as_ptr()) } != 0;
    dangerous
        || std::env::var("PATHEXT").is_ok_and(|list| {
            list.split(';')
                .any(|entry| entry.eq_ignore_ascii_case(&dotted))
        })
}

#[cfg(not(windows))]
fn system_runs(_extension: &str) -> bool {
    false
}

/// Whether the system would run the file rather than show it: a program type, or
/// an executable bit on anything that is not a known document or page.
fn is_program(path: &Path, metadata: &fs::Metadata) -> bool {
    let contract = contract();
    let extension = extension_of(path);
    if lists(&contract.programs, &extension) {
        return true;
    }
    if metadata.is_dir() {
        return false;
    }
    system_runs(&extension)
        || (is_executable(metadata) && !lists(&contract.system_open, &extension) && !is_page(path))
}

/// "Open" for a path the model may have named. `resolved` is canonical
/// (symlinks followed), so a link cannot borrow the type of its name.
pub fn link_may_launch(resolved: &Path) -> bool {
    let Ok(metadata) = fs::metadata(resolved) else {
        return false;
    };
    if is_program(resolved, &metadata) {
        return false;
    }
    metadata.is_dir()
        || (metadata.is_file()
            && !is_executable(&metadata)
            && lists(&contract().system_open, &extension_of(resolved)))
}

/// "Open in external app" for a file of the person's own project.
pub fn project_may_launch(resolved: &Path) -> bool {
    fs::metadata(resolved).is_ok_and(|metadata| !is_program(resolved, &metadata))
}

/// `candidate` resolved, when it lies in one of `roots` and outside Mokun's own
/// data folder, where the files the model writes for chats live.
pub fn project_path(candidate: &Path, roots: &[PathBuf], data_root: &Path) -> Option<PathBuf> {
    let resolved = recent_workspaces::resolve_managed_path(candidate, roots)?;
    let own = fs::canonicalize(data_root).is_ok_and(|data| resolved.starts_with(data));
    (!own).then_some(resolved)
}

/// `html` with the policy ahead of everything that could run. Only a doctype at
/// the very start stays in front of it (the parser puts an early `meta` into the
/// head); searching the page for a `<head>` could land inside a comment or a
/// script. `None` for UTF-16, where ASCII bytes would not be read as markup.
pub fn guarded_page(html: &[u8]) -> Option<Vec<u8>> {
    if html.starts_with(&[0xFF, 0xFE]) || html.starts_with(&[0xFE, 0xFF]) {
        return None;
    }
    let bom = if html.starts_with(&[0xEF, 0xBB, 0xBF]) {
        3
    } else {
        0
    };
    let start = bom
        + html[bom..]
            .iter()
            .take_while(|byte| byte.is_ascii_whitespace())
            .count();
    let is_doctype = html[start..]
        .get(..9)
        .is_some_and(|head| head.eq_ignore_ascii_case(b"<!doctype"));
    let at = is_doctype
        .then(|| html[start..].iter().position(|byte| *byte == b'>'))
        .flatten()
        .map_or(bom, |end| start + end + 1);
    let meta =
        format!("<meta http-equiv=\"Content-Security-Policy\" content=\"{PAGE_COPY_POLICY}\">");
    Some([&html[..at], meta.as_bytes(), &html[at..]].concat())
}

/// Where the browser copies live, under the app cache.
const PAGE_COPIES: &str = "open-in-browser";

/// One folder per page path, so opening a page again replaces its copy and the
/// copies of two pages with one name never meet.
pub fn page_copy_path(cache: &Path, page: &Path) -> PathBuf {
    let digest = Sha256::digest(page.to_string_lossy().as_bytes());
    let folder: String = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();
    let stem = page
        .file_stem()
        .map_or_else(|| "page".into(), |stem| stem.to_string_lossy());
    cache
        .join(PAGE_COPIES)
        .join(folder)
        .join(format!("{stem}.html"))
}

/// Writes the guarded copy of `html` and returns where it is; `None` when the
/// page cannot be guarded.
pub fn write_page_copy(cache: &Path, page: &Path, html: &[u8]) -> Result<Option<PathBuf>, String> {
    let Some(guarded) = guarded_page(html) else {
        return Ok(None);
    };
    let copy = page_copy_path(cache, page);
    let folder = copy.parent().ok_or("no folder for the copy")?;
    let failed = |error: std::io::Error| format!("could not copy the page: {error}");
    remove_folder(folder).map_err(failed)?;
    create_own_folder(folder).map_err(failed)?;
    create_own_file(&copy, &guarded).map_err(failed)?;
    Ok(Some(copy))
}

/// Removes every page copy of earlier runs: an export of a chat page must not
/// outlive the chat.
pub fn sweep_page_copies(cache: &Path) {
    if let Err(error) = remove_folder(&cache.join(PAGE_COPIES)) {
        eprintln!("[open] page copies not removed: {error}");
    }
}

fn remove_folder(folder: &Path) -> std::io::Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// `folder` and what is missing above it, readable by the owner only on Unix.
fn create_own_folder(folder: &Path) -> std::io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(folder)
}

/// A new file, readable by the owner only on Unix.
fn create_own_file(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(content)
}

pub(crate) fn show_in_folder(app: &AppHandle, target: &Path) -> Result<(), String> {
    app.opener()
        .reveal_item_in_dir(target)
        .map_err(|error| error.to_string())
}

fn launch(app: &AppHandle, target: &Path) -> Result<(), String> {
    app.opener()
        .open_path(target.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

/// Opens the guarded copy of the page at `page`, holding `html`.
fn launch_page_copy(app: &AppHandle, page: &Path, html: &[u8]) -> Result<(), String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?;
    match write_page_copy(&cache, page, html)? {
        Some(copy) => launch(app, &copy),
        None => show_in_folder(app, page),
    }
}

/// "Open" for a managed path that passed the root check: the model-facing rule.
pub(crate) fn open(app: &AppHandle, target: &Path) -> Result<(), String> {
    if link_may_launch(target) {
        launch(app, target)
    } else {
        show_in_folder(app, target)
    }
}

/// The folders that are the person's projects, as this process knows them; the
/// webview names none of them.
async fn project_roots(state: &AppState, data_root: &Path) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = state
        .owned_workspace
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .iter()
        .cloned()
        .collect();
    if let Ok(granted) = state.granted_folders.lock() {
        roots.extend(granted.iter().cloned());
    }
    if let Ok(recent) = recent_workspaces::list(data_root) {
        roots.extend(recent.into_iter().map(|entry| entry.display_path.into()));
    }
    roots.extend(indexed_roots::fetch_index_roots(&state.connections).await);
    roots
}

/// "Open in external app" of the explorer and the editor.
#[tauri::command]
pub async fn open_project_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let data_root = recent_workspaces::mokun_data_root()?;
    let roots = project_roots(&state, &data_root).await;
    let resolved = project_path(Path::new(&path), &roots, &data_root)
        .ok_or_else(|| "path is outside the project folders".to_owned())?;
    let target = recent_workspaces::opener_path(&resolved);
    if project_may_launch(&target) {
        launch(&app, &target)
    } else {
        show_in_folder(&app, &target)
    }
}

/// The chat page behind a path, as the runtime's artifact route names it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatPage {
    connection_id: String,
    session_id: String,
    relative_path: String,
}

/// "Browser" / "Open" for a generated web page. A chat's page opens as the
/// runtime's single-file export, because linked styles, images and fonts do not
/// load from a copy of the file alone; the export is guarded like any other
/// copy. Without a chat page, or when the export fails, the file itself is
/// copied.
#[tauri::command]
pub async fn open_page_in_browser(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    page: Option<ChatPage>,
) -> Result<(), String> {
    let resolved = ensure_managed_path(&state, &path).await?;
    let target = recent_workspaces::opener_path(&resolved);
    if !is_page(&target) || !target.is_file() {
        return show_in_folder(&app, &target);
    }
    if let Some(page) = page {
        artifact_preview::validate_relative_path(&page.relative_path)
            .map_err(|error| error.to_string())?;
        let export = state
            .connections
            .fetch_artifact(
                &page.connection_id,
                &page.session_id,
                &page.relative_path,
                Some("html"),
                &ExportOptions::default(),
            )
            .await;
        if let Ok((_, html)) = export {
            return launch_page_copy(&app, &target, &html);
        }
    }
    let html = fs::read(&target).map_err(|error| format!("could not read: {error}"))?;
    launch_page_copy(&app, &target, &html)
}
