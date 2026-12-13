//! Collecting the version folder's files and splitting them into components.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use mokun_install::packwrite::PackInput;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct ComponentPlan {
    pub fallback: String,
    pub components: Vec<PlannedComponent>,
}

#[derive(Debug, Deserialize)]
pub struct PlannedComponent {
    pub id: String,
    pub prefixes: Vec<String>,
}

/// One `--map src=dest`: a file or folder placed at `dest` in the version folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mapping {
    pub source: PathBuf,
    pub dest: String,
}

impl Mapping {
    pub fn parse(arg: &str) -> Result<Self, String> {
        let (source, dest) = arg
            .split_once('=')
            .ok_or_else(|| format!("--map {arg}: expected src=dest"))?;
        let dest = dest.trim_matches('/').replace('\\', "/");
        Ok(Self {
            source: PathBuf::from(source),
            dest,
        })
    }
}

/// Walks every mapping; later mappings win on the same destination path.
pub fn collect(mappings: &[Mapping]) -> Result<Vec<PackInput>, String> {
    let mut files = BTreeMap::new();
    for mapping in mappings {
        let meta = fs::metadata(&mapping.source)
            .map_err(|e| format!("{}: {e}", mapping.source.display()))?;
        if meta.is_file() {
            files.insert(
                mapping.dest.clone(),
                input(&mapping.source, mapping.dest.clone())?,
            );
            continue;
        }
        walk(&mapping.source, &mut |path, relative| {
            let dest = if mapping.dest.is_empty() {
                relative.to_string()
            } else {
                format!("{}/{relative}", mapping.dest)
            };
            files.insert(dest.clone(), input(path, dest)?);
            Ok(())
        })?;
    }
    Ok(files.into_values().collect())
}

fn input(source: &Path, path: String) -> Result<PackInput, String> {
    Ok(PackInput {
        executable: is_executable(source)?,
        source: source.to_path_buf(),
        path,
    })
}

#[cfg(unix)]
fn is_executable(path: &Path) -> Result<bool, String> {
    use std::os::unix::fs::PermissionsExt;
    let meta = fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(_path: &Path) -> Result<bool, String> {
    Ok(false)
}

fn walk(
    dir: &Path,
    visit: &mut dyn FnMut(&Path, &str) -> Result<(), String>,
) -> Result<(), String> {
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let entries = fs::read_dir(&current).map_err(|e| format!("{}: {e}", current.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("{}: {e}", current.display()))?;
            let path = entry.path();
            // Follows symlinks: the target ships, never the link.
            let meta = fs::metadata(&path).map_err(|e| format!("{}: {e}", path.display()))?;
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() {
                let relative = path
                    .strip_prefix(dir)
                    .expect("walked path is under its root")
                    .to_string_lossy()
                    .replace('\\', "/");
                visit(&path, &relative)?;
            }
        }
    }
    Ok(())
}

/// Splits files by the longest matching prefix; unmatched files go to the
/// fallback. Empty components are dropped; the order follows the plan.
pub fn assign(plan: &ComponentPlan, files: Vec<PackInput>) -> Vec<(String, Vec<PackInput>)> {
    let mut groups: BTreeMap<String, Vec<PackInput>> = BTreeMap::new();
    for file in files {
        let id = plan
            .components
            .iter()
            .flat_map(|c| c.prefixes.iter().map(move |p| (c, p)))
            .filter(|(_, prefix)| {
                file.path == **prefix || file.path.starts_with(&format!("{prefix}/"))
            })
            .max_by_key(|(_, prefix)| prefix.len())
            .map_or_else(|| plan.fallback.clone(), |(c, _)| c.id.clone());
        groups.entry(id).or_default().push(file);
    }
    let order = plan
        .components
        .iter()
        .map(|c| c.id.clone())
        .chain([plan.fallback.clone()]);
    order
        .filter_map(|id| groups.remove(&id).map(|files| (id, files)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str) -> PackInput {
        PackInput {
            path: path.into(),
            source: PathBuf::from(path),
            executable: false,
        }
    }

    fn plan() -> ComponentPlan {
        serde_json::from_str(
            r#"{"fallback":"app","components":[
                {"id":"code","prefixes":["runtime/dist","runtime/node_modules/@mokun"]},
                {"id":"deps","prefixes":["runtime/node_modules"]},
                {"id":"node","prefixes":["runtime/node"]}]}"#,
        )
        .unwrap()
    }

    #[test]
    fn longest_prefix_wins_and_prefixes_match_whole_segments() {
        let groups = assign(
            &plan(),
            vec![
                file("runtime/node_modules/@mokun/runtime/index.js"),
                file("runtime/node_modules/zod/index.js"),
                file("runtime/node"),
                file("runtime/nodejs.txt"),
                file("Mokun.exe"),
            ],
        );
        let ids: Vec<(&str, Vec<&str>)> = groups
            .iter()
            .map(|(id, files)| (id.as_str(), files.iter().map(|f| f.path.as_str()).collect()))
            .collect();
        assert_eq!(
            ids,
            vec![
                ("code", vec!["runtime/node_modules/@mokun/runtime/index.js"]),
                ("deps", vec!["runtime/node_modules/zod/index.js"]),
                ("node", vec!["runtime/node"]),
                ("app", vec!["runtime/nodejs.txt", "Mokun.exe"]),
            ]
        );
    }

    #[test]
    fn mapping_parses_and_normalizes_the_destination() {
        assert_eq!(
            Mapping::parse("target/release/mokun-tauri.exe=Mokun.exe").unwrap(),
            Mapping {
                source: PathBuf::from("target/release/mokun-tauri.exe"),
                dest: "Mokun.exe".into()
            }
        );
        assert_eq!(
            Mapping::parse("resources\\runtime=runtime/").unwrap().dest,
            "runtime"
        );
        assert!(Mapping::parse("no-equals").is_err());
    }

    #[test]
    fn collect_walks_folders_under_their_destination() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("rt/a")).unwrap();
        fs::write(dir.path().join("rt/a/x.js"), "x").unwrap();
        fs::write(dir.path().join("shell.bin"), "s").unwrap();
        let files = collect(&[
            Mapping {
                source: dir.path().join("rt"),
                dest: "runtime".into(),
            },
            Mapping {
                source: dir.path().join("shell.bin"),
                dest: "Mokun.exe".into(),
            },
        ])
        .unwrap();
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["Mokun.exe", "runtime/a/x.js"]);
    }
}
