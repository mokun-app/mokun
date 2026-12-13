//! The offline installer's payload: the release appended to `mokun-setup.exe`.
//!
//! Layout: `[setup exe][manifest][signature][pack…][trailer]`. The packs
//! follow the manifest's component order; the fixed-size trailer at the very
//! end says where the payload starts. Windows loads only the PE image, so the
//! appended bytes are never mapped and the payload may exceed 2 GiB.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

use crate::manifest::Release;
use crate::{InstallError, Result};

pub const MAGIC: &[u8; 8] = b"CDQPAY01";
/// magic + payload start + manifest length + signature length.
pub const TRAILER_LEN: u64 = 32;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PayloadIndex {
    /// Where the payload begins: the bytes before it are the bare setup exe.
    pub start: u64,
    pub manifest: Vec<u8>,
    pub signature: Option<String>,
    /// `(pack name, absolute offset, size)` in manifest order.
    pub packs: Vec<(String, u64, u64)>,
}

/// Appends a payload to `out`, which already holds the setup executable.
pub fn write_payload(
    out: &mut File,
    manifest: &[u8],
    signature: Option<&str>,
    packs_dir: &Path,
    release: &Release,
) -> Result<()> {
    let start = out
        .seek(SeekFrom::End(0))
        .map_err(|error| InstallError::io("installer", error))?;
    let signature = signature.unwrap_or("").as_bytes();
    let io_err = |error| InstallError::io("installer", error);
    out.write_all(manifest).map_err(io_err)?;
    out.write_all(signature).map_err(io_err)?;
    for component in &release.components {
        let path = packs_dir.join(&component.pack.name);
        let mut pack = File::open(&path).map_err(|error| InstallError::io(&path, error))?;
        let copied = io::copy(&mut pack, out).map_err(|error| InstallError::io(&path, error))?;
        if copied != component.pack.size {
            return Err(InstallError::Payload(format!(
                "pack {} has {copied} bytes, manifest says {}",
                component.pack.name, component.pack.size
            )));
        }
    }
    let mut trailer = Vec::with_capacity(TRAILER_LEN as usize);
    trailer.extend_from_slice(MAGIC);
    trailer.extend_from_slice(&start.to_le_bytes());
    trailer.extend_from_slice(&(manifest.len() as u64).to_le_bytes());
    trailer.extend_from_slice(&(signature.len() as u64).to_le_bytes());
    out.write_all(&trailer).map_err(io_err)?;
    out.flush().map_err(io_err)
}

/// Reads the payload index of an installer file; `Ok(None)` when the file
/// carries no payload (a bare setup build).
pub fn read_payload(path: &Path) -> Result<Option<PayloadIndex>> {
    let mut file = File::open(path).map_err(|error| InstallError::io(path, error))?;
    let len = file
        .metadata()
        .map_err(|error| InstallError::io(path, error))?
        .len();
    if len < TRAILER_LEN {
        return Ok(None);
    }
    let mut trailer = [0u8; TRAILER_LEN as usize];
    file.seek(SeekFrom::Start(len - TRAILER_LEN))
        .and_then(|_| file.read_exact(&mut trailer))
        .map_err(|error| InstallError::io(path, error))?;
    if &trailer[..8] != MAGIC {
        return Ok(None);
    }
    let field = |i: usize| u64::from_le_bytes(trailer[i..i + 8].try_into().expect("8 bytes"));
    let (start, manifest_len, signature_len) = (field(8), field(16), field(24));
    let payload_end = len - TRAILER_LEN;
    if start
        .checked_add(manifest_len)
        .and_then(|v| v.checked_add(signature_len))
        .is_none_or(|end| end > payload_end)
    {
        return Err(InstallError::Payload(
            "trailer points outside the file".into(),
        ));
    }
    let mut manifest = vec![0u8; manifest_len as usize];
    let mut signature = vec![0u8; signature_len as usize];
    file.seek(SeekFrom::Start(start))
        .and_then(|_| file.read_exact(&mut manifest))
        .and_then(|_| file.read_exact(&mut signature))
        .map_err(|error| InstallError::io(path, error))?;
    let release = Release::parse(&manifest)?;
    let mut offset = start + manifest_len + signature_len;
    let mut packs = Vec::with_capacity(release.components.len());
    for component in &release.components {
        packs.push((component.pack.name.clone(), offset, component.pack.size));
        offset += component.pack.size;
    }
    if offset != payload_end {
        return Err(InstallError::Payload(format!(
            "packs end at {offset}, payload ends at {payload_end}"
        )));
    }
    let signature = (!signature.is_empty())
        .then(|| {
            String::from_utf8(signature)
                .map_err(|_| InstallError::Payload("signature is not text".into()))
        })
        .transpose()?;
    Ok(Some(PayloadIndex {
        start,
        manifest,
        signature,
        packs,
    }))
}
