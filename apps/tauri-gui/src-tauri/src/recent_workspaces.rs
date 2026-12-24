use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const INDEX_FILE: &str = "recent-workspaces.json";
const MAX_ENTRIES: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecentWorkspace {
    pub id: String,
    pub name: String,
    pub display_path: String,
    pub last_opened: u64,
    /// First matching instruction file at the workspace root (Swift
    /// `WorkspaceInstructionFile.presentName`). Omitted when none exists.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_file: Option<String>,
}

/// Swift `WorkspaceInstructionFile.candidates` order.
const INSTRUCTION_CANDIDATES: &[&str] = &["AGENTS.md", "CLAUDE.md", ".cursorrules", "mokun.md"];

fn instruction_file_at(root: &Path) -> Option<String> {
    for name in INSTRUCTION_CANDIDATES {
        if root.join(name).is_file() {
            return Some((*name).to_owned());
        }
    }
    None
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecentWorkspaceIndex {
    entries: Vec<RecentWorkspace>,
}

/// The runtime's config dir: the shared Chat Workspace must be the one the runtime
/// files chats under (`<configDir>/Chat Workspace`). `dirs::data_dir()` only equals
/// it on macOS and Windows; on Linux it is `~/.local/share`, not `~/.config`.
pub fn mokun_data_root() -> Result<PathBuf, String> {
    crate::companion::current_config_dir()
}

/// Containment check for `open_managed_path`: the candidate and every root are
/// canonicalized (symlinks, `..`, junctions resolved) before comparing, so a
/// displayed path like `<root>/../elsewhere` or a symlink out of the root fails
/// closed. Empty or missing roots never match. Returns the canonical path the
/// opener must use, or `None` when the path is missing or unmanaged.
pub fn resolve_managed_path(candidate: &Path, roots: &[PathBuf]) -> Option<PathBuf> {
    if !candidate.is_absolute() {
        return None;
    }
    let resolved = fs::canonicalize(candidate).ok()?;
    roots
        .iter()
        .filter(|root| !root.as_os_str().is_empty())
        .filter_map(|root| fs::canonicalize(root).ok())
        .any(|root| resolved.starts_with(&root))
        .then_some(resolved)
}

/// Path form every consumer outside this module wants: a canonical Windows
/// path carries the `\\?\X:` verbatim prefix, which Explorer's `/select`
/// mishandles and which the runtime compares as another volume than the plain
/// spelling of the same folder. UNC and non-disk verbatim forms stay as they are.
pub fn opener_path(canonical: &Path) -> PathBuf {
    let text = canonical.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => canonical.to_path_buf(),
    }
}

/// `fs::canonicalize` in the plain spelling: the one way a native path grant
/// is resolved before it reaches the runtime or a containment check.
pub fn canonical_path(path: &Path) -> std::io::Result<PathBuf> {
    fs::canonicalize(path).map(|canonical| opener_path(&canonical))
}

/// Each folder with its links resolved, in order; one that cannot be resolved
/// stays as given.
pub fn resolved_folders(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .map(|path| match canonical_path(Path::new(&path)) {
            Ok(resolved) => resolved.to_string_lossy().into_owned(),
            Err(_) => path,
        })
        .collect()
}

/// For comparing the webview's folder spellings with the runtime's resolved ones.
#[tauri::command]
pub fn resolve_folder_paths(paths: Vec<String>) -> Vec<String> {
    resolved_folders(paths)
}

/// Bounded, de-duplicated set of user-picked working folders (newest last).
pub fn remember_granted_folder(folders: &mut Vec<PathBuf>, path: PathBuf) {
    const MAX_GRANTED_FOLDERS: usize = 32;
    folders.retain(|existing| existing != &path);
    folders.push(path);
    if folders.len() > MAX_GRANTED_FOLDERS {
        let excess = folders.len() - MAX_GRANTED_FOLDERS;
        folders.drain(..excess);
    }
}

const CHAT_WORKSPACE_DIR: &str = "Chat Workspace";

pub fn ensure_chat_workspace(data_root: &Path) -> Result<PathBuf, String> {
    let workspace = data_root.join(CHAT_WORKSPACE_DIR);
    fs::create_dir_all(workspace.join("artifacts"))
        .map_err(|error| format!("could not prepare chat artifacts: {error}"))?;
    fs::create_dir_all(workspace.join("uploads"))
        .map_err(|error| format!("could not prepare chat uploads: {error}"))?;
    Ok(workspace)
}

/// The folders a user opened. The Chat Workspace is recorded so its lease resolves
/// (`find`), but it is the chat space, never a folder for Code or the switcher.
pub fn list(data_root: &Path) -> Result<Vec<RecentWorkspace>, String> {
    let chat = canonical_path(&data_root.join(CHAT_WORKSPACE_DIR))
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    Ok(leased(data_root)?
        .into_iter()
        .filter(|entry| chat.as_deref() != Some(entry.display_path.as_str()))
        .collect())
}

