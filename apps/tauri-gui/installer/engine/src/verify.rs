//! Integrity and authenticity: sha256 of packs, ed25519 over the manifest.

use std::io::{self, Read};

use base64::Engine;
use ring::signature::{UnparsedPublicKey, ED25519};
use sha2::{Digest, Sha256};

use crate::{InstallError, Result};

/// A reader that hashes every byte it passes through and counts them.
pub struct HashingReader<R> {
    inner: R,
    hasher: Sha256,
    read: u64,
}

impl<R: Read> HashingReader<R> {
    pub fn new(inner: R) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
            read: 0,
        }
    }

    pub fn bytes_read(&self) -> u64 {
        self.read
    }

    /// Reads whatever the consumer left (a decoder may stop before the end)
    /// and returns the hex digest of the whole stream.
    pub fn finish(mut self) -> io::Result<(String, u64)> {
        io::copy(&mut self, &mut io::sink())?;
        Ok((hex(&self.hasher.finalize()), self.read))
    }
}

impl<R: Read> Read for HashingReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.hasher.update(&buf[..n]);
        self.read += n as u64;
        Ok(n)
    }
}

/// A writer that hashes and counts what passes through to `inner`.
pub struct HashingWriter<W> {
    inner: W,
    hasher: Sha256,
    written: u64,
}

impl<W: io::Write> HashingWriter<W> {
    pub fn new(inner: W) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
            written: 0,
        }
    }

    pub fn finish(mut self) -> io::Result<(W, String, u64)> {
        self.inner.flush()?;
        Ok((self.inner, hex(&self.hasher.finalize()), self.written))
    }
}

impl<W: io::Write> io::Write for HashingWriter<W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = self.inner.write(buf)?;
        self.hasher.update(&buf[..n]);
        self.written += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

pub fn sha256_reader(reader: impl Read) -> io::Result<String> {
    Ok(HashingReader::new(reader).finish()?.0)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Checks a detached base64 ed25519 signature over `message`.
pub fn verify_signature(public_key: &[u8], message: &[u8], signature_b64: &str) -> Result<()> {
    let signature = base64::engine::general_purpose::STANDARD
        .decode(signature_b64.trim())
        .map_err(|error| InstallError::Signature(format!("not base64: {error}")))?;
    UnparsedPublicKey::new(&ED25519, public_key)
        .verify(message, &signature)
        .map_err(|_| {
            InstallError::Signature("manifest signature does not match the release key".into())
        })
}

/// Decodes the base64 public key compiled into the installer and the shell.
pub fn decode_public_key(b64: &str) -> Result<Vec<u8>> {
    let key = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|error| InstallError::Signature(format!("public key is not base64: {error}")))?;
    if key.len() != 32 {
        return Err(InstallError::Signature(format!(
            "public key has {} bytes, expected 32",
            key.len()
        )));
    }
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::rand::SystemRandom;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    #[test]
    fn hashing_reader_hashes_the_unread_tail_too() {
        let data = b"hello world";
        let mut reader = HashingReader::new(&data[..]);
        let mut first = [0u8; 5];
        reader.read_exact(&mut first).unwrap();
        let (digest, len) = reader.finish().unwrap();
        assert_eq!(digest, sha256_hex(data));
        assert_eq!(len, data.len() as u64);
    }

    #[test]
    fn signature_round_trip_and_tamper_detection() {
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let pair = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let message = b"{\"build\":3}";
        let sig = base64::engine::general_purpose::STANDARD.encode(pair.sign(message).as_ref());
        let public = pair.public_key().as_ref();
        verify_signature(public, message, &sig).unwrap();
        assert!(verify_signature(public, b"{\"build\":4}", &sig).is_err());
    }

    #[test]
    fn public_key_must_be_32_bytes() {
        assert!(decode_public_key("AAAA").is_err());
        let key = base64::engine::general_purpose::STANDARD.encode([7u8; 32]);
        assert_eq!(decode_public_key(&key).unwrap().len(), 32);
    }
}
