//! `mokun-pack`: turns a built app into an update feed and an offline installer.
//!
//! ```text
//! mokun-pack release --map <src>=<dest>… --components <json> --version <v>
//!            --build <n> --commit <sha> --target <triple> --out <feed>
//!            [--signing-key <file>] [--level <zstd level>] [--notes <markdown file>]
//! mokun-pack installer --setup <mokun-setup.exe> --feed <feed> --out <Mokun-Setup.exe>
//! mokun-pack keygen --out <file>
//! ```
//!
//! `--notes` is the release's changelog; it is trimmed and travels inside the
//! signed manifest (an empty file means no notes).
//!
//! The signing key is a base64 PKCS#8 ed25519 key, read from `--signing-key`
//! or `MOKUN_RELEASE_SIGNING_KEY`. Without one the release is unsigned: the
//! offline installer still installs it (its payload travels inside the
//! executable), the in-app updater refuses it.

mod assign;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use base64::Engine;
use mokun_install::manifest::{FeedPointer, Release, SCHEMA};
use mokun_install::packwrite::{write_component, PackOptions};
use mokun_install::payload::write_payload;
use ring::rand::SystemRandom;
use ring::signature::{Ed25519KeyPair, KeyPair};

use assign::{assign, collect, ComponentPlan, Mapping};

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("release") => release(&Args::parse(&args[1..])),
        Some("installer") => installer(&Args::parse(&args[1..])),
        Some("keygen") => keygen(&Args::parse(&args[1..])),
        _ => Err("usage: mokun-pack release|installer|keygen …".into()),
    };
    if let Err(error) = result {
        eprintln!("mokun-pack: {error}");
        std::process::exit(1);
    }
}

struct Args {
    values: HashMap<String, Vec<String>>,
}

impl Args {
    fn parse(raw: &[String]) -> Self {
        let mut values: HashMap<String, Vec<String>> = HashMap::new();
        let mut iter = raw.iter();
        while let Some(flag) = iter.next() {
            let key = flag.trim_start_matches("--").to_string();
            let value = iter.next().cloned().unwrap_or_default();
            values.entry(key).or_default().push(value);
        }
        Self { values }
    }

    fn one(&self, key: &str) -> Result<&str, String> {
        self.opt(key).ok_or_else(|| format!("missing --{key}"))
    }

    fn opt(&self, key: &str) -> Option<&str> {
        self.values
            .get(key)
            .and_then(|v| v.last())
            .map(String::as_str)
    }

    fn all(&self, key: &str) -> &[String] {
        self.values.get(key).map_or(&[], Vec::as_slice)
    }
}

fn release(args: &Args) -> Result<(), String> {
    let started = Instant::now();
    let plan: ComponentPlan = serde_json::from_slice(&read(Path::new(args.one("components")?))?)
        .map_err(|e| format!("--components: {e}"))?;
    let mappings = args
        .all("map")
        .iter()
        .map(|m| Mapping::parse(m))
        .collect::<Result<Vec<_>, _>>()?;
    let out = PathBuf::from(args.one("out")?);
    let build: u64 = args
        .one("build")?
        .parse()
        .map_err(|e| format!("--build: {e}"))?;
    let options = PackOptions {
        level: args
            .opt("level")
            .map_or(Ok(19), str::parse)
            .map_err(|e| format!("--level: {e}"))?,
        threads: std::thread::available_parallelism().map_or(1, |n| n.get() as u32),
    };
    let files = collect(&mappings)?;
    eprintln!("[pack] {} files", files.len());
    let mut components = Vec::new();
    for (id, files) in assign(&plan, files) {
        let t = Instant::now();
        let component =
            write_component(&id, files, &out.join("packs"), &options).map_err(|e| e.to_string())?;
        eprintln!(
            "[pack] {id:<14} {:>6} files {:>9} → {:>9}  {:.1}s",
            component.file_count,
            mb(component.unpacked_size),
            mb(component.pack.size),
            t.elapsed().as_secs_f32()
        );
        components.push(component);
    }
    let release = Release {
        schema: SCHEMA,
        product: "Mokun".into(),
        version: args.one("version")?.into(),
        build,
        commit: args.one("commit")?.into(),
        target: args.one("target")?.into(),
        exe: "Mokun.exe".into(),
        components,
        notes: release_notes(args)?,
    };
    release.validate().map_err(|e| e.to_string())?;
    let manifest = serde_json::to_vec_pretty(&release).expect("release serializes");
    let dir = out.join(build.to_string());
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    write(&dir.join("manifest.json"), &manifest)?;
    let signed = match signing_key(args)? {
        Some(pair) => {
            write(
                &dir.join("manifest.json.sig"),
                B64.encode(pair.sign(&manifest).as_ref()).as_bytes(),
            )?;
            true
        }
        None => false,
    };
    let pointer = FeedPointer {
        schema: SCHEMA,
        version: release.version.clone(),
        build,
        manifest: format!("{build}/manifest.json"),
        signature: format!("{build}/manifest.json.sig"),
        download_size_full: release.pack_size(),
    };
    write(
        &out.join("latest.json"),
        &serde_json::to_vec_pretty(&pointer).expect("pointer serializes"),
    )?;
    eprintln!(
        "[pack] {} {} → {} in {:.0}s ({})",
        release.label(),
        mb(release.unpacked_size()),
        mb(release.pack_size()),
        started.elapsed().as_secs_f32(),
        if signed { "signed" } else { "UNSIGNED" }
    );
    Ok(())
}