/// Every recorded workspace that still exists, newest first, the chat space included.
fn leased(data_root: &Path) -> Result<Vec<RecentWorkspace>, String> {
    let mut index = load_index(data_root)?;
    index
        .entries
        .retain(|entry| Path::new(&entry.display_path).is_dir());
    index
        .entries
        .sort_by_key(|entry| std::cmp::Reverse(entry.last_opened));
    Ok(index
        .entries
        .into_iter()
        .map(|mut entry| {
            entry.instruction_file = instruction_file_at(Path::new(&entry.display_path));
            entry
        })
        .collect())
}

/// The cap counts the folders `list` shows; the chat lease sits outside it and is never evicted.
fn cap_listed_folders(data_root: &Path, entries: &mut Vec<RecentWorkspace>) {
    let chat = canonical_path(&data_root.join(CHAT_WORKSPACE_DIR))
        .ok()
        .map(|path| path.to_string_lossy().into_owned());
    let mut folders = 0;
    entries.retain(|entry| {
        if chat.as_deref() == Some(entry.display_path.as_str()) {
            return true;
        }
        folders += 1;
        folders <= MAX_ENTRIES
    });
}

pub fn record(data_root: &Path, workspace: &Path) -> Result<RecentWorkspace, String> {
    let canonical = canonical_path(workspace)
        .map_err(|error| format!("selected workspace is unavailable: {error}"))?;
    if !canonical.is_dir() {
        return Err("selected workspace is not a directory".to_owned());
    }
    let display_path = canonical.to_string_lossy().into_owned();
    let name = canonical
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| display_path.clone());
    let mut index = load_index(data_root)?;
    let existing_id = index
        .entries
        .iter()
        .find(|entry| entry.display_path == display_path)
        .map(|entry| entry.id.clone());
    index
        .entries
        .retain(|entry| entry.display_path != display_path);
    let entry = RecentWorkspace {
        id: existing_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
        name,
        display_path: display_path.clone(),
        last_opened: now_millis(),
        instruction_file: instruction_file_at(&canonical),
    };
    index.entries.insert(0, entry.clone());
    cap_listed_folders(data_root, &mut index.entries);
    save_index(data_root, &index)?;
    Ok(entry)
}

pub fn find(data_root: &Path, id: &str) -> Result<RecentWorkspace, String> {
    leased(data_root)?
        .into_iter()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "recent workspace is unavailable".to_owned())
}

pub fn remove(data_root: &Path, id: &str) -> Result<(), String> {
    let mut index = load_index(data_root)?;
    index.entries.retain(|entry| entry.id != id);
    save_index(data_root, &index)
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .try_into()
        .unwrap_or(u64::MAX)
}

/// A truncated or hand-edited index must not disable recents for good: the
/// unreadable file is kept as `<index>.corrupt` and the list starts empty.
fn load_index(data_root: &Path) -> Result<RecentWorkspaceIndex, String> {
    let path = data_root.join(INDEX_FILE);
    if !path.exists() {
        return Ok(RecentWorkspaceIndex::default());
    }
    let bytes =
        fs::read(&path).map_err(|error| format!("could not read recent workspaces: {error}"))?;
    match serde_json::from_slice::<RecentWorkspaceIndex>(&bytes) {
        Ok(mut index) => {
            // Entries recorded before `canonical_path` hold the verbatim form.
            for entry in &mut index.entries {
                entry.display_path = opener_path(Path::new(&entry.display_path))
                    .to_string_lossy()
                    .into_owned();
            }
            Ok(index)
        }
        Err(error) => {
            eprintln!("[recent-workspaces] index is invalid, starting empty: {error}");
            let backup = data_root.join(format!("{INDEX_FILE}.corrupt"));
            if let Err(error) = fs::rename(&path, &backup) {
                eprintln!("[recent-workspaces] could not keep the invalid index: {error}");
            }
            Ok(RecentWorkspaceIndex::default())
        }
    }
}

/// Write to a sibling temp file, then rename over the index: `rename`
/// replaces an existing target on every platform, so there is no window
/// without an index file.
fn save_index(data_root: &Path, index: &RecentWorkspaceIndex) -> Result<(), String> {
    fs::create_dir_all(data_root)
        .map_err(|error| format!("could not create application data directory: {error}"))?;
    let path = data_root.join(INDEX_FILE);
    let temporary = data_root.join(format!("{INDEX_FILE}.tmp"));
    let bytes = serde_json::to_vec_pretty(index)
        .map_err(|error| format!("could not encode recent workspaces: {error}"))?;
    let write = fs::File::create(&temporary).and_then(|mut file| {
        use std::io::Write;
        file.write_all(&bytes)?;
        file.sync_all()
    });
    write.map_err(|error| format!("could not write recent workspaces: {error}"))?;
    fs::rename(&temporary, &path)
        .map_err(|error| format!("could not commit recent workspaces: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_root() -> PathBuf {
        std::env::temp_dir().join(format!("mokun-recent-{}", uuid::Uuid::new_v4()))
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_folder_resolves_and_a_missing_one_stays() {
        let root = scratch_root();
        fs::create_dir_all(root.join("orchard")).expect("dirs");
        std::os::unix::fs::symlink(root.join("orchard"), root.join("link")).expect("link");
        let linked = root.join("link").to_string_lossy().into_owned();
        let missing = root.join("gone").to_string_lossy().into_owned();
        let real = canonical_path(&root.join("orchard")).expect("canonical");
        assert_eq!(
            resolved_folders(vec![linked, missing.clone()]),
            vec![real.to_string_lossy().into_owned(), missing]
        );
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn managed_path_containment_is_canonical() {
        let root = scratch_root();
        let workspace = root.join("ws");
        let outside = root.join("outside");
        fs::create_dir_all(workspace.join("src")).expect("workspace");
        fs::create_dir_all(&outside).expect("outside");
        fs::write(workspace.join("src/a.ts"), "x").expect("file");
        fs::write(outside.join("secret.txt"), "x").expect("secret");
        let roots = vec![workspace.clone()];

        let inside = resolve_managed_path(&workspace.join("src/a.ts"), &roots).expect("inside");
        assert!(inside.ends_with("src/a.ts"));
        assert!(resolve_managed_path(&workspace, &roots).is_some());
        // Lexical `..` escapes pass `Path::starts_with`; canonical containment rejects them.
        let escape = workspace.join("..").join("outside").join("secret.txt");
        assert!(escape.starts_with(&workspace));
        assert!(resolve_managed_path(&escape, &roots).is_none());
        assert!(resolve_managed_path(&outside.join("secret.txt"), &roots).is_none());
        assert!(resolve_managed_path(&workspace.join("missing.txt"), &roots).is_none());
        assert!(resolve_managed_path(Path::new("src/a.ts"), &roots).is_none());
        // An empty root (owned-runtime reuse) must never authorize everything.
        assert!(resolve_managed_path(&outside.join("secret.txt"), &[PathBuf::new()]).is_none());
        #[cfg(unix)]
        {
            let link = workspace.join("link");
            std::os::unix::fs::symlink(&outside, &link).expect("symlink");
            assert!(resolve_managed_path(&link.join("secret.txt"), &roots).is_none());
        }
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn opener_path_drops_only_the_verbatim_disk_prefix() {
        assert_eq!(
            opener_path(Path::new(r"\\?\C:\Users\ada\notes.txt")),
            PathBuf::from(r"C:\Users\ada\notes.txt")
        );
        assert_eq!(
            opener_path(Path::new(r"\\?\UNC\server\share\a.txt")),
            PathBuf::from(r"\\?\UNC\server\share\a.txt")
        );
        assert_eq!(
            opener_path(Path::new("/home/ada/notes.txt")),
            PathBuf::from("/home/ada/notes.txt")
        );
    }

    #[test]
    fn canonical_path_is_the_plain_spelling_of_the_resolved_folder() {
        let root = scratch_root();
        let folder = root.join("site");
        fs::create_dir_all(&folder).expect("folder");
        let plain = canonical_path(&folder).expect("canonical");
        assert!(!plain.to_string_lossy().starts_with(r"\\?\"));
        assert_eq!(opener_path(&fs::canonicalize(&folder).expect("raw")), plain);
        // A recorded workspace holds the same spelling the runtime is handed.
        let entry = record(&root, &folder).expect("record");
        assert_eq!(entry.display_path, plain.to_string_lossy());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn an_index_written_with_verbatim_paths_is_read_in_the_plain_spelling() {
        let root = scratch_root();
        fs::create_dir_all(&root).expect("root");
        let index = r#"{"entries":[
            {"id":"a","name":"site","displayPath":"\\\\?\\C:\\Users\\ada\\site","lastOpened":1},
            {"id":"b","name":"share","displayPath":"\\\\?\\UNC\\srv\\team","lastOpened":2}
        ]}"#;
        fs::write(root.join(INDEX_FILE), index).expect("index");
        let loaded = load_index(&root).expect("load");
        let paths: Vec<&str> = loaded
            .entries
            .iter()
            .map(|entry| entry.display_path.as_str())
            .collect();
        assert_eq!(paths, [r"C:\Users\ada\site", r"\\?\UNC\srv\team"]);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn the_chat_workspace_is_leased_but_never_listed_as_a_folder() {
        let root = scratch_root();
        let project = root.join("project-c");
        fs::create_dir_all(&project).expect("project");
        let chat = ensure_chat_workspace(&root).expect("chat workspace");
        let lease = record(&root, &chat).expect("chat lease");
        let entry = record(&root, &project).expect("project entry");

        let listed: Vec<String> = list(&root)
            .expect("list")
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(listed, [entry.id]);
        assert_eq!(find(&root, &lease.id).expect("lease resolves").id, lease.id);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn the_chat_lease_does_not_take_a_slot_of_the_folder_cap() {
        let root = scratch_root();
        let chat = ensure_chat_workspace(&root).expect("chat workspace");
        let lease = record(&root, &chat).expect("chat lease");
        for n in 0..=MAX_ENTRIES {
            let dir = root.join(format!("cap-project-{n}"));
            fs::create_dir_all(&dir).expect("project");
            record(&root, &dir).expect("record");
        }
        assert_eq!(list(&root).expect("list").len(), MAX_ENTRIES);
        assert_eq!(find(&root, &lease.id).expect("lease kept").id, lease.id);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn corrupt_index_is_kept_aside_and_recents_keep_working() {
        let root = scratch_root();
        let workspace = root.join("project-b");
        fs::create_dir_all(&workspace).expect("workspace");
        fs::write(root.join(INDEX_FILE), b"{\"entries\": [{\"id\"").expect("truncated index");

        assert!(list(&root).expect("list survives").is_empty());
        let entry = record(&root, &workspace).expect("record survives");
        assert_eq!(find(&root, &entry.id).expect("find").id, entry.id);
        let kept = fs::read(root.join(format!("{INDEX_FILE}.corrupt"))).expect("backup");
        assert!(kept.starts_with(b"{\"entries\""));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn save_replaces_the_index_without_leaving_a_temp_file() {
        let root = scratch_root();
        let workspace = root.join("project-c");
        fs::create_dir_all(&workspace).expect("workspace");
        record(&root, &workspace).expect("first save");
        record(&root, &workspace).expect("replacing save");
        assert!(root.join(INDEX_FILE).is_file());
        assert!(!root.join(format!("{INDEX_FILE}.tmp")).exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn granted_folders_dedupe_and_stay_bounded() {
        let mut folders = Vec::new();
        remember_granted_folder(&mut folders, PathBuf::from("/a"));
        remember_granted_folder(&mut folders, PathBuf::from("/b"));
        remember_granted_folder(&mut folders, PathBuf::from("/a"));
        assert_eq!(folders, vec![PathBuf::from("/b"), PathBuf::from("/a")]);
        for i in 0..40 {
            remember_granted_folder(&mut folders, PathBuf::from(format!("/f{i}")));
        }
        assert_eq!(folders.len(), 32);
        assert_eq!(folders.last(), Some(&PathBuf::from("/f39")));
    }

    #[test]
    fn records_refreshes_and_removes_workspaces() {
        let root = scratch_root();
        let workspace = root.join("project-a");
        fs::create_dir_all(&workspace).expect("workspace");

        let first = record(&root, &workspace).expect("record first");
        let refreshed = record(&root, &workspace).expect("record again");
        assert_eq!(first.id, refreshed.id);
        assert_eq!(list(&root).expect("list").len(), 1);

        remove(&root, &first.id).expect("remove");
        assert!(list(&root).expect("empty list").is_empty());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_workspace_has_runtime_directories() {
        let root = scratch_root();
        let workspace = ensure_chat_workspace(&root).expect("chat workspace");
        assert!(workspace.join("artifacts").is_dir());
        assert!(workspace.join("uploads").is_dir());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn native_lease_resolves_without_re_recording() {
        // The durable workspace lease (`find`) resolves the recorded root but
        // must not churn `last_opened` — reconnects resolve repeatedly.
        let root = scratch_root();
        let workspace = root.join("lease-a");
        fs::create_dir_all(&workspace).expect("workspace");
        let entry = record(&root, &workspace).expect("record");
        let resolved = find(&root, &entry.id).expect("lease resolve");
        assert_eq!(resolved.display_path, entry.display_path);
        assert_eq!(resolved.last_opened, entry.last_opened);
        assert!(find(&root, "missing-lease").is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn list_probes_instruction_file_preferring_agents_md() {
        let root = scratch_root();
        let workspace = root.join("with-agents");
        fs::create_dir_all(&workspace).expect("workspace");
        fs::write(workspace.join("CLAUDE.md"), "x").expect("claude");
        fs::write(workspace.join("AGENTS.md"), "y").expect("agents");
        let entry = record(&root, &workspace).expect("record");
        assert_eq!(entry.instruction_file.as_deref(), Some("AGENTS.md"));
        let listed = list(&root).expect("list");
        assert_eq!(listed[0].instruction_file.as_deref(), Some("AGENTS.md"));
        let _ = fs::remove_dir_all(root);
    }
}