fn release_notes(args: &Args) -> Result<Option<String>, String> {
    let Some(path) = args.opt("notes") else {
        return Ok(None);
    };
    let text = String::from_utf8(read(Path::new(path))?).map_err(|e| format!("--notes: {e}"))?;
    Ok(Some(text.trim().to_string()).filter(|t| !t.is_empty()))
}

fn installer(args: &Args) -> Result<(), String> {
    let feed = PathBuf::from(args.one("feed")?);
    let pointer: FeedPointer =
        serde_json::from_slice(&read(&feed.join("latest.json"))?).map_err(|e| e.to_string())?;
    let manifest = read(&feed.join(&pointer.manifest))?;
    let release = Release::parse(&manifest).map_err(|e| e.to_string())?;
    let signature = fs::read_to_string(feed.join(&pointer.signature)).ok();
    let out = PathBuf::from(args.one("out")?);
    fs::copy(args.one("setup")?, &out).map_err(|e| format!("{}: {e}", out.display()))?;
    let mut file = fs::OpenOptions::new()
        .append(true)
        .open(&out)
        .map_err(|e| e.to_string())?;
    write_payload(
        &mut file,
        &manifest,
        signature.as_deref(),
        &feed.join("packs"),
        &release,
    )
    .map_err(|e| e.to_string())?;
    let size = fs::metadata(&out).map_err(|e| e.to_string())?.len();
    eprintln!(
        "[pack] installer {} ({}) for {}",
        out.display(),
        mb(size),
        release.label()
    );
    Ok(())
}

fn keygen(args: &Args) -> Result<(), String> {
    let out = PathBuf::from(args.one("out")?);
    if out.exists() {
        return Err(format!(
            "{} exists; refusing to overwrite a release key",
            out.display()
        ));
    }
    let pkcs8 = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new())
        .map_err(|_| "key generation failed")?;
    let pair =
        Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).map_err(|_| "generated key is invalid")?;
    write(&out, B64.encode(pkcs8.as_ref()).as_bytes())?;
    println!("{}", B64.encode(pair.public_key().as_ref()));
    Ok(())
}

fn signing_key(args: &Args) -> Result<Option<Ed25519KeyPair>, String> {
    let encoded = match args.opt("signing-key") {
        Some(path) => Some(String::from_utf8(read(Path::new(path))?).map_err(|e| e.to_string())?),
        None => std::env::var("MOKUN_RELEASE_SIGNING_KEY")
            .ok()
            .filter(|v| !v.is_empty()),
    };
    let Some(encoded) = encoded else {
        return Ok(None);
    };
    let pkcs8 = B64
        .decode(encoded.trim())
        .map_err(|e| format!("signing key is not base64: {e}"))?;
    Ed25519KeyPair::from_pkcs8(&pkcs8)
        .map(Some)
        .map_err(|_| "signing key is not a PKCS#8 ed25519 key".into())
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("{}: {e}", path.display()))
}

fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    fs::write(path, bytes).map_err(|e| format!("{}: {e}", path.display()))
}

fn mb(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / 1_000_000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args_with_notes(path: &Path) -> Args {
        Args::parse(&["--notes".into(), path.display().to_string()])
    }

    #[test]
    fn notes_are_trimmed_and_an_empty_file_means_none() {
        let dir = std::env::temp_dir().join(format!("mokun-pack-notes-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("notes.md");
        fs::write(&file, "\n  ## Fixed\n\n- A thing\n\n").unwrap();
        assert_eq!(
            release_notes(&args_with_notes(&file)).unwrap().as_deref(),
            Some("## Fixed\n\n- A thing")
        );
        fs::write(&file, " \n").unwrap();
        assert_eq!(release_notes(&args_with_notes(&file)).unwrap(), None);
        assert_eq!(release_notes(&Args::parse(&[])).unwrap(), None);
        fs::remove_dir_all(&dir).unwrap();
    }
}
